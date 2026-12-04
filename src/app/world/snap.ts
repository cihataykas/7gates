// An element turning to dust, pixel by pixel: it is drawn once into a canvas (its boxes, their stepped edges and its
// text, as the page shows them), cut into art pixels, and each pixel lets go on its own, a ragged front sweeping
// across from the left; the freed pixels darken to ash and drift away up and to the right on the wind, fading.
// The element itself is hidden by the caller the moment this returns; the dust plays on a canvas over the page.

type Grain = { x: number; y: number; r: number; g: number; b: number; a: number; at: number; vx: number; vy: number; life: number; wob: number };

const SWEEP = 0.75; // s for the front to cross the element
const RAGGED = 0.35; // s of randomness in when a pixel lets go
const LIFE = [0.7, 1.3]; // s a freed pixel lives
const ASH: [number, number, number] = [74, 58, 70];

function parseColor(c: string): [number, number, number, number] | null {
  const m = c.match(/rgba?\(([^)]+)\)/);
  if (!m) return null;
  const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
  return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
}

// Spread-only box shadows (`color 0 0 0 Npx`, the pixel frames), outermost drawn first.
function rings(shadow: string): { color: string; spread: number; dy: number }[] {
  if (!shadow || shadow === 'none') return [];
  return shadow
    .split(/,(?![^(]*\))/)
    .map((s) => {
      const color = s.match(/rgba?\([^)]+\)|#[0-9a-f]+/i)?.[0] ?? 'transparent';
      const nums = s.replace(color, '').trim().split(/\s+/).map((n) => parseFloat(n));
      return { color, dy: nums[1] || 0, spread: nums[3] || 0 };
    })
    .reverse();
}

