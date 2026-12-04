'use client';

import { useEffect, useRef } from 'react';
import { genesis, genesisSince, GENESIS } from './scene/genesis';

// The opening's prompt: a few words in pixel letters that ride beside the pointer (on touch, under the light). Each
// letter's pixels gather in from a loose scatter; when the clicking starts they scatter away, and when it stops for a
// moment they gather again ("keep clicking" from then on). Until the world has made itself (the wanderer
// stands there) the page's frame and links stay hidden too; the page starts with them hidden.

// A 5-row pixel font, just the letters the prompt needs.
const GLYPHS: Record<string, string[]> = {
  A: ['.#.', '#.#', '###', '#.#', '#.#'],
  C: ['.##', '#..', '#..', '#..', '.##'],
  E: ['###', '#..', '##.', '#..', '###'],
  G: ['.##', '#..', '#.#', '#.#', '.##'],
  H: ['#.#', '#.#', '###', '#.#', '#.#'],
  I: ['###', '.#.', '.#.', '.#.', '###'],
  K: ['#.#', '#.#', '##.', '#.#', '#.#'],
  L: ['#..', '#..', '#..', '#..', '###'],
  N: ['#..#', '##.#', '#.##', '#..#', '#..#'],
  O: ['.#.', '#.#', '#.#', '#.#', '.#.'],
  P: ['##.', '#.#', '##.', '#..', '#..'],
  T: ['###', '.#.', '.#.', '.#.', '.#.'],
  W: ['#...#', '#...#', '#.#.#', '#.#.#', '.#.#.'],
  ' ': ['..', '..', '..', '..', '..'],
};

const PX = 2; // CSS px per font pixel
const LINE = 8; // font pixels from one line's top to the next
const ROOM = 26; // CSS px around the text for the scatter
const SPREAD = 0.7; // how staggered the pixels arrive (share of the gather)
const GATHER = 1.1; // seconds to gather
const SCATTER = 0.3; // seconds to scatter
const IDLE = 1.1; // seconds without a click before the words come back
const INK = '244, 228, 193';

type Dot = { x: number; y: number; sx: number; sy: number; d: number };

function layout(lines: string[]) {
  const dots: Dot[] = [];
  let width = 0;
  lines.forEach((line, row) => {
    let col = 0;
    for (const ch of line) {
      const g = GLYPHS[ch] ?? GLYPHS[' '];
      g.forEach((bits, y) => {
        for (let x = 0; x < bits.length; x++) {
          if (bits[x] !== '#') continue;
          const a = Math.random() * Math.PI * 2;
          const r = 8 + Math.random() * 16;
          dots.push({ x: (col + x) * PX, y: (row * LINE + y) * PX, sx: Math.cos(a) * r, sy: Math.sin(a) * r, d: 0 });
        }
      });
      col += g[0].length + 1;
    }
    width = Math.max(width, (col - 1) * PX);
  });
  // Left to right, loosely: the words write themselves in.
  for (const dot of dots) dot.d = SPREAD * (0.65 * (dot.x / Math.max(1, width)) + 0.35 * Math.random());
  return { dots, width, height: ((lines.length - 1) * LINE + 5) * PX };
}

const easeOutCubic = (v: number) => 1 - Math.pow(1 - v, 3);

export default function GenesisHint() {
  const ref = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const root = ref.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!root || !canvas || !ctx) return;
    const page = root.closest<HTMLElement>('.world-page');
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    const verb = coarse ? 'TAP' : 'CLICK';
    const first = [`${verb} TO WAKE`, 'THE LIGHT'];
    const again = [`KEEP ${verb}ING`.replace('TAPING', 'TAPPING')];
    const label = root.querySelector('.genesis-label');

    const sizes = [layout(first), layout(again)];
    const w = Math.max(...sizes.map((s) => s.width)) + ROOM * 2;
    const h = Math.max(...sizes.map((s) => s.height)) + ROOM * 2;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.ceil(w * dpr);
    canvas.height = Math.ceil(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;

    let words = first;
    let text = sizes[0];
    const setWords = (next: string[]) => {
      words = next;
      text = layout(next);
      if (label) label.textContent = next.join(' ').toLowerCase();
    };
    setWords(first);

    // The pointer, and where the words are (they trail it a little).
    const pointer = { x: window.innerWidth / 2, y: window.innerHeight / 2, seen: false };
    const at = { x: pointer.x, y: pointer.y };
    const move = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      if (!pointer.seen) {
        at.x = pointer.x;
        at.y = pointer.y;
      }
      pointer.seen = true;
    };
    window.addEventListener('pointermove', move);

    let level = 0;
    let last = performance.now() / 1000;
    let frame = 0;
    let dark: string | null = null;
    const tick = () => {
      const t = performance.now() / 1000;
      const dt = Math.min(0.05, t - last);
      last = t;
      const since = genesisSince();
      // Dark until the world has made itself (skipped: at once).
      const isDark = genesis.mode === 'name' || genesis.mode === 'wait' || (since !== null && since < GENESIS.skip * 0.5 && !genesis.done);
      const d = String(isDark);
      if (page && d !== dark) page.dataset.genesis = dark = d;
      if (!isDark && level <= 0) {
        if (page) page.dataset.genesis = 'false';
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        return;
      }

      const waiting = genesis.mode === 'wait';
      const show =
        waiting && t - genesis.litAt > 1.6 && t - genesis.clickAt > IDLE && genesis.charge < 0.95;
      level = show ? Math.min(1, level + dt / GATHER) : Math.max(0, level - dt / SCATTER);
      // Once he has clicked, the words change while they are away.
      if (level === 0 && genesis.clickAt > 0 && words === first) setWords(again);
      root.dataset.visible = String(level > 0);

      // Placed beside the pointer, kept on screen; on touch, under the light.
      const follow = 1 - Math.pow(0.0005, dt);
      at.x += (pointer.x - at.x) * follow;
      at.y += (pointer.y - at.y) * follow;
      let x: number;
      let y: number;
      if (coarse || !pointer.seen) {
        x = window.innerWidth / 2 - text.width / 2;
        y = window.innerHeight / 2 + 70;
      } else {
        x = Math.min(window.innerWidth - text.width - 12, at.x + 18);
        y = Math.min(window.innerHeight - text.height - 12, at.y + 22);
        if (x < at.x + 18) x = Math.max(12, at.x - 18 - text.width);
      }
      canvas.style.transform = `translate3d(${Math.round(x - ROOM)}px, ${Math.round(y - ROOM)}px, 0)`;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      if (level > 0) {
        // A slow, stepped breath, like the light's.
        const breath = 0.78 + 0.22 * Math.round(Math.sin(t * 2.4) * 3) / 3;
        const reach = level * (1 + SPREAD);
        for (const dot of text.dots) {
          const p = Math.min(1, Math.max(0, reach - dot.d));
          if (p <= 0) continue;
          const e = easeOutCubic(p);
          ctx.fillStyle = `rgba(${INK}, ${(e * breath).toFixed(3)})`;
          ctx.fillRect(Math.round(ROOM + dot.x + dot.sx * (1 - e)), Math.round(ROOM + dot.y + dot.sy * (1 - e)), PX, PX);
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', move);
    };
  }, []);

  return (
    <div ref={ref} className="genesis-hint" data-visible="false">
      <canvas ref={canvasRef} aria-hidden="true" />
      <span className="genesis-label" aria-live="polite" />
    </div>
  );
}
