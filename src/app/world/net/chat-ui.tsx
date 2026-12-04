'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { isTouch, keyHint, nameTag } from '../scene/controls';
import { useDialog } from '../scene/dialog-store';
import { useRealm } from '../scene/realm-store';
import { BUBBLE_S, useChat, type Line } from './chat';
import { say, useNet } from './connection';
import { useMuted } from './mute';
import { peerTags } from './presence';
import { SAY_MAX } from './protocol';
import { disintegrate } from '../snap';

// Talking with the other travelers in the realm. Enter opens a line at the bottom left (Enter again says it, Escape
// lets it go); what is said floats over its speaker's name for a few seconds and stays in a short log above the
// line, which fades when nobody has spoken for a while. Only while connected.

const TAG_H = 26; // CSS px a name tag stands over its anchor
const HINT_H = 62; // CSS px a key prompt over the visitor takes (with the room under it)
const EDGE = 12; // CSS px a bubble keeps from the window's sides
const LOG_SHOW = 8; // lines in the log
const LOG_FADE = 14; // s after the last line before the log fades

export default function ChatUi() {
  const online = useNet((s) => s.status === 'online');
  if (!online) return null;
  return (
    <>
      <Bubbles />
      <Panel />
    </>
  );
}

// Whether a line can be opened now: not while a dialog, the book or a card has the keys.
function canTalk() {
  const r = useRealm.getState();
  return !useDialog.getState().dialog && !r.book.open && !r.exhibit && !r.crossing;
}

function Panel() {
  const muted = useMuted((s) => s.ids);
  const all = useChat((s) => s.lines);
  const lines = useMemo(() => all.filter((l) => !muted.includes(l.id)), [all, muted]);
  const realm = useRealm((s) => s.realm);
  const counts = useNet((s) => s.counts);
  const open = useChat((s) => s.open);
  const setOpen = useChat((s) => s.setOpen);
  const [text, setText] = useState('');
  const [quiet, setQuiet] = useState(false);
  const [touch, setTouch] = useState(false);
  useEffect(() => setTouch(isTouch()), []);
  const input = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);

  // Enter, anywhere in the world that is not already a text field, opens the line.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target instanceof HTMLElement && e.target.closest('input, textarea, [contenteditable]')) return;
      if (useChat.getState().open || !canTalk()) return;
      e.preventDefault();
      setOpen(true);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [setOpen]);

  useEffect(() => {
    if (open) input.current?.focus({ preventScroll: true });
  }, [open]);

  // The log fades a while after the last line (and comes back with the next, or while typing).
  useEffect(() => {
    setQuiet(false);
    const t = window.setTimeout(() => setQuiet(true), LOG_FADE * 1000);
    return () => clearTimeout(t);
  }, [lines]);

  const close = () => {
    // The line goes to dust as it closes, like the name prompt (only once: closing blurs it, which closes again).
    const el = form.current;
    if (el && !el.dataset.dust) {
      el.dataset.dust = 'true';
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        void disintegrate(el, Math.max(2, Math.round(window.innerHeight / 450)), el.closest('.chat')?.parentElement ?? document.body);
      }
    }
    setText('');
    setOpen(false);
    input.current?.blur();
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const line = text.trim();
    if (line) say(line);
    close();
  };

  const shown = lines.slice(-LOG_SHOW);
  return (
    <div className="chat" data-open={open} data-quiet={quiet && !open}>
      {shown.length > 0 && (
        <ol className="chat-log" aria-live="polite" aria-label="What travelers say here">
          {shown.map((l) => (
            <li key={l.key} data-self={l.self}>
              <span className="chat-name">{l.name}</span> {l.text}
            </li>
          ))}
        </ol>
      )}
      {open ? (
        <form ref={form} className="chat-line" onSubmit={submit} autoComplete="off">
          <input
            ref={input}
            aria-label="Say something"
            value={text}
            maxLength={SAY_MAX}
            spellCheck={false}
            placeholder="say something"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                close();
              }
            }}
            onBlur={() => {
              if (!text.trim()) close();
            }}
          />
          <kbd>{touch ? 'send' : 'Enter'}</kbd>
        </form>
      ) : (
        <button type="button" className="chat-open" aria-label="Talk (Enter)" onClick={() => canTalk() && setOpen(true)}>
          <kbd>{touch ? 'tap' : 'Enter'}</kbd> to talk
          <span className="chat-count">{headcount(counts, realm)}</span>
        </button>
      )}
    </div>
  );
}

