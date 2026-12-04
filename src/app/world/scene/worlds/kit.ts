import * as THREE from 'three';
import {
  figureGeometry,
  figureMotes,
  glowing,
  makeFigure,
  makeLayer,
  makeWeather,
  sampleImage,
  type Figure,
  type LayerOptions,
  type Motes,
  type Rect,
  type WeatherOptions,
} from '../particle-world';
import type { BuildCtx } from './types';

// What the worlds are built from: their paintings as layers of motes, their figures, their weather.

// The full paintings are 3:2; the strips (made to wrap) are a little narrower.
export const PAINTING = 683 / 1024;
export const STRIP = 832 / 1024;

// The part of a painting between two heights (fractions, from its top).
export const rows = (top: number, bottom: number): Rect => ({ x: 0, y: top, w: 1, h: bottom - top });

// A painting (or the part `crop` keeps) `w` wide from (x, y), keeping its shape.
export const at = (x: number, y: number, w: number, crop: Rect = rows(0, 1), shape = PAINTING): Rect => ({
  x,
  y,
  w,
  h: (w * shape * crop.h) / crop.w,
});

// `fixed`: it stays put while the deck rocks (the sky, the sea), instead of rocking with it.
type PaintOptions = Omit<LayerOptions, 'rect'> & { room?: string; fixed?: boolean };

export async function paint(ctx: BuildCtx, name: string, rect: Rect, o: PaintOptions) {
  const img = await ctx.image(name);
  const layer = makeLayer(ctx.shared, sampleImage(img, rect, o.pitch, o.flip, o.crop), { ...o, rect });
  ctx.add({ ...layer, fixed: o.fixed }, o.room);
  return layer;
}

// A strip of scenery `n` times side by side from (x, y), each copy `w` wide: one layer `n · w` wide that slides
// past and wraps (see the scroll motion), so a short painting makes a long view.
export async function strip(ctx: BuildCtx, name: string, x: number, y: number, w: number, n: number, o: PaintOptions & { crop?: Rect }) {
  const img = await ctx.image(name);
  const crop = o.crop ?? rows(0, 1);
  const one = sampleImage(img, at(x, y, w, crop, STRIP), o.pitch, false, crop);
  const motes = tile(one, w, n);
  const layer = makeLayer(ctx.shared, motes, { ...o, rect: { x, y, w: w * n, h: at(0, 0, w, crop, STRIP).h } });
  ctx.add({ ...layer, fixed: o.fixed }, o.room);
  return layer;
}

function tile(m: Motes, w: number, n: number): Motes {
  const count = m.seed.length;
  const pos = new Float32Array(count * 3 * n);
  const col = new Float32Array(count * 3 * n);
  const seed = new Float32Array(count * n);
  for (let k = 0; k < n; k++) {
    for (let i = 0; i < count; i++) {
      pos[(k * count + i) * 3] = m.pos[i * 3] + k * w;
      pos[(k * count + i) * 3 + 1] = m.pos[i * 3 + 1];
    }
    col.set(m.col, k * count * 3);
    for (let i = 0; i < count; i++) seed[k * count + i] = (m.seed[i] + k * 0.618) % 1;
  }
  return { pos, col, seed };
}

// Figures drawn from a sheet's sprites (`name_0`, `name_1`, …), `height` tall at scale 1; `count` of them, each
// using sprite `pick(i)`. They share their sprites' motes.
export async function cast(
  ctx: BuildCtx,
  name: string,
  sprites: number,
  count: number,
  height: number,
  pitch: number,
  room?: string,
  pick: (i: number) => number = (i) => i % sprites,
): Promise<Figure[]> {
  const images = await Promise.all(Array.from({ length: sprites }, (_, i) => ctx.image(`${name}_${i}`)));
  const geometries = images.map((img) => figureGeometry(figureMotes(img, height, pitch)));
  const figures = Array.from({ length: count }, (_, i) => makeFigure(ctx.shared, geometries[pick(i)], pitch, height));
  figures.forEach((f) => ctx.add({ points: f.points, vis: f.vis, dispose: f.dispose }, room));
  ctx.add({ dispose: () => geometries.forEach((g) => g.dispose()) });
  return figures;
}

// A figure made of a few motes placed by hand (eyes in the dark): `dots` are x, y (realm px, from its feet) and a
// color.
// `glow`: drawn as light (see glowing); `fixed`: it stays put while the deck rocks.
export function dotted(ctx: BuildCtx, dots: [number, number, string][], pitch: number, room?: string, o: { glow?: boolean; fixed?: boolean } = {}): Figure {
  const c = new THREE.Color();
  const motes: Motes = {
    pos: new Float32Array(dots.flatMap(([x, y]) => [x, y, 0])),
    col: new Float32Array(dots.flatMap(([, , hex]) => c.set(hex).toArray())),
    seed: new Float32Array(dots.map((_, i) => (i * 0.37) % 1)),
  };
  const geometry = figureGeometry(motes);
  const f = makeFigure(ctx.shared, geometry, pitch, 4);
  if (o.glow) glowing(f.material);
  ctx.add({ points: f.points, vis: f.vis, fixed: o.fixed, dispose: () => (f.dispose(), geometry.dispose()) }, room);
  return f;
}

export function weather(ctx: BuildCtx, o: WeatherOptions & { fixed?: boolean }, room?: string) {
  const w = makeWeather(ctx.shared, o);
  ctx.add({ ...w, fixed: o.fixed }, room);
  return w;
}

