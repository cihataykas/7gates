'use client';

import { useEffect, useRef } from 'react';
import { nameTag } from './scene/controls';
import { usePlayer } from './scene/player';

// The visitor's name floating over their wanderer, in every realm (the realms say where his head is each frame).
export default function NameTag() {
  const name = usePlayer((s) => s.name);
  const named = usePlayer((s) => s.named);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let frame = 0;
    let shown: boolean | null = null;
    const tick = () => {
      const el = ref.current;
      if (el) {
        if (nameTag.visible !== shown) el.dataset.visible = String((shown = nameTag.visible));
        const x = Math.round(window.innerWidth / 2 + nameTag.x);
        const y = Math.round(window.innerHeight / 2 - nameTag.y);
        el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  if (!named || !name) return null;
  return (
    <div ref={ref} className="name-tag" data-visible="false" aria-hidden="true">
      {name}
    </div>
  );
}
