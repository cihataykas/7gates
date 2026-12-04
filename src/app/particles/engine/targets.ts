import * as THREE from 'three';
import type { Palette, RGB } from './look';
import type { MorphRequest } from './store';

export type Viewport = { width: number; height: number };

export type MediaSource = {
  texture: THREE.Texture;
  rect: [number, number, number, number];
  dispose: () => void;
};

// For a live shape: particle i (i < used) is aimed at point map[i], offset by its own jitter.
export type LiveTargets = { points: Float32Array; used: number; jitter: Float32Array; map: Int32Array };

export type BuiltTargets = {
  pos: Float32Array;
  col: Float32Array;
  pointSize: number;
  // Size of a live shape's free particles (see MorphRequest), else the same as pointSize.
  freeSize: number;
  // The swirl the particles leave for this shape with.
  swirl: number;
  crystallize: boolean;
  media: MediaSource | null;
  live: LiveTargets | null;
};

// Share of particles that form the shape; the rest drift as ambient dust.
const SHAPE_SHARE = 0.84;

function mix(a: RGB, b: RGB, t: number, out: Float32Array, o: number) {
  out[o] = a[0] + (b[0] - a[0]) * t;
  out[o + 1] = a[1] + (b[1] - a[1]) * t;
  out[o + 2] = a[2] + (b[2] - a[2]) * t;
}

function permutation(n: number) {
  const a = new Uint32Array(n);
  for (let i = 0; i < n; i++) a[i] = i;
  for (let i = n - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0;
    const t = a[i];
    a[i] = a[j];
    a[j] = t;
  }
  return a;
}

function ambient(pos: Float32Array, col: Float32Array, i: number, vp: Viewport, palette: Palette) {
  const o = i * 4;
  pos[o] = (Math.random() - 0.5) * vp.width * 1.05;
  pos[o + 1] = (Math.random() - 0.5) * vp.height * 1.05;
  pos[o + 2] = 0;
  pos[o + 3] = 0;
  mix(palette.ambient[0], palette.ambient[1], Math.random(), col, o);
  const [lo, hi] = palette.ambientAlpha;
  col[o + 3] = Math.random() < palette.ambientVisible ? lo + Math.random() * (hi - lo) : 0;
}

function place(pos: Float32Array, o: number, vp: Viewport, x: number, y: number) {
  pos[o] = x - vp.width / 2;
  pos[o + 1] = vp.height / 2 - y;
  pos[o + 2] = 0;
  pos[o + 3] = 1;
}

function context2d(w: number, h: number) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas.getContext('2d', { willReadFrequently: true })!;
}

// Rasterizes the element's own text with its computed font, so particles land on the exact glyphs the DOM draws.
function textTargets(
  el: HTMLElement,
  vp: Viewport,
  count: number,
  pos: Float32Array,
  col: Float32Array,
  order: Uint32Array,
  palette: Palette,
) {
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  const w = Math.max(1, Math.ceil(r.width));
  const h = Math.max(1, Math.ceil(r.height));
  const ctx = context2d(w, h);
  const text = el.textContent ?? '';
  ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  // Match the DOM's spacing where the canvas supports it (Chrome, Safari 17+), so glyphs line up.
  const spaced = ctx as CanvasRenderingContext2D & { letterSpacing?: string; wordSpacing?: string };
  if ('letterSpacing' in ctx) spaced.letterSpacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing;
  if ('wordSpacing' in ctx) spaced.wordSpacing = cs.wordSpacing === 'normal' ? '0px' : cs.wordSpacing;
  const m = ctx.measureText(text);
  const baseline = (h - (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent)) / 2 + m.fontBoundingBoxAscent;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#fff';
  ctx.fillText(text, w / 2, baseline);

  const data = ctx.getImageData(0, 0, w, h).data;
  const cand: number[] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3] > 110) cand.push(x, y);
  }
  const n = cand.length / 2;
  if (!n) return 0;

  const shape = Math.floor(count * SHAPE_SHARE);
  // Keep perceived brightness constant whatever the glyph area: fewer pixels per particle → dimmer particles.
  const alpha = palette.textAlpha ?? Math.min(0.9, Math.max(0.07, n / (shape * 2.2)));
  for (let k = 0; k < shape; k++) {
    const o = order[k] * 4;
    const j = ((Math.random() * n) | 0) * 2;
    const px = cand[j] + Math.random();
    const py = cand[j + 1] + Math.random();
    place(pos, o, vp, r.left + px, r.top + py);
    mix(palette.text[0], palette.text[1], px / w, col, o);
    col[o + 3] = alpha;
  }
  return shape;
}