// Draws an element and everything in it, as laid out on the page, into ctx (origin: `origin`, CSS px).
// `caret`: a focused field shows its caret after its words.
function draw(el: Element, ctx: CanvasRenderingContext2D, origin: DOMRect, alpha: number, caret = false) {
  const style = getComputedStyle(el);
  if (style.visibility === 'hidden' || style.display === 'none') return;
  const a = alpha * parseFloat(style.opacity || '1');
  const r = el.getBoundingClientRect();
  const x = r.left - origin.left;
  const y = r.top - origin.top;
  ctx.globalAlpha = a;
  for (const ring of rings(style.boxShadow)) {
    ctx.fillStyle = ring.color;
    ctx.beginPath();
    ctx.rect(x - ring.spread, y - ring.spread + ring.dy, r.width + ring.spread * 2, r.height + ring.spread * 2);
    ctx.rect(x, y, r.width, r.height);
    ctx.fill('evenodd');
  }
  const bg = parseColor(style.backgroundColor);
  if (bg && bg[3] > 0) {
    ctx.fillStyle = style.backgroundColor;
    ctx.fillRect(x, y, r.width, r.height);
  }
  const font = (s: CSSStyleDeclaration) => `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
  const spacing = (s: CSSStyleDeclaration) => {
    (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = s.letterSpacing === 'normal' ? '0px' : s.letterSpacing;
  };
  if (el instanceof HTMLCanvasElement) {
    // Already pixel art (the rotate screen): drawn as it is, its pixels kept hard.
    const smooth = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(el, x, y, r.width, r.height);
    ctx.imageSmoothingEnabled = smooth;
    return;
  }
  if (el instanceof HTMLInputElement) {
    // Its words, or its placeholder (faint) while empty, where the field puts them.
    const hint = getComputedStyle(el, '::placeholder');
    const text = el.value || el.placeholder;
    ctx.globalAlpha = el.value ? a : a * parseFloat(hint.opacity || '0.4');
    ctx.font = font(style);
    spacing(style);
    ctx.fillStyle = el.value ? style.color : hint.color || style.color;
    ctx.textBaseline = 'middle';
    let end: number;
    if (style.textAlign === 'center') {
      ctx.textAlign = 'center';
      ctx.fillText(text, x + r.width / 2, y + r.height / 2);
      ctx.textAlign = 'start';
      end = x + r.width / 2 + (el.value ? ctx.measureText(el.value).width / 2 : 0);
    } else {
      ctx.fillText(text, x + parseFloat(style.paddingLeft || '0'), y + r.height / 2);
      end = x + parseFloat(style.paddingLeft || '0') + (el.value ? ctx.measureText(el.value).width : 0);
    }
    if (caret && document.activeElement === el) {
      const size = parseFloat(style.fontSize || '16');
      ctx.globalAlpha = a;
      ctx.fillStyle = style.color;
      ctx.fillRect(Math.round(end + 2), Math.round(y + r.height / 2 - size * 0.6), Math.max(2, Math.round(size / 8)), Math.round(size * 1.2));
    }
    return;
  }
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === Node.ELEMENT_NODE) draw(node as Element, ctx, origin, a, caret);
    else if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) {
      const range = document.createRange();
      range.selectNodeContents(node);
      const box = range.getBoundingClientRect();
      ctx.globalAlpha = a;
      ctx.font = font(style);
      spacing(style);
      ctx.fillStyle = style.color;
      ctx.textBaseline = 'middle';
      ctx.fillText(node.textContent.trim(), box.left - origin.left, box.top - origin.top + box.height / 2);
    }
  }
}

// The element drawn at one canvas pixel per art pixel (each the average of its block of page pixels), placed on the
// page's art-pixel grid: `left`, `top` (CSS px, multiples of p) are where its first pixel goes.
function artOf(el: HTMLElement, p: number, caret = false) {
  const box = el.getBoundingClientRect();
  const pad = 16; // the pixel frames reach outside the element's own box
  const left = Math.floor((box.left - pad) / p) * p;
  const top = Math.floor((box.top - pad) / p) * p;
  const cols = Math.ceil((box.right + pad - left) / p);
  const rows = Math.ceil((box.bottom + pad - top) / p);
  const source = document.createElement('canvas');
  source.width = cols * p;
  source.height = rows * p;
  const sctx = source.getContext('2d');
  const art = document.createElement('canvas');
  art.width = cols;
  art.height = rows;
  const actx = art.getContext('2d', { willReadFrequently: true });
  if (!sctx || !actx || !cols || !rows) return null;
  draw(el, sctx, new DOMRect(left, top, cols * p, rows * p), 1, caret);
  actx.imageSmoothingEnabled = true;
  actx.imageSmoothingQuality = 'high';
  actx.drawImage(source, 0, 0, cols, rows);
  return { art, actx, left, top, cols, rows };
}

// The element as art pixels: one grain per art pixel that has something in it, at rest.
function grainsOf(el: HTMLElement, p: number): Grain[] {
  const a = artOf(el, p);
  if (!a) return [];
  const data = a.actx.getImageData(0, 0, a.cols, a.rows).data;
  const grains: Grain[] = [];
  for (let gy = 0; gy < a.rows; gy++) {
    for (let gx = 0; gx < a.cols; gx++) {
      const i = (gy * a.cols + gx) * 4;
      if (data[i + 3] < 24) continue;
      const along = gx / a.cols;
      // Stored unpremultiplied by the canvas: the color as it is, its coverage as alpha.
      grains.push({
        x: a.left + gx * p,
        y: a.top + gy * p,
        r: data[i],
        g: data[i + 1],
        b: data[i + 2],
        a: data[i + 3] / 255,
        // Lets go as the front passes, unevenly, and a little earlier near the top (the wind takes it from there).
        at: along * SWEEP + Math.random() * RAGGED - (1 - gy / a.rows) * 0.08,
        vx: 18 + Math.random() * 55,
        vy: -(14 + Math.random() * 46),
        life: LIFE[0] + Math.random() * (LIFE[1] - LIFE[0]),
        wob: Math.random() * Math.PI * 2,
      });
    }
  }
  return grains;
}

// A canvas over the page, one canvas pixel per art pixel, scaled up.
function pixelCanvas(p: number, host: HTMLElement) {
  const canvas = document.createElement('canvas');
  const cw = Math.ceil(window.innerWidth / p);
  const ch = Math.ceil(window.innerHeight / p);
  canvas.width = cw;
  canvas.height = ch;
  Object.assign(canvas.style, {
    position: 'fixed',
    left: '0',
    top: '0',
    width: `${cw * p}px`,
    height: `${ch * p}px`,
    pointerEvents: 'none',
    zIndex: '7',
    imageRendering: 'pixelated',
  });
  canvas.setAttribute('aria-hidden', 'true');
  host.appendChild(canvas);
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(cw, ch);
  const pixels = new Uint32Array(image.data.buffer);
  const little = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
  const pack = (r: number, g: number, b: number, a: number) =>
    little ? ((a << 24) | (b << 16) | (g << 8) | r) >>> 0 : ((r << 24) | (g << 16) | (b << 8) | a) >>> 0;

  return { canvas, ctx, image, pixels, pack, cw, ch };
}

// Shows an element as art pixels, the very pixels its dust will start from, so it never changes look as it goes:
// the element itself stays on the page to type into and click (the caller makes it invisible), and this redraws it
// every frame (its words, its caret blinking, its coming in) until stopped.
export function pixelView(el: HTMLElement, pixel: number, host: HTMLElement = document.body) {
  const p = Math.max(1, Math.round(pixel));
  let c = pixelCanvas(p, host);
  let raf = 0;
  const start = performance.now();
  const frame = () => {
    if (c.cw !== Math.ceil(window.innerWidth / p) || c.ch !== Math.ceil(window.innerHeight / p)) {
      c.canvas.remove();
      c = pixelCanvas(p, host);
    }
    const blink = Math.floor((performance.now() - start) / 530) % 2 === 0;
    const a = artOf(el, p, blink);
    c.ctx.clearRect(0, 0, c.cw, c.ch);
    if (a) c.ctx.drawImage(a.art, a.left / p, a.top / p);
    raf = requestAnimationFrame(frame);
  };
  frame();
  return () => {
    cancelAnimationFrame(raf);
    c.canvas.remove();
  };
}

export function disintegrate(el: HTMLElement, pixel: number, host: HTMLElement = document.body): Promise<void> {
  const p = Math.max(1, Math.round(pixel));
  const grains = grainsOf(el, p);

  // The dust is drawn one canvas pixel per art pixel and scaled up, written straight into its pixels: thousands of
  // grains a frame for next to nothing, each snapped to the art-pixel grid as the world's pixels are.
  const { canvas, ctx, image, pixels, pack, cw, ch } = pixelCanvas(p, host);

  const end = Math.max(...grains.map((g) => g.at + g.life), 0) + 0.05;
  const start = performance.now();
  return new Promise((resolve) => {
    const frame = () => {
      const t = (performance.now() - start) / 1000;
      pixels.fill(0);
      for (const g of grains) {
        const s = t - g.at;
        let x = g.x;
        let y = g.y;
        let alpha = g.a;
        let r = g.r;
        let gg = g.g;
        let b = g.b;
        if (s > 0) {
          const k = Math.min(1, s / g.life);
          if (k >= 1) continue;
          // Carried off on the wind, gathering speed, with a little flutter; darkening to ash as it goes.
          x += g.vx * s + 26 * s * s + Math.sin(g.wob + s * 7) * 2;
          y += g.vy * s - 10 * s * s;
          alpha *= 1 - k * k;
          const ash = Math.min(1, k * 1.6);
          r += (ASH[0] - r) * ash;
          gg += (ASH[1] - gg) * ash;
          b += (ASH[2] - b) * ash;
        }
        const px = Math.round(x / p);
        const py = Math.round(y / p);
        if (px < 0 || py < 0 || px >= cw || py >= ch) continue;
        pixels[py * cw + px] = pack(r | 0, gg | 0, b | 0, (alpha * 255) | 0);
      }
      ctx.putImageData(image, 0, 0);
      if (t < end) requestAnimationFrame(frame);
      else {
        canvas.remove();
        resolve();
      }
    };
    // The first frame at once: the element is hidden right after this, and the dust must already be standing there.
    frame();
  });
}