// An animation: the frames of one row of a sheet (`name_row_0`, `name_row_1`, …, all the same size, lined up), as
// motes `height` tall at scale 1 around the figure's feet (or, with `center`, its middle).
export async function frames(ctx: BuildCtx, name: string, row: number, n: number, height: number, pitch: number, center = false) {
  const images = await Promise.all(Array.from({ length: n }, (_, i) => ctx.image(`${name}_${row}_${i}`)));
  const geometries = images.map((img) => {
    const m = figureMotes(img, height, pitch);
    if (center) for (let i = 1; i < m.pos.length; i += 3) m.pos[i] += height / 2;
    return figureGeometry(m);
  });
  ctx.add({ dispose: () => geometries.forEach((g) => g.dispose()) });
  return geometries;
}

// A figure that plays such frames (one of them shown at a time, see Figure.show).
export function actor(ctx: BuildCtx, geometries: THREE.BufferGeometry[], pitch: number, height: number, room?: string): Figure {
  const f = makeFigure(ctx.shared, geometries[0], pitch, height);
  ctx.add({ points: f.points, vis: f.vis, dispose: f.dispose }, room);
  return f;
}

// The frame to show `t` seconds into a loop of `n` frames at `fps`.
export const frameAt = (t: number, n: number, fps: number) => ((Math.floor(t * fps) % n) + n) % n;

// Something cut out of a painting to move on its own (see PIECES): its picture as motes around `pivot` (realm px),
// which is what it turns about and where it is placed; `rect` is where it was in the painting (realm px).
export async function piece(ctx: BuildCtx, name: string, rect: Rect, pivot: { x: number; y: number }, pitch: number, room?: string) {
  const img = await ctx.image(name);
  const geometry = figureGeometry(sampleImage(img, { x: rect.x - pivot.x, y: rect.y - pivot.y, w: rect.w, h: rect.h }, pitch));
  const f = makeFigure(ctx.shared, geometry, pitch, rect.h);
  f.material.uniforms.uLegs.value = 0;
  f.set(pivot.x, pivot.y, 1, 1);
  ctx.add({ points: f.points, vis: f.vis, dispose: () => (f.dispose(), geometry.dispose()) }, room);
  return f;
}

// Where a piece (fractions of its painting, see PIECES) is in the realm, given where the painting is.
export function placed(p: { x: number; y: number; w: number; h: number; px: number; py: number }, painting: Rect) {
  return {
    rect: { x: painting.x + p.x * painting.w, y: painting.y + p.y * painting.h, w: p.w * painting.w, h: p.h * painting.h },
    pivot: { x: painting.x + p.px * painting.w, y: painting.y + p.py * painting.h },
  };
}

// Reads where a painting is darkest (realm px), to hide things in: `n` spots within `area`, darker than `below`.
export function darkSpots(img: HTMLImageElement, rect: Rect, area: Rect, below: number, n: number) {
  const cols = 96;
  const rows_ = Math.round((cols * rect.h) / rect.w);
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  ctx.canvas.width = cols;
  ctx.canvas.height = rows_;
  ctx.drawImage(img, 0, 0, cols, rows_);
  const data = ctx.getImageData(0, 0, cols, rows_).data;
  const spots: { x: number; y: number }[] = [];
  for (let y = 1; y < rows_ - 1; y++) {
    for (let x = 1; x < cols - 1; x++) {
      const p = { x: rect.x + ((x + 0.5) / cols) * rect.w, y: rect.y + ((y + 0.5) / rows_) * rect.h };
      if (p.x < area.x || p.x > area.x + area.w || p.y < area.y || p.y > area.y + area.h) continue;
      let lum = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const i = ((y + dy) * cols + x + dx) * 4;
          lum += (data[i] * 0.3 + data[i + 1] * 0.55 + data[i + 2] * 0.15) / 255;
        }
      if (lum / 9 < below) spots.push(p);
    }
  }
  // Spread out: shuffle (seeded), then keep those not too near one kept already.
  let s = 9;
  const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = spots.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [spots[i], spots[j]] = [spots[j], spots[i]];
  }
  const kept: { x: number; y: number }[] = [];
  for (const p of spots) {
    if (kept.every((q) => Math.hypot(p.x - q.x, p.y - q.y) > 90)) kept.push(p);
    if (kept.length >= n) break;
  }
  return kept;
}

export const seeded = (seed: number) => {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
};

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
export const smooth = (v: number) => {
  const k = clamp01(v);
  return k * k * (3 - 2 * k);
};

// A stalactite hanging down from y 0: wide at the root, a point at the tip, its edges in the two lighter colors.
export function spikes(rand: () => number, o: { width: number; length: number; colors: [string, string, string]; pitch: number }) {
  const dots: [number, number, string][] = [];
  for (let y = 0; y < o.length; y += o.pitch) {
    const half = (o.width / 2) * Math.pow(1 - y / o.length, 1.4) + (rand() - 0.5) * o.pitch;
    for (let x = -half; x <= half; x += o.pitch) {
      const edge = Math.abs(x) > half - o.pitch * 1.5;
      dots.push([Math.round(x / o.pitch) * o.pitch, y, edge && x > 0 ? o.colors[2] : edge ? o.colors[1] : o.colors[0]]);
    }
  }
  return dots;
}
