'use client';

import { useEffect, useRef, useState } from 'react';
import { isTouch, portrait } from './scene/controls';
import { disintegrate } from './snap';

// A phone held upright sees only this: in the dark, a pixel phone turning onto its side and big pixel words asking
// for the same. Turned sideways, the words and the phone go to dust (as the name does, snap.ts) and the world goes on
// from where it waits (the name prompt first). Upright again later, it comes back over everything.

const GLYPHS: Record<string, string[]> = {
  A: ['.#.', '#.#', '###', '#.#', '#.#'],
  D: ['##.', '#.#', '#.#', '#.#', '##.'],
  E: ['###', '#..', '##.', '#..', '###'],
  H: ['#.#', '#.#', '###', '#.#', '#.#'],
  I: ['###', '.#.', '.#.', '.#.', '###'],
  L: ['#..', '#..', '#..', '#..', '###'],
  N: ['#..#', '##.#', '#.##', '#..#', '#..#'],
  O: ['.#.', '#.#', '#.#', '#.#', '.#.'],
  P: ['##.', '#.#', '##.', '#..', '#..'],
  R: ['##.', '#.#', '##.', '#.#', '#.#'],
  S: ['.##', '#..', '.#.', '..#', '##.'],
  T: ['###', '.#.', '.#.', '.#.', '.#.'],
  U: ['#.#', '#.#', '#.#', '#.#', '###'],
  W: ['#...#', '#...#', '#.#.#', '#.#.#', '.#.#.'],
  Y: ['#.#', '#.#', '.#.', '.#.', '.#.'],
  ' ': ['..', '..', '..', '..', '..'],
};
const CREAM = '#f4e4c1';
const GOLD = '#e8b04a';
const SCREEN = '#2b1f4a';
const GLASS = '#5a4790';
const DIM = '#9a8a9e';
const ICON = 26; // cells across the icon
const CELL = 3; // art px per icon cell
const BIG = 2; // art px per big-letter pixel
const LOOP = 2.6; // s: upright, turning, sideways, back

const textWidth = (s: string) => s.split('').reduce((w, ch) => w + (GLYPHS[ch] ?? GLYPHS[' '])[0].length + 1, -1);

function text(ctx: CanvasRenderingContext2D, s: string, cx: number, y: number, k: number, color: string) {
  let x = Math.round(cx - (textWidth(s) * k) / 2);
  ctx.fillStyle = color;
  for (const ch of s.split('')) {
    const g = GLYPHS[ch] ?? GLYPHS[' '];
    g.forEach((bits, gy) => {
      for (let gx = 0; gx < bits.length; gx++) if (bits[gx] === '#') ctx.fillRect(x + gx * k, y + gy * k, k, k);
    });
    x += (g[0].length + 1) * k;
  }
}

const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);

// The phone at `angle` (0 upright, -π/2 sideways), cell by cell: its rim, its glass, the earpiece and a spark of light.
function phone(ctx: CanvasRenderingContext2D, ox: number, oy: number, angle: number) {
  const c = ICON / 2;
  const cos = Math.cos(-angle);
  const sin = Math.sin(-angle);
  const W = 5.6; // half width, cells
  const H = 9.6; // half height
  for (let gy = 0; gy < ICON; gy++) {
    for (let gx = 0; gx < ICON; gx++) {
      const px = gx + 0.5 - c;
      const py = gy + 0.5 - c;
      const x = px * cos - py * sin;
      const y = px * sin + py * cos;
      if (Math.abs(x) > W || Math.abs(y) > H) continue;
      let color = SCREEN;
      if (Math.abs(x) > W - 1.2 || Math.abs(y) > H - 1.2) color = CREAM;
      else if (y < -H + 2.4 && Math.abs(x) < 1.6) color = CREAM;
      else if (y > H - 2.4 && Math.abs(x) < 1.1) color = CREAM;
      else if (x - y * 0.5 > 0.4 && x - y * 0.5 < 1.8) color = GLASS;
      ctx.fillStyle = color;
      ctx.fillRect(ox + gx * CELL, oy + gy * CELL, CELL, CELL);
    }
  }
}

// The arrow round the phone: a quarter turn, its head showing the way.
function arrow(ctx: CanvasRenderingContext2D, ox: number, oy: number, shown: number) {
  const c = ICON / 2;
  const r = 12.2;
  ctx.fillStyle = GOLD;
  const from = -Math.PI * 0.95;
  const to = -Math.PI * 0.55;
  const steps = 14;
  const end = Math.max(1, Math.round(steps * shown));
  let last = { gx: 0, gy: 0 };
  for (let i = 0; i <= end; i++) {
    const a = from + ((to - from) * i) / steps;
    const gx = Math.round(c + Math.cos(a) * r - 0.5);
    const gy = Math.round(c + Math.sin(a) * r - 0.5);
    ctx.fillRect(ox + gx * CELL, oy + gy * CELL, CELL, CELL);
    last = { gx, gy };
  }
  // The head, pointing on round the turn (to the right, a little down).
  for (const [dx, dy] of [
    [-1, -1],
    [-1, 1],
    [-2, -2],
    [-2, 2],
  ])
    ctx.fillRect(ox + (last.gx + dx) * CELL, oy + (last.gy + dy) * CELL, CELL, CELL);
}

