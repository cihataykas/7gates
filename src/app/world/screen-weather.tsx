'use client';

import { useEffect, useRef } from 'react';
import { useRealm } from './scene/realm-store';

// Weather on the glass between the visitor and the world, in the world's own art pixels: on the summit, frost creeps
// in from the edges; in the underworld, the edges burn dark red and heat rises off the bottom in wavering wisps.
// Nothing anywhere else.

type Wisp = { x: number; y: number; vy: number; ph: number; len: number; life: number };

const pixelSize = () => Math.max(2, Math.round(window.innerHeight / 450));
const hash = (x: number, y: number) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

export default function ScreenWeather() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const frostCanvas = document.createElement('canvas');
    const burnCanvas = document.createElement('canvas');
    let px = 0;
    let cw = 0;
    let ch = 0;
    // The frost: for each pixel, how far the frost must have grown to cover it (0 at the very edge); and its color.
    let frostAt: Float32Array = new Float32Array(0);
    let frostImg: ImageData | null = null;
    let frostDrawn = -1;
    let burn: ImageData | null = null;
    const fit = () => {
      px = pixelSize();
      cw = Math.ceil(window.innerWidth / px);
      ch = Math.ceil(window.innerHeight / px);
      canvas.width = cw;
      canvas.height = ch;
      canvas.style.width = `${cw * px}px`;
      canvas.style.height = `${ch * px}px`;
      frostAt = new Float32Array(cw * ch);
      for (let y = 0; y < ch; y++)
        for (let x = 0; x < cw; x++) {
          const d = Math.min(x, y, cw - 1 - x, ch - 1 - y);
          // Ragged, feathery: coarse noise and fine noise; corners first.
          const n = 0.6 * hash(Math.floor(x / 6), Math.floor(y / 6)) + 0.4 * hash(x, y);
          const corner = Math.min(Math.hypot(x, y), Math.hypot(cw - x, y), Math.hypot(x, ch - y), Math.hypot(cw - x, ch - y));
          frostAt[y * cw + x] = Math.min(d, corner * 0.55) / (10 + n * 34);
        }
      frostImg = ctx.createImageData(cw, ch);
      frostDrawn = -1;
      // The underworld's burning edges: in four hard steps, darkest red at the rim.
      burn = ctx.createImageData(cw, ch);
      for (let y = 0; y < ch; y++)
        for (let x = 0; x < cw; x++) {
          const dx = (x / cw) * 2 - 1;
          const dy = (y / ch) * 2 - 1;
          const r = Math.hypot(dx * 0.9, dy * 1.05);
          const k = Math.max(0, Math.min(1, (r - 0.62) / 0.5));
          const step = Math.floor(k * 4 + hash(x, y) * 0.6) / 4;
          const i = (y * cw + x) * 4;
          burn.data[i] = 70 - step * 40;
          burn.data[i + 1] = 6;
          burn.data[i + 2] = 4;
          burn.data[i + 3] = Math.round(Math.min(1, step) * 175);
        }
      burnCanvas.width = frostCanvas.width = cw;
      burnCanvas.height = frostCanvas.height = ch;
      burnCanvas.getContext('2d')?.putImageData(burn, 0, 0);
    };
    fit();
    window.addEventListener('resize', fit);

    const wisps: Wisp[] = [];
    const level = { underworld: 0 };
    let frost = 0;
    let last = performance.now();
    let raf = 0;

    const frame = () => {
      raf = requestAnimationFrame(frame);
      const now = performance.now();
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const { realm, crossing } = useRealm.getState();
      const on = (id: keyof typeof level) => (realm === id && !crossing ? 1 : 0);
      for (const id of Object.keys(level) as (keyof typeof level)[]) level[id] += (on(id) - level[id]) * Math.min(1, dt * (on(id) ? 0.8 : 2.5));
      frost = realm === 'summit' && !crossing ? Math.min(1, frost + dt / 14) : Math.max(0, frost - dt / 1.5);
      ctx.clearRect(0, 0, cw, ch);
      const t = now / 1000;

      // Frost from the edges in.
      if (frost > 0.001 && frostImg) {
        const k = Math.round(frost * 60) / 60;
        if (k !== frostDrawn) {
          frostDrawn = k;
          const data = frostImg.data;
          for (let i = 0; i < frostAt.length; i++) {
            const over = k * 1.15 - frostAt[i];
            const a = over <= 0 ? 0 : Math.min(1, over * 3);
            const sparkle = hash(i % cw, Math.floor(i / cw) + 7) > 0.93;
            data[i * 4] = sparkle ? 255 : 222;
            data[i * 4 + 1] = sparkle ? 255 : 236;
            data[i * 4 + 2] = 255;
            data[i * 4 + 3] = Math.round(a * (sparkle ? 230 : 150) * (a > 0.66 ? 1 : a > 0.33 ? 0.75 : 0.5));
          }
          // Drawn onto the canvas through a copy (putImageData would wipe the rest).
          frostCanvas.getContext('2d')?.putImageData(frostImg, 0, 0);
        }
        ctx.globalAlpha = Math.min(1, frost * 3);
        ctx.drawImage(frostCanvas, 0, 0);
        ctx.globalAlpha = 1;
      }

      // The underworld: burning edges, breathing with the lava; heat rising off the bottom.
      if (level.underworld > 0.01 && burn) {
        ctx.globalAlpha = level.underworld * (0.75 + 0.25 * Math.sin(t * 1.3) * Math.sin(t * 2.1 + 1));
        ctx.drawImage(burnCanvas, 0, 0);
        ctx.globalAlpha = 1;
        if (realm === 'underworld' && Math.random() < dt * 5) wisps.push({ x: Math.random() * cw, y: ch + 2, vy: 10 + Math.random() * 14, ph: Math.random() * 6, len: 4 + Math.floor(Math.random() * 7), life: 2.5 + Math.random() * 2 });
        for (let i = wisps.length - 1; i >= 0; i--) {
          const w = wisps[i];
          w.life -= dt;
          w.y -= w.vy * dt;
          if (w.life <= 0) {
            wisps.splice(i, 1);
            continue;
          }
          const a = Math.min(1, w.life / 1.5) * 0.16 * level.underworld;
          ctx.fillStyle = `rgba(255, 150, 70, ${a})`;
          for (let k = 0; k < w.len; k++) ctx.fillRect(Math.round(w.x + Math.sin(t * 2.4 + w.ph + k * 0.7) * 2), Math.round(w.y) + k, 1, 1);
        }
      } else if (wisps.length) wisps.length = 0;

      canvas.style.visibility = frost > 0.001 || level.underworld > 0.01 ? 'visible' : 'hidden';
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', fit);
    };
  }, []);

  return <canvas ref={ref} className="screen-weather" aria-hidden="true" />;
}
