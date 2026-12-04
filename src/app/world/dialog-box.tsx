'use client';

import { useEffect, useState } from 'react';
import { useDialog } from './scene/dialog-store';

const CHARS_PER_SECOND = 45;

// RPG-style dialog: the line types itself out; a click, Enter or Space finishes it, then moves on.
export default function DialogBox() {
  const dialog = useDialog((s) => s.dialog);
  const advance = useDialog((s) => s.advance);
  const line = dialog ? dialog.lines[dialog.index] : '';
  const [shown, setShown] = useState(0);

  useEffect(() => {
    setShown(0);
    if (!line) return;
    const start = performance.now();
    const timer = window.setInterval(() => {
      const n = Math.min(line.length, Math.floor(((performance.now() - start) / 1000) * CHARS_PER_SECOND));
      setShown(n);
      if (n >= line.length) clearInterval(timer);
    }, 30);
    return () => clearInterval(timer);
  }, [line]);

  useEffect(() => {
    if (!dialog) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      if (shown < line.length) setShown(line.length);
      else advance();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [dialog, shown, line, advance]);

  if (!dialog) return null;
  const done = shown >= line.length;

  return (
    <div
      className="dialog-box"
      role="dialog"
      aria-live="polite"
      aria-label={dialog.speaker}
      onClick={() => (done ? advance() : setShown(line.length))}
    >
      <div className="dialog-speaker">{dialog.speaker}</div>
      <p className="dialog-line">
        {line.slice(0, shown)}
        <span className="dialog-rest" aria-hidden="true">
          {line.slice(shown)}
        </span>
      </p>
      {done && <span className="dialog-next" aria-hidden="true" />}
    </div>
  );
}