export default function RotateGate() {
  const [phase, setPhase] = useState<'off' | 'shown' | 'leaving'>('off');
  const gate = useRef<HTMLDivElement>(null);
  const art = useRef<HTMLCanvasElement>(null);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const unit = () => Math.max(2, Math.round(Math.max(window.innerHeight, window.innerWidth) / 450));

  // Upright on a touch screen: shown. Turned: gone to dust, once the page has settled into its new shape.
  useEffect(() => {
    let settle = 0;
    const check = () => {
      const upright = isTouch() && window.innerHeight > window.innerWidth;
      // Still blocked while it goes to dust: the name comes in as the dust clears (below).
      if (upright) portrait.blocked = true;
      else if (phaseRef.current === 'off') portrait.blocked = false;
      window.clearTimeout(settle);
      if (upright && phaseRef.current !== 'shown') setPhase('shown');
      if (!upright && phaseRef.current === 'shown') settle = window.setTimeout(() => setPhase('leaving'), 260);
    };
    check();
    window.addEventListener('resize', check);
    window.addEventListener('orientationchange', check);
    return () => {
      window.clearTimeout(settle);
      window.removeEventListener('resize', check);
      window.removeEventListener('orientationchange', check);
      portrait.blocked = false;
    };
  }, []);

  // While shown: the phone turns over and over, the canvas kept on the art-pixel grid in the middle.
  useEffect(() => {
    const c = art.current;
    if (phase !== 'shown' || !c) return;
    const lines = ['TURN YOUR PHONE', 'SIDEWAYS'];
    const small = 'THE WORLD IS WIDER THAN THIS';
    const w = Math.max(ICON * CELL, ...lines.map((l) => textWidth(l) * BIG), textWidth(small)) + 8;
    const iconY = 4;
    const textY = iconY + ICON * CELL + 14;
    const smallY = textY + lines.length * 7 * BIG + 8;
    const h = smallY + 5 + 4;
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const start = performance.now();
    let raf = 0;
    const frame = () => {
      const u = unit();
      c.style.width = `${w * u}px`;
      c.style.height = `${h * u}px`;
      c.style.left = `${Math.floor((window.innerWidth - w * u) / 2 / u) * u}px`;
      c.style.top = `${Math.floor((window.innerHeight - h * u) / 2 / u) * u}px`;
      const t = (((performance.now() - start) / 1000) % LOOP) / LOOP;
      // Upright a beat, turning, sideways a beat, back upright quickly.
      const k = t < 0.25 ? 0 : t < 0.55 ? ease((t - 0.25) / 0.3) : t < 0.85 ? 1 : 1 - ease((t - 0.85) / 0.15);
      ctx.clearRect(0, 0, w, h);
      const ox = Math.round((w - ICON * CELL) / 2);
      phone(ctx, ox, iconY, (-Math.PI / 2) * k);
      arrow(ctx, ox, iconY, t < 0.25 ? 1 : t < 0.55 ? 1 - k * 0.7 : t < 0.85 ? 0.3 : 1);
      lines.forEach((l, i) => text(ctx, l, w / 2, textY + i * 7 * BIG, BIG, CREAM));
      text(ctx, small, w / 2, smallY, 1, DIM);
      raf = requestAnimationFrame(frame);
    };
    frame();
    return () => cancelAnimationFrame(raf);
  }, [phase]);

  // Leaving: the words and the phone to dust, the dark lifting behind them.
  useEffect(() => {
    const c = art.current;
    const host = gate.current;
    if (phase !== 'leaving' || !c || !host) return;
    const u = unit();
    c.style.left = `${Math.floor((window.innerWidth - c.width * u) / 2 / u) * u}px`;
    c.style.top = `${Math.floor((window.innerHeight - c.height * u) / 2 / u) * u}px`;
    let alive = true;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const dust = reduced ? new Promise<void>((r) => window.setTimeout(r, 500)) : disintegrate(c, u, host);
    c.style.visibility = 'hidden';
    const free = window.setTimeout(() => {
      if (alive) portrait.blocked = false;
    }, 900);
    void dust.then(() => {
      if (alive && phaseRef.current === 'leaving') setPhase('off');
    });
    return () => {
      alive = false;
      window.clearTimeout(free);
      c.style.visibility = '';
    };
  }, [phase]);

  if (phase === 'off') return null;
  return (
    <div ref={gate} className="rotate-gate touch-ui" data-phase={phase} role="alert" aria-label="Turn your phone sideways">
      <div className="rotate-back" />
      <canvas ref={art} className="rotate-art" aria-hidden="true" />
    </div>
  );
}