type Sampler = ((x: number, y: number) => [number, number, number]) | null;

// Lays particles on a grid filling the element's rounded box; colors come from the sampler or, for video, from the GPU.
function gridTargets(
  el: HTMLElement,
  vp: Viewport,
  count: number,
  pos: Float32Array,
  col: Float32Array,
  order: Uint32Array,
  sample: Sampler,
) {
  const r = el.getBoundingClientRect();
  const radius = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
  const budget = Math.floor(count * SHAPE_SHARE);
  const spacing = Math.sqrt((r.width * r.height) / budget);
  const cols = Math.floor(r.width / spacing);
  const rows = Math.floor(r.height / spacing);
  const sx = r.width / cols;
  const sy = r.height / rows;
  let k = 0;
  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      const x = (gx + 0.5) * sx;
      const y = (gy + 0.5) * sy;
      const cx = Math.min(x, r.width - x);
      const cy = Math.min(y, r.height - y);
      if (cx < radius && cy < radius && Math.hypot(radius - cx, radius - cy) > radius) continue;
      const o = order[k++] * 4;
      // Jitter within the cell breaks the moiré a perfect grid makes against the pixel grid.
      place(pos, o, vp, r.left + x + (Math.random() - 0.5) * sx * 0.7, r.top + y + (Math.random() - 0.5) * sy * 0.7);
      const c = sample ? sample(x, y) : [0.2, 0.2, 0.3];
      col[o] = c[0] * 1.2;
      col[o + 1] = c[1] * 1.2;
      col[o + 2] = c[2] * 1.2;
      col[o + 3] = 1;
    }
  }
  return { used: k, spacing: Math.min(sx, sy), rect: r };
}

async function imageSampler(src: string, el: HTMLElement): Promise<Sampler> {
  const img = new Image();
  img.src = src;
  await img.decode();
  const r = el.getBoundingClientRect();
  const w = Math.max(1, Math.round(r.width));
  const h = Math.max(1, Math.round(r.height));
  const ctx = context2d(w, h);
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;
  return (x, y) => {
    const o = (Math.min(h - 1, y | 0) * w + Math.min(w - 1, x | 0)) * 4;
    return [data[o] / 255, data[o + 1] / 255, data[o + 2] / 255];
  };
}

async function loadVideo(src: string): Promise<{ texture: THREE.VideoTexture; dispose: () => void }> {
  const video = document.createElement('video');
  video.src = src;
  video.muted = true;
  video.loop = true;
  video.playsInline = true;
  video.preload = 'auto';
  await new Promise<void>((resolve, reject) => {
    if (video.readyState >= 2) return resolve();
    video.addEventListener('loadeddata', () => resolve(), { once: true });
    video.addEventListener('error', () => reject(new Error(`Video failed to load: ${src}`)), { once: true });
  });
  await video.play().catch(() => undefined);
  const texture = new THREE.VideoTexture(video);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  return {
    texture,
    dispose: () => {
      video.pause();
      video.removeAttribute('src');
      video.load();
      texture.dispose();
    },
  };
}

