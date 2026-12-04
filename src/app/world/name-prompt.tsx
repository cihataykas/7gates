'use client';

import { useEffect, useRef, useState } from 'react';
import { beginGenesis, genesis } from './scene/genesis';
import { cleanName, NAME_MAX, usePlayer, validName } from './scene/player';

// Before the world begins: in the dark, the visitor is asked their name (offered again from last time). Continuing
// lets the light appear for the opening. The name rides over their wanderer from then on.
export default function NamePrompt() {
  const stored = usePlayer((s) => s.name);
  const setName = usePlayer((s) => s.setName);
  const [value, setValue] = useState('');
  const [phase, setPhase] = useState<'hidden' | 'open' | 'leaving'>('hidden');
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setValue(stored);
    // Shown while the opening waits for it (a beat after the page, out of the dark).
    const timer = window.setTimeout(() => {
      if (genesis.mode === 'name') setPhase('open');
    }, 500);
    return () => window.clearTimeout(timer);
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
    setPhase('leaving');
    window.setTimeout(() => {
      beginGenesis();
      setPhase('hidden');
    }, 650);
  };

  if (phase === 'hidden') return null;
  return (
    <form className="name-prompt" data-phase={phase} onSubmit={submit} autoComplete="off">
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
