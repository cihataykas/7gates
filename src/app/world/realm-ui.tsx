'use client';

import { useEffect, useRef, useState } from 'react';
import PixelIcon from './pixel-icon';
import { REALMS } from './scene/content';
import { controls, floatLabel, isTouch } from './scene/controls';
import { isGateWorld, isIsland, useRealm } from './scene/realm-store';
import { WORLDS } from './scene/worlds';
import { REALM } from './scene/realms.generated';
import { bookUi } from './scene/spellbook';

// The page's own layer over the realms: the floating name of what the pointer is on, the card of the exhibit
// being looked at, the way back to the sky, and the book's reading hint.

export function FloatLabel() {
  const ref = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLSpanElement>(null);
  const sub = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let frame = 0;
    const tick = () => {
      const el = ref.current;
      if (el && title.current && sub.current) {
        el.dataset.visible = String(floatLabel.visible);
        if (floatLabel.visible) {
          if (title.current.textContent !== floatLabel.title) title.current.textContent = floatLabel.title;
          if (sub.current.textContent !== floatLabel.sub) sub.current.textContent = floatLabel.sub;
          const half = el.offsetWidth / 2 + 10;
          const x = Math.round(Math.min(window.innerWidth - half, Math.max(half, window.innerWidth / 2 + floatLabel.x)));
          const y = Math.round(Math.max(el.offsetHeight + 40, window.innerHeight / 2 - floatLabel.y));
          el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div ref={ref} className="float-label" data-visible="false" aria-hidden="true">
      <span ref={title} className="float-label-title" />
      <span ref={sub} className="float-label-sub" />
    </div>
  );
}

export function ExhibitCard() {
  const realm = useRealm((s) => s.realm);
  const id = useRealm((s) => s.exhibit);
  const close = useRealm((s) => s.showExhibit);
  const exhibit = isIsland(realm) ? REALMS[realm].exhibits.find((e) => e.id === id) : undefined;
  if (!exhibit) return null;
  // The card opens on the side away from its exhibit, so the sculpture stays in view.
  const side = exhibit.at.x > REALM.width / 2 ? 'left' : 'right';
  return (
    <aside className="exhibit-card" data-side={side} aria-live="polite">
      <button type="button" className="exhibit-close" aria-label="Close" onClick={() => close(null)}>
        ×
      </button>
      {exhibit.tag && <div className="exhibit-tag">{exhibit.tag}</div>}
      {/* A stand still waiting for its content says so. */}
      <h2 className="exhibit-title">{exhibit.title || 'Empty'}</h2>
      {exhibit.body && <p className="exhibit-body">{exhibit.body}</p>}
      {exhibit.links?.map((l) => (
        <a
          key={l.href}
          className="exhibit-link"
          href={l.href}
          {...(l.href.startsWith('/') ? {} : { target: '_blank', rel: 'noreferrer' })}
        >
          → {l.label}
        </a>
      ))}
    </aside>
  );
}

// Prompts worded for fingers on a touch screen (known only once on the page).
function useTouch() {
  const [touch, setTouch] = useState(false);
  useEffect(() => setTouch(isTouch()), []);
  return touch;
}

export function RealmBar() {
  const touch = useTouch();
  const realm = useRealm((s) => s.realm);
  const crossing = useRealm((s) => s.crossing);
  const bookOpen = useRealm((s) => s.book.open);
  const setBook = useRealm((s) => s.setBook);
  if (realm === 'world') return null;
  const island = isIsland(realm) ? REALMS[realm] : null;
  const name = island
    ? [island.name, island.chapter].filter(Boolean).join(' · ')
    : isGateWorld(realm)
      ? WORLDS[realm].name
      : 'The Quantum Plane';
  return (
    <div className="realm-bar" data-hidden={String(!!crossing)}>
      {bookOpen ? (
        <>
          <span className="realm-hint">{touch ? 'tap the arrows to turn the pages · tap a link to follow it' : '← → turn the pages · click a link to follow it'}</span>
          <button type="button" className="realm-button" onClick={() => setBook(false)}>
            {!touch && <kbd>Esc</kbd>} close the book
          </button>
        </>
      ) : (
        <>
          <span className="realm-name">{name}</span>
          {isIsland(realm) && (
            <span className="realm-hint">
              <kbd>{touch ? 'double tap' : 'Space'}</kbd> become light · fly off any edge to leave
            </span>
          )}
          <button
            type="button"
            className="realm-button"
            onClick={(e) => {
              controls.leave = true;
              e.currentTarget.blur();
            }}
          >
            {!touch && <kbd>Esc</kbd>} {island ? 'back to the sky' : 'back through the gate'}
          </button>
        </>
      )}
    </div>
  );
}

// Arrows either side of the open book, to turn its leaves back and on.
export function BookTurns() {
  const open = useRealm((s) => s.book.open);
  const prev = useRef<HTMLButtonElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const [px, setPx] = useState(3);

  useEffect(() => {
    if (!open) return;
    setPx(Math.max(2, Math.round(window.innerHeight / 450)));
    let frame = 0;
    const tick = () => {
      const sp = bookUi.spread;
      // Beside the boards, pulled in on a narrow screen so they stay on it.
      const x = Math.min(sp.halfW + 46, window.innerWidth / 2 - 34);
      for (const [el, side, can] of [
        [prev.current, -1, sp.prev],
        [next.current, 1, sp.next],
      ] as const) {
        if (!el) continue;
        el.dataset.visible = String(sp.ready);
        el.disabled = !sp.ready || !can;
        el.style.transform = `translate(calc(-50% + ${Math.round(side * x)}px), calc(-50% - ${Math.round(sp.cy)}px))`;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [open]);

  if (!open) return null;
  return (
    <>
      {([
        [prev, -1, 'Previous page'],
        [next, 1, 'Next page'],
      ] as const).map(([ref, dir, label]) => (
        <button
          key={dir}
          ref={ref}
          type="button"
          className="book-turn"
          data-dir={dir > 0 ? 'next' : 'prev'}
          data-visible="false"
          aria-label={label}
          title={label}
          onClick={(e) => {
            bookUi.turn(dir);
            e.currentTarget.blur();
          }}
        >
          <PixelIcon src="/world/icons/page-turn.svg" px={px} grid={11} />
        </button>
      ))}
    </>
  );
}