export async function buildTargets(
  request: MorphRequest,
  el: HTMLElement | null,
  vp: Viewport,
  size: number,
  palette: Palette,
): Promise<BuiltTargets> {
  const count = size * size;
  const pos = new Float32Array(count * 4);
  const col = new Float32Array(count * 4);
  const order = permutation(count);
  let used = 0;
  let pointSize = 1.8;
  let crystallize = false;
  let media: MediaSource | null = null;
  let live: LiveTargets | null = null;

  if (request.kind === 'points' && request.live) {
    // In point order rather than shuffled, so particle draw order follows the points (front parts last).
    // Following particles are marked w = 2; a free part's (w = 1) spring like any shape's.
    const pts = request.points;
    const n = pts.length / 6;
    const shape = n ? Math.floor(count * SHAPE_SHARE) : 0;
    const free = request.free && request.free.from < n ? request.free : null;
    const nHeld = free ? free.from : n;
    const held = !free ? shape : nHeld ? Math.round(shape * (1 - free.share)) : 0;
    const spread = request.jitter ?? 0.6;
    const jitter = new Float32Array(shape * 2);
    const map = new Int32Array(shape);
    for (let i = 0; i < shape; i++) {
      const follows = i < held;
      const point = follows ? Math.floor((i * nHeld) / held) : nHeld + ((i - held) % (n - nHeld));
      map[i] = point;
      const j = point * 6;
      const o = i * 4;
      const s = follows ? spread : free!.jitter;
      jitter[i * 2] = (Math.random() - 0.5) * s;
      jitter[i * 2 + 1] = (Math.random() - 0.5) * s;
      pos[o] = pts[j] + jitter[i * 2];
      pos[o + 1] = pts[j + 1] + jitter[i * 2 + 1];
      pos[o + 3] = follows ? 2 : 1;
      col[o] = pts[j + 2];
      col[o + 1] = pts[j + 3];
      col[o + 2] = pts[j + 4];
      col[o + 3] = pts[j + 5];
    }
    for (let i = shape; i < count; i++) ambient(pos, col, i, vp, palette);
    return {
      pos,
      col,
      pointSize: request.pointSize,
      freeSize: free ? free.pointSize : request.pointSize,
      swirl: free ? free.swirl : 0.1,
      crystallize: false,
      media: null,
      live: { points: pts, used: shape, jitter, map },
    };
  }

  if (request.kind === 'points') {
    const pts = request.points;
    const n = pts.length / 6;
    const shape = n ? Math.floor(count * SHAPE_SHARE) : 0;
    const jitter = request.jitter ?? 0.6;
    for (let k = 0; k < shape; k++) {
      const o = order[k] * 4;
      const j = (k % n) * 6;
      pos[o] = pts[j] + (Math.random() - 0.5) * jitter;
      pos[o + 1] = pts[j + 1] + (Math.random() - 0.5) * jitter;
      pos[o + 2] = 0;
      pos[o + 3] = 1;
      col[o] = pts[j + 2];
      col[o + 1] = pts[j + 3];
      col[o + 2] = pts[j + 4];
      col[o + 3] = pts[j + 5];
    }
    used = shape;
    pointSize = request.pointSize;
  } else if (el && request.kind === 'text') {
    used = textTargets(el, vp, count, pos, col, order, palette);
    pointSize = 1.9;
    crystallize = true;
  } else if (el && request.kind === 'image') {
    const grid = gridTargets(el, vp, count, pos, col, order, await imageSampler(request.src, el));
    used = grid.used;
    pointSize = Math.min(4, Math.max(1.4, grid.spacing * 1.35));
    crystallize = true;
  } else if (el && request.kind === 'video') {
    const video = await loadVideo(request.src);
    const grid = gridTargets(el, vp, count, pos, col, order, null);
    used = grid.used;
    pointSize = Math.min(4, Math.max(1.4, grid.spacing * 1.35));
    const r = grid.rect;
    media = { ...video, rect: [r.left - vp.width / 2, vp.height / 2 - r.bottom, r.width, r.height] };
  }

  for (let k = used; k < count; k++) ambient(pos, col, order[k], vp, palette);
  return { pos, col, pointSize, freeSize: pointSize, swirl: 1, crystallize, media, live };
}
