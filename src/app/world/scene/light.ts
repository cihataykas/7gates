import { useParticles, type MorphRequest } from '../../particles/engine/store';
import type { AlphaMap } from './materials';
import { WANDERER } from './sprites.generated';
import { ROW } from './walker';
import type { Dir } from './world-map';

// The wanderer's light: his body as particles, the orb he flies as, and particle sculptures built from images.

export const ORB = { radius: 26, speed: 650, accel: 3400, gather: 0.12, condense: 0.32 };
export const BODY_CENTER = 62; // art px above the feet, where the orb forms

// Every opaque pixel of one walk frame, as particle points around the feet (screen units, y up).
export function silhouette(sheet: AlphaMap, dir: Dir, frame: number, scale: number): Float32Array {
  const { cellW, cellH } = WANDERER;
  const x0 = frame * cellW;
  const y0 = ROW[dir] * cellH;
  const out: number[] = [];
  for (let y = 0; y < cellH; y++) {
    for (let x = 0; x < cellW; x++) {
      const i = ((y0 + y) * sheet.width + x0 + x) * 4;
      if (sheet.data[i + 3] < 128) continue;
      out.push(
        (x + 0.5 - cellW / 2) * scale,
        (cellH - 2 - (y + 0.5)) * scale,
        sheet.data[i] / 255,
        sheet.data[i + 1] / 255,
        sheet.data[i + 2] / 255,
        1,
      );
    }
  }
  return new Float32Array(out);
}

// A dense disc of light: white-hot core, gold rim.
export function orbPoints(scale: number): Float32Array {
  const n = 2400;
  const out = new Float32Array(n * 6);
  for (let i = 0; i < n; i++) {
    const r = Math.sqrt(Math.random());
    const a = Math.random() * Math.PI * 2;
    const o = i * 6;
    out[o] = Math.cos(a) * r * ORB.radius * scale;
    out[o + 1] = Math.sin(a) * r * ORB.radius * scale;
    out[o + 2] = 1;
    out[o + 3] = 0.97 - 0.25 * r;
    out[o + 4] = 0.85 - 0.6 * r;
    out[o + 5] = 1;
  }
  return out;
}

// The orb breaking up: its particles fly apart into a wide, sparse ring around where it was and fade out on the way
// (their targets are transparent), so the light comes apart rather than stopping.
export function burstPoints(scale: number): Float32Array {
  const n = 2400;
  const out = new Float32Array(n * 6);
  for (let i = 0; i < n; i++) {
    const r = (1.6 + Math.pow(Math.random(), 0.7) * 5) * ORB.radius * scale;
    const a = Math.random() * Math.PI * 2;
    out.set([Math.cos(a) * r, Math.sin(a) * r, 1, 0.9, 0.55, 0], i * 6);
  }
  return out;
}

// Morph the particle field to raw points and publish an empty stage so it builds right away.
export function morphPoints(request: MorphRequest) {
  useParticles.getState().morph(request);
  const { version, setStage } = useParticles.getState();
  setStage(version, null);
}

// Pixels of a canvas as points, trimmed to what counts and scaled so it stands `height` screen units tall on its
// bottom center (y up). `key` picks which pixels count: opaque ones, or for logos on white, saturated ones.
export function canvasPoints(ctx: CanvasRenderingContext2D, height: number, key: 'alpha' | 'ink' = 'alpha'): Float32Array {
  const { width: w, height: h } = ctx.canvas;
  const data = ctx.getImageData(0, 0, w, h).data;
  const kept: number[] = [];
  let x0 = w;
  let x1 = 0;
  let y0 = h;
  let y1 = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      if (data[i + 3] < 110) continue;
      if (key === 'ink' && Math.max(r, g, b) - Math.min(r, g, b) < 60) continue;
      kept.push(x, y, r, g, b);
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
  }
  const s = height / Math.max(1, y1 - y0 + 1);
  const cx = (x0 + x1 + 1) / 2;
  const out = new Float32Array((kept.length / 5) * 6);
  for (let k = 0, o = 0; k < kept.length; k += 5, o += 6) {
    out[o] = (kept[k] + 0.5 - cx) * s;
    out[o + 1] = (y1 + 1 - kept[k + 1] - 0.5) * s;
    out[o + 2] = kept[k + 2] / 255;
    out[o + 3] = kept[k + 3] / 255;
    out[o + 4] = kept[k + 4] / 255;
    out[o + 5] = 1;
  }
  return out;
}

const images = new Map<string, Promise<HTMLImageElement>>();
export function loadImage(src: string) {
  if (!images.has(src)) {
    images.set(
      src,
      new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = src;
      }),
    );
  }
  return images.get(src)!;
}

// An image at its own size (at most `maxRows` tall), as a canvas ready for canvasPoints.
export async function imageCanvas(src: string, maxRows: number) {
  const img = await loadImage(src);
  const h = Math.min(maxRows, img.naturalHeight);
  const w = Math.max(1, Math.round((img.naturalWidth / img.naturalHeight) * h));
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  ctx.canvas.width = w;
  ctx.canvas.height = h;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(img, 0, 0, w, h);
  return ctx;
}
