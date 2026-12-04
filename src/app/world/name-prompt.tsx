'use client';

import { useEffect, useRef, useState } from 'react';
import { prepareAudio } from './audio/engine';
import { beginGenesis, genesis } from './scene/genesis';
import { cleanName, NAME_MAX, usePlayer, validName } from './scene/player';
import { sceneWarm } from './scene/warm-up';
import { disintegrate } from './snap';

const PROMPT_AFTER = 500; // ms after the page at the earliest
const PROMPT_LATEST = 8000; // ms: shown by then even if the scene is not warm (or never mounts)

// Before the world begins: in the dark, the visitor is asked their name (offered again from last time). Continuing
// lets the light appear for the opening. The name rides over their wanderer from then on.
export default function NamePrompt() {
  const stored = usePlayer((s) => s.name);
  const setName = usePlayer((s) => s.setName);
  const [value, setValue] = useState('');
  const [phase, setPhase] = useState<'hidden' | 'open' | 'leaving'>('hidden');
  const input = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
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
  }, [phase]);

  const ok = validName(value);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ok || phase !== 'open') return;
    setName(value);
    // It goes to dust, pixel by pixel, carried off on the wind (or simply fades, with reduced motion).
    const el = form.current;
    if (el && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      void disintegrate(el, Math.max(2, Math.round(window.innerHeight / 450)), el.parentElement ?? document.body);
      el.dataset.dust = 'true';
    }
    setPhase('leaving');
    window.setTimeout(() => {
      beginGenesis();
      setPhase('hidden');
    }, 650);
  };

  if (phase === 'hidden') return null;
  return (
    <form ref={form} className="name-prompt" data-phase={phase} onSubmit={submit} autoComplete="off">
      <label htmlFor="traveler-name" className="name-title">
        Before the world begins,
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
          onChange={(e) => setValue(cleanName(e.target.value))}
        />
      </div>
      <button type="submit" className="name-go" disabled={!ok}>
        continue <kbd>Enter</kbd>
      </button>
    </form>
  );
}