// Who else is about: here (in this realm) and elsewhere in the world.
function headcount(counts: Partial<Record<string, number>>, realm: string) {
  const here = Math.max(0, (counts[realm] ?? 1) - 1);
  const all = Object.values(counts).reduce<number>((a, n) => a + (n ?? 0), 0);
  const away = Math.max(0, all - here - 1);
  const parts = [here ? `${here} here` : 'no one else here'];
  if (away) parts.push(`${away} elsewhere`);
  return parts.join(' · ');
}

// Each speaker's latest line, over their name while it lasts.
function Bubbles() {
  const muted = useMuted((s) => s.ids);
  const all = useChat((s) => s.lines);
  const lines = useMemo(() => all.filter((l) => !muted.includes(l.id)), [all, muted]);
  const [now, setNow] = useState(() => performance.now() / 1000);
  const refs = useRef(new Map<string, HTMLDivElement>());

  // Lines expire: look again a little after the next one is due to.
  useEffect(() => {
    const t = performance.now() / 1000;
    const next = lines.filter((l) => t - l.at < BUBBLE_S).map((l) => l.at + BUBBLE_S - t);
    if (!next.length) return;
    const timer = window.setTimeout(() => setNow(performance.now() / 1000), Math.min(...next) * 1000 + 50);
    return () => clearTimeout(timer);
  }, [lines, now]);

  // `now` only makes this look again when a line runs out; the clock itself is read here.
  const t = Math.max(now, performance.now() / 1000);
  const latest = new Map<string, Line>();
  for (const l of lines) latest.set(l.id, l);
  const live = Array.from(latest.values()).filter((l) => t - l.at < BUBBLE_S);

  useEffect(() => {
    let frame = 0;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const t = performance.now();
      refs.current.forEach((el) => {
        const id = el.dataset.id!;
        const self = el.dataset.self === 'true';
        const p = self ? (nameTag.visible ? nameTag : null) : peerTags.get(id);
        const shown = !!p && (self || t - (p as { at: number }).at < 120);
        if (el.dataset.visible !== String(shown)) el.dataset.visible = String(shown);
        if (!p || !shown) return;
        const x = Math.round(window.innerWidth / 2 + p.x);
        // The visitor's own prompts (Space, Shift) sit over their name: the bubble goes over those.
        const lift = self ? (keyHint.visible && keyHint.kind !== 'interact' ? HINT_H : 0) : (p as { lift: number }).lift;
        const y = Math.round(window.innerHeight / 2 - p.y - TAG_H - lift);
        // Kept on screen near the edges; the tail still points at the speaker.
        const half = el.offsetWidth / 2;
        const bx = Math.round(Math.min(Math.max(x, half + EDGE), Math.max(half + EDGE, window.innerWidth - half - EDGE)));
        const tail = `${Math.max(-half + 12, Math.min(half - 12, x - bx))}px`;
        if (el.style.getPropertyValue('--tail') !== tail) el.style.setProperty('--tail', tail);
        el.style.transform = `translate(${bx}px, ${y}px) translate(-50%, -100%)`;
      });
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <>
      {live.map((l) => (
        <div
          key={l.key}
          ref={(el) => {
            if (el) refs.current.set(String(l.key), el);
            else refs.current.delete(String(l.key));
          }}
          className="chat-bubble"
          data-id={l.id}
          data-self={l.self}
          data-visible="false"
          aria-hidden="true"
        >
          {l.text}
        </div>
      ))}
    </>
  );
}
