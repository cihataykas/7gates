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
function draw(el: Element, ctx: CanvasRenderingContext2D, origin: DOMRect, alpha: number) {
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
  if (el instanceof HTMLInputElement) {
    // Its words, or its placeholder (faint) while empty, where the field puts them.
    const hint = getComputedStyle(el, '::placeholder');
    const text = el.value || el.placeholder;
    ctx.globalAlpha = el.value ? a : a * parseFloat(hint.opacity || '0.4');
    ctx.font = font(style);
    spacing(style);
    ctx.fillStyle = el.value ? style.color : hint.color || style.color;
    ctx.textBaseline = 'middle';
    if (style.textAlign === 'center') {
      ctx.textAlign = 'center';
      ctx.fillText(text, x + r.width / 2, y + r.height / 2);
      ctx.textAlign = 'start';
    } else ctx.fillText(text, x + parseFloat(style.paddingLeft || '0'), y + r.height / 2);
    return;
  }
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === Node.ELEMENT_NODE) draw(node as Element, ctx, origin, a);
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

export function disintegrate(el: HTMLElement, pixel: number, host: HTMLElement = document.body): Promise<void> {
  const box = el.getBoundingClientRect();
  const pad = 16; // the pixel frames reach outside the element's own box
  const area = new DOMRect(box.left - pad, box.top - pad, box.width + pad * 2, box.height + pad * 2);
  const w = Math.ceil(area.width);
  const h = Math.ceil(area.height);
  const source = document.createElement('canvas');
  source.width = w;
  source.height = h;
  const sctx = source.getContext('2d', { willReadFrequently: true });
  if (!sctx || !w || !h) return Promise.resolve();
  draw(el, sctx, area, 1);
  const data = sctx.getImageData(0, 0, w, h).data;

  // One grain per art pixel that has something in it.
  const grains: Grain[] = [];
  const p = Math.max(1, Math.round(pixel));
  for (let gy = 0; gy < h; gy += p) {
    for (let gx = 0; gx < w; gx += p) {
      const i = (Math.min(h - 1, gy + (p >> 1)) * w + Math.min(w - 1, gx + (p >> 1))) * 4;
      if (data[i + 3] < 24) continue;
      const along = gx / w;
      grains.push({
        x: area.left + gx,
        y: area.top + gy,
        r: data[i],
        g: data[i + 1],
        b: data[i + 2],
        a: data[i + 3] / 255,
        // Lets go as the front passes, unevenly, and a little earlier near the top (the wind takes it from there).
        at: along * SWEEP + Math.random() * RAGGED - (1 - gy / h) * 0.08,
        vx: 18 + Math.random() * 55,
        vy: -(14 + Math.random() * 46),
        life: LIFE[0] + Math.random() * (LIFE[1] - LIFE[0]),
        wob: Math.random() * Math.PI * 2,
      });
    }
  }

  // The dust is drawn one canvas pixel per art pixel and scaled up, written straight into its pixels: thousands of
  // grains a frame for next to nothing, each snapped to the art-pixel grid as the world's pixels are.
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
