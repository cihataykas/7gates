'use client';

import { useState, type FormEvent } from 'react';
import { useParticles } from './engine/store';
import { CHIPS, describe, route } from './presets';

export default function AskBar() {
  const request = useParticles((s) => s.request);
  const morph = useParticles((s) => s.morph);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const current = describe(request);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const value = query.trim();
    if (!value) {
      setError('Type something first.');
      return;
    }
    morph(route(value));
    setQuery('');
  };

  return (
    <div className="ask-bar">
      <div className="ask-chips">
        {CHIPS.map((chip) => (
          <button
            key={chip.label}
            type="button"
            aria-pressed={describe(chip.request) === current}
            onClick={() => morph(chip.request)}
          >
            {chip.label}
          </button>
        ))}
      </div>
      <form className="ask-form" onSubmit={submit}>
        <input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setError('');
          }}
          placeholder="Ask anything — try “TalktoFit” or “video”"
          aria-label="Ask"
          maxLength={40}
        />
        <button type="submit" aria-label="Morph">
          →
        </button>
      </form>
      {error && <p className="ask-error">{error}</p>}
      <code className="ask-call">{current}</code>
    </div>
  );
}
