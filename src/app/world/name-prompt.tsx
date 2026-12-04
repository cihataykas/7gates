'use client';

import { useEffect, useRef, useState } from 'react';
import { prepareAudio } from './audio/engine';
import { isTouch, portrait } from './scene/controls';
import { beginGenesis, genesis } from './scene/genesis';
import { cleanName, NAME_MAX, usePlayer, validName } from './scene/player';
import { sceneWarm } from './scene/warm-up';
import { disintegrate, pixelView } from './snap';

const PROMPT_AFTER = 500; // ms after the page at the earliest
const PROMPT_LATEST = 8000; // ms: shown by then even if the scene is not warm (or never mounts)

// Before the world begins: in the dark, the visitor is asked their name (offered again from last time). Continuing
// lets the light appear for the opening. The name rides over their wanderer from then on. It is shown in art pixels
// the whole time (the form itself, invisible, takes the typing and clicks), the same pixels it turns to dust in.
export default function NamePrompt() {
  const stored = usePlayer((s) => s.name);
  const setName = usePlayer((s) => s.setName);
  const [value, setValue] = useState('');
  const [phase, setPhase] = useState<'hidden' | 'open' | 'leaving'>('hidden');
  const [touch, setTouch] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const view = useRef<(() => void) | null>(null);
  // Fine enough for its words to read (the font is not on a pixel grid of its own): many small grains.
  const pixel = () => Math.max(1, Math.round(window.innerHeight / 900));

  useEffect(() => {
    setTouch(isTouch());
    setValue(stored);
    // Shown while the opening waits for it, out of the dark: a beat after the page, and once the scene has done its
    // heavy first work (warm-up.tsx), so typing never stutters. Shown anyway if the scene never gets there.
    // The sound engine is built just before (the first key would otherwise stall on it).
    const start = performance.now();
    let audio = false;
    const timer = window.setInterval(() => {
      const waited = performance.now() - start;
      if (waited < PROMPT_AFTER) return;
      if (!sceneWarm.value && waited < PROMPT_LATEST) return;
      // An upright phone first turns sideways (rotate-gate.tsx); the name is asked once the world has room.
      if (portrait.blocked) return;
      if (!audio) {
        audio = true;
        prepareAudio();
        return;
      }
      window.clearInterval(timer);
      if (genesis.mode === 'name') setPhase('open');
    }, 50);
    return () => window.clearInterval(timer);
    // Only once, with whatever name was stored.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (phase === 'open') input.current?.focus({ preventScroll: true });
    if (phase === 'open' && form.current && !view.current) view.current = pixelView(form.current, pixel(), form.current.parentElement ?? document.body);
    if (phase === 'hidden') {
      view.current?.();
      view.current = null;
    }
  }, [phase]);
  useEffect(() => () => view.current?.(), []);

  // On a phone, the keyboard coming up must not carry the page (and the question) off: it stays where it is.
  useEffect(() => {
    if (phase !== 'open' || !isTouch()) return;
    const still = () => {
      if (window.scrollX || window.scrollY) window.scrollTo(0, 0);
    };
    window.addEventListener('scroll', still);
    window.visualViewport?.addEventListener('resize', still);
    window.visualViewport?.addEventListener('scroll', still);
    return () => {
      window.removeEventListener('scroll', still);
      window.visualViewport?.removeEventListener('resize', still);
      window.visualViewport?.removeEventListener('scroll', still);
    };
  }, [phase]);

  const ok = validName(value);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ok || phase !== 'open') return;
    setName(value);
    // It goes to dust, pixel by pixel, carried off on the wind (or simply fades, with reduced motion).
    const el = form.current;
    if (el && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      void disintegrate(el, pixel(), el.parentElement ?? document.body);
      el.dataset.dust = 'true';
      // The dust stands exactly where its pixels were: the view goes as it takes over.
      view.current?.();
      view.current = null;
    }
    setPhase('leaving');
    window.setTimeout(() => {
      beginGenesis();
      setPhase('hidden');
    }, 650);
  };

  if (phase === 'hidden') return null;
  return (
    <form ref={form} className="name-prompt" data-phase={phase} data-pixel="true" onSubmit={submit} autoComplete="off">
      <label htmlFor="traveler-name" className="name-title">
        Before the world begins,{' '}
        <br />
        what shall it call you?
      </label>
      <div className="name-field">
        <input
          ref={input}
          id="traveler-name"
          name="nickname"
          value={value}
          maxLength={NAME_MAX}
          spellCheck={false}
          placeholder="your name"
          enterKeyHint="go"
          onChange={(e) => setValue(cleanName(e.target.value))}
        />
      </div>
      <button type="submit" className="name-go" disabled={!ok}>
        continue {!touch && <kbd>Enter</kbd>}
      </button>
    </form>
  );
}
