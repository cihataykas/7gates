'use client';

import { useEffect, useRef } from 'react';
import { controls, isTouch, keyHint, type KeyHintKind } from './scene/controls';

const HINTS: Record<KeyHintKind, { key: string; label: string; aria: string }> = {
  light: { key: 'Space', label: 'light form', aria: 'Become light (Space)' },
  shift: { key: 'E', label: 'shapeshift', aria: 'Shapeshift (E)' },
  interact: { key: 'E', label: '', aria: 'Interact (E)' },
};
// The same, for fingers: a double tap anywhere is light, a long press shapeshifts, the prompt itself can be tapped.
const TOUCH_KEYS: Record<KeyHintKind, string> = { light: 'double tap', shift: 'hold', interact: 'tap' };

// The key prompt floating over the wanderer: "Space · light form" on foot, "E · shapeshift" over the light form, and
// "E · <what it does>" over whatever he can use on foot.
// Follows him every frame without re-rendering; a click (or tap, where there is no keyboard) does the same as the key.
export default function KeyHint() {
  const ref = useRef<HTMLButtonElement>(null);
  const keyRef = useRef<HTMLElement>(null);
  const labelRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let frame = 0;
    let shown: boolean | null = null;
    let kind: KeyHintKind | null = null;
    let label: string | null = null;
    const touch = isTouch();
    const tick = () => {
      const el = ref.current;
      if (el) {
        if (keyHint.visible !== shown) {
          shown = keyHint.visible;
          el.dataset.visible = String(shown);
          el.tabIndex = shown ? 0 : -1;
        }
        const text = keyHint.kind === 'interact' ? keyHint.label : HINTS[keyHint.kind].label;
        if ((keyHint.kind !== kind || text !== label) && keyRef.current && labelRef.current) {
          kind = keyHint.kind;
          label = text;
          keyRef.current.textContent = touch ? TOUCH_KEYS[kind] : HINTS[kind].key;
          labelRef.current.textContent = text;
          el.setAttribute('aria-label', kind === 'interact' ? `${text} (E)` : HINTS[kind].aria);
        }
        // Kept whole on screen when the light hugs an edge.
        const half = el.offsetWidth / 2 + 10;
        const x = Math.round(Math.min(window.innerWidth - half, Math.max(half, window.innerWidth / 2 + keyHint.x)));
        const y = Math.round(window.innerHeight / 2 - keyHint.y);
        el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <button
      ref={ref}
      type="button"
      className="key-hint"
      data-visible="false"
      tabIndex={-1}
      aria-label={HINTS.shift.aria}
      onClick={(e) => {
        if (keyHint.kind === 'light') controls.light = true;
        else if (keyHint.kind === 'interact') controls.interact = true;
        else controls.shift = true;
        // Keep focus off the button so Space stays the land key instead of clicking it again.
        e.currentTarget.blur();
      }}
    >
      <kbd ref={keyRef}>{HINTS.shift.key}</kbd>
      <span ref={labelRef}>{HINTS.shift.label}</span>
    </button>
  );
}
