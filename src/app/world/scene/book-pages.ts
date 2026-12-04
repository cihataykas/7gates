import { CHAPTERS, REALMS, type Block, type Chapter } from './content';
import type { RealmId } from './realm-store';

// Lays the chapters out into page canvases at the book's own pixel size: parchment ("paper") and the writing on
// it ("ink") kept apart, so the ink can flow in over the paper. Text is drawn hard-edged (no antialiasing), like
// the rest of the miniature's pixels.

export type PageLink = { x0: number; y0: number; x1: number; y1: number; href: string };
export type Page = {
  paper: HTMLCanvasElement;
  ink: HTMLCanvasElement;
  links: PageLink[]; // in page uv (0..1, y down)
  island?: RealmId;
  // 'written' shows the ink; 'flow' lets it flow in when first seen; 'dry' shows only its ghost.
  state: 'written' | 'flow' | 'dry';
};

const COLORS = {
  paper: '#efdcb4',
  paperDark: '#d6bb85',
  ink: '#1b1230',
  gold: '#a8701e',
  lapis: '#2d4f9e',
  rust: '#8e3b22',
  faint: '#8c7350',
};

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function rand(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

// Aged parchment: grain, a few foxing stains, darker toward the edges, a shadow along the spine.
export function paperCanvas(w: number, h: number, seed: number, spine: 'left' | 'right') {
  const c = canvas(w, h);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = COLORS.paper;
  ctx.fillRect(0, 0, w, h);
  const r = rand(seed * 977 + 13);
  for (let i = 0; i < 9; i++) {
    const x = r() * w;
    const y = r() * h;
    const rad = 8 + r() * 40;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, 'rgba(170,120,60,0.16)');
    g.addColorStop(1, 'rgba(170,120,60,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const grain = (r() - 0.5) * 14;
      const ex = Math.min(x, w - 1 - x) / w;
      const ey = Math.min(y, h - 1 - y) / h;
      const edge = Math.max(0, 0.06 - Math.min(ex, ey)) * 260;
      const sx = spine === 'left' ? x / w : 1 - x / w;
      const fold = Math.max(0, 0.08 - sx) * 380;
      const dark = grain - edge - fold;
      d[i] = Math.max(0, d[i] + dark);
      d[i + 1] = Math.max(0, d[i + 1] + dark * 1.05);
      d[i + 2] = Math.max(0, d[i + 2] + dark * 1.2);
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

// Ebru: Turkish marbled paper for the endpapers, combed swirls of lapis, rose and gold on cream.
export function ebruCanvas(w: number, h: number, seed: number) {
  const c = canvas(w, h);
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const d = img.data;
  const r = rand(seed);
  const k = [r() * 6, r() * 6, r() * 6];
  const inks: [number, number, number][] = [
    [32, 52, 128],
    [196, 86, 92],
    [214, 166, 64],
    [236, 222, 190],
    [24, 96, 120],
  ];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const v = y / h;
      // Combed: a wavy shift along x, then rings around drops.
      const comb = Math.sin(v * 38 + k[0]) * 0.03 + Math.sin(v * 9 + k[1]) * 0.05;
      const a = u + comb + Math.sin((u + v) * 7 + k[2]) * 0.08;
      const b = v + Math.sin(u * 11 + k[0]) * 0.04;
      const band = Math.sin(a * 28 + Math.sin(b * 6) * 3) * 0.5 + 0.5;
      const ring = Math.sin(Math.hypot(((a * 3) % 1) - 0.5, ((b * 4) % 1) - 0.5) * 26) * 0.5 + 0.5;
      const t = band * 0.6 + ring * 0.4;
      const idx = Math.min(inks.length - 1, Math.floor(t * inks.length));
      const [cr, cg, cb] = inks[idx];
      const i = (y * w + x) * 4;
      d[i] = cr;
      d[i + 1] = cg;
      d[i + 2] = cb;
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

// The inside of a board: the leather turned in over its edges, and the ebru pasted down inside that.
export function endpaperCanvas(w: number, h: number, seed: number) {
  const c = canvas(w, h);
  const ctx = c.getContext('2d')!;
  ctx.drawImage(leatherEdgeCanvas(), 0, 0, w, h);
  const m = Math.round(w * 0.055);
  ctx.drawImage(ebruCanvas(w - m * 2, h - m * 2, seed), m, m);
  ctx.fillStyle = 'rgba(14,6,26,0.55)';
  ctx.fillRect(m, m, w - m * 2, 1);
  ctx.fillRect(m, m, 1, h - m * 2);
  return c;
}

// Old leather for the boards: deep plum (the color the book shows from afar, in the sage's hands), grained and scuffed, rubbed lighter where hands held it, blind-tooled
// frames pressed into it, and the gold of its şemse medallion and corner pieces worn half away. Drawn small, so
// its texels read as chunky pixels when the book lies open.
export function leatherCanvas(w: number, h: number, back = false) {
  const c = canvas(w, h);
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  const r = rand(back ? 71 : 37);
  const img = ctx.createImageData(w, h);
  const d = img.data;
  // Grain: two scales of noise, plus wear toward the edges and the middle of the fore-edge (where it is held).
  const blot = Array.from({ length: 60 }, () => [r() * w, r() * h, 3 + r() * 14, (r() - 0.5) * 30] as const);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = (r() - 0.5) * 16;
      for (const [bx, by, br, bv] of blot) {
        const q = Math.hypot(x - bx, y - by) / br;
        if (q < 1) v += bv * (1 - q);
      }
      const ex = Math.min(x, w - 1 - x) / w;
      const ey = Math.min(y, h - 1 - y) / h;
      const rub = Math.max(0, 0.05 - Math.min(ex, ey)) * 500 + Math.max(0, 0.18 - Math.hypot((x - w) / w, (y - h / 2) / h)) * 90;
      const i = (y * w + x) * 4;
      d[i] = Math.min(255, Math.max(0, 66 + v * 0.8 + rub * 0.75));
      d[i + 1] = Math.min(255, Math.max(0, 36 + v * 0.6 + rub * 0.5));
      d[i + 2] = Math.min(255, Math.max(0, 104 + v + rub * 0.95));
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tooled = 'rgba(20,10,38,0.75)';
  const lit = 'rgba(150,112,196,0.45)';
  const frame = (m: number) => {
    ctx.fillStyle = tooled;
    ctx.fillRect(m, m, w - m * 2, 1);
    ctx.fillRect(m, h - m - 1, w - m * 2, 1);
    ctx.fillRect(m, m, 1, h - m * 2);
    ctx.fillRect(w - m - 1, m, 1, h - m * 2);
    ctx.fillStyle = lit;
    ctx.fillRect(m + 1, m + 1, w - m * 2 - 2, 1);
    ctx.fillRect(m + 1, m + 1, 1, h - m * 2 - 2);
  };
  const m = Math.round(w * 0.07);
  frame(m);
  frame(m + 4);
  frame(m + Math.round(w * 0.1));

  // Worn gold: each gold pixel survives only where the wear noise lets it.
  const gold = (x: number, y: number, pw = 1, ph = 1) => {
    for (let yy = y; yy < y + ph; yy++)
      for (let xx = x; xx < x + pw; xx++) {
        const n = Math.sin(xx * 12.9898 + yy * 78.233) * 43758.5453;
        const f = n - Math.floor(n);
        if (f < 0.22) continue;
        ctx.fillStyle = f > 0.85 ? '#f2cf6e' : f > 0.5 ? '#c8952e' : '#8d6420';
        ctx.fillRect(xx, yy, 1, 1);
      }
  };
  const almond = (cx: number, cy: number, sx: number, sy: number, hollow: number) => {
    for (let y = -sy; y <= sy; y++) {
      const half = Math.round(sx * Math.sqrt(1 - Math.pow(Math.abs(y) / sy, 1.35)));
      const inner = Math.round(half * hollow);
      for (let x = -half; x <= half; x++) if (Math.abs(x) >= inner || Math.abs(y) > sy * hollow) gold(cx + x, cy + y);
    }
  };
  const cx = Math.round(w / 2);
  const cy = Math.round(h / 2);
  const mw = Math.round(w * (back ? 0.16 : 0.22));
  const mh = Math.round(h * (back ? 0.2 : 0.27));
  almond(cx, cy, mw, mh, 0.72);
  // Pendants.
  gold(cx - 1, cy - mh - 7, 3, 5);
  gold(cx - 1, cy + mh + 3, 3, 5);
  gold(cx - 3, cy - mh - 9, 7, 2);
  gold(cx - 3, cy + mh + 8, 7, 2);
  if (!back) {
    // An eye inside the medallion, and a star above it.
    for (let y = -4; y <= 4; y++) {
      const half = Math.round(12 * Math.sqrt(1 - (y / 4.5) ** 2));
      gold(cx - half, cy + y, 1, 1);
      gold(cx + half, cy + y, 1, 1);
    }
    gold(cx - 2, cy - 2, 5, 5);
    gold(cx - 3, cy - Math.round(mh * 0.55) - 3, 7, 7);
  }
  // Corner pieces (köşebent): gold triangles with a curved inner edge.
  const corner = (x0: number, y0: number, sx: number, sy: number) => {
    const s = Math.round(w * 0.17);
    for (let i = 0; i < s; i++)
      for (let j = 0; j < s - i; j++) if (i + j < s - 2 || (i + j) % 2 === 0) gold(x0 + sx * i, y0 + sy * j);
  };
  const k = m + 6;
  corner(k, k, 1, 1);
  corner(w - k - 1, k, -1, 1);
  corner(k, h - k - 1, 1, -1);
  corner(w - k - 1, h - k - 1, -1, -1);
  return c;
}

// The leather on a board's edges and the spine: plain, dark plum, with raised bands across the spine.
export function leatherEdgeCanvas(bands = false) {
  const c = canvas(32, 64);
  const ctx = c.getContext('2d')!;
  const r = rand(bands ? 5 : 9);
  for (let y = 0; y < 64; y++)
    for (let x = 0; x < 32; x++) {
      const v = (r() - 0.5) * 14;
      ctx.fillStyle = `rgb(${54 + v * 0.8},${30 + v * 0.6},${88 + v})`;
      ctx.fillRect(x, y, 1, 1);
    }
  if (bands)
    for (const y of [9, 22, 35, 48]) {
      ctx.fillStyle = '#1c0f30';
      ctx.fillRect(0, y, 32, 1);
      ctx.fillRect(0, y + 3, 32, 1);
      ctx.fillStyle = '#6e4a9a';
      ctx.fillRect(0, y + 1, 32, 2);
    }
  return c;
}

// Page edges of the block, yellowed and grimy toward the outside; `across` runs the leaf lines the other way.
export function edgeCanvas(across = false) {
  const c = canvas(64, 64);
  const ctx = c.getContext('2d')!;
  const r = rand(across ? 3 : 4);
  for (let i = 0; i < 64; i++) {
    const v = (r() - 0.5) * 30;
    ctx.fillStyle = `rgb(${214 + v},${190 + v},${140 + v * 0.8})`;
    if (across) ctx.fillRect(0, i, 64, 1);
    else ctx.fillRect(i, 0, 1, 64);
  }
  const g = across ? ctx.createLinearGradient(0, 0, 64, 0) : ctx.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0, 'rgba(90,60,30,0.35)');
  g.addColorStop(0.2, 'rgba(90,60,30,0)');
  g.addColorStop(0.8, 'rgba(90,60,30,0)');
  g.addColorStop(1, 'rgba(90,60,30,0.35)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return c;
}

// A leaf from the old part of the book that riffles past: parchment with faded lines of a hand no one reads now.
export function fillerCanvas(w: number, h: number, seed: number, spine: 'left' | 'right') {
  const c = paperCanvas(w, h, seed + 400, spine);
  const ctx = c.getContext('2d')!;
  const r = rand(seed * 31 + 7);
  const mx = Math.round(w * 0.12);
  const lh = Math.max(9, Math.round(h / 34));
  for (let y = Math.round(h * 0.1); y < h * 0.88; y += lh) {
    let x = mx + (r() < 0.15 ? Math.round(w * 0.06) : 0);
    const end = w - mx - r() * w * (r() < 0.2 ? 0.5 : 0.05);
    while (x < end) {
      const word = 4 + Math.floor(r() * 18);
      ctx.fillStyle = `rgba(96,62,40,${0.22 + r() * 0.18})`;
      for (let i = 0; i < word && x + i < end; i += 1) ctx.fillRect(x + i, y + Math.round(Math.sin((x + i) * 1.7) * 1.2), 1, 2);
      x += word + 3 + Math.floor(r() * 3);
    }
  }
  return c;
}

// --- Layout --------------------------------------------------------------------------------------------------------

type Style = { size: number; weight: number; color: string; line: number; align: CanvasTextAlign };

function styles(scale: number): Record<string, Style> {
  const s = (n: number) => Math.max(10, Math.round(n * scale));
  return {
    title: { size: s(25), weight: 600, color: COLORS.ink, line: s(31), align: 'center' },
    subtitle: { size: s(13), weight: 500, color: COLORS.gold, line: s(19), align: 'center' },
    heading: { size: s(16), weight: 600, color: COLORS.ink, line: s(20), align: 'left' },
    tag: { size: s(11), weight: 500, color: '#8a5814', line: s(15), align: 'left' },
    text: { size: s(12), weight: 500, color: COLORS.ink, line: s(16), align: 'left' },
    link: { size: s(12), weight: 600, color: COLORS.lapis, line: s(17), align: 'left' },
    note: { size: s(11), weight: 600, color: COLORS.rust, line: s(15), align: 'center' },
    folio: { size: s(10), weight: 500, color: COLORS.faint, line: s(13), align: 'center' },
  };
}

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number) {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > width && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

// Snap antialiased text to hard pixels: whatever is mostly covered becomes solid ink.
function harden(c: HTMLCanvasElement) {
  const ctx = c.getContext('2d')!;
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  for (let i = 3; i < d.length; i += 4) d[i] = d[i] > 105 ? 255 : 0;
  ctx.putImageData(img, 0, 0);
}

function ornament(ctx: CanvasRenderingContext2D, cx: number, y: number, w: number) {
  ctx.fillStyle = COLORS.gold;
  ctx.fillRect(Math.round(cx - w / 2), y, Math.round(w / 2 - 6), 1);
  ctx.fillRect(Math.round(cx + 6), y, Math.round(w / 2 - 6), 1);
  ctx.fillRect(cx - 1, y - 3, 3, 7);
  ctx.fillRect(cx - 3, y - 1, 7, 3);
  ctx.fillRect(Math.round(cx - w / 2) - 2, y - 1, 3, 3);
  ctx.fillRect(Math.round(cx + w / 2), y - 1, 3, 3);
}

type Draft = { ink: HTMLCanvasElement; ctx: CanvasRenderingContext2D; y: number; links: PageLink[]; chapter: Chapter };

export function layoutBook(
  pw: number,
  ph: number,
  font: string,
  visited: RealmId[],
  inked: RealmId[],
): Page[] {
  const scale = ph / 384;
  const st = styles(scale);
  const mx = Math.round(pw * 0.1);
  const top = Math.round(ph * 0.08);
  const bottom = ph - Math.round(ph * 0.1);
  const width = pw - mx * 2;
  const drafts: Draft[] = [];

  const newPage = (chapter: Chapter): Draft => {
    const ink = canvas(pw, ph);
    const ctx = ink.getContext('2d')!;
    ctx.textBaseline = 'top';
    const d = { ink, ctx, y: top, links: [], chapter };
    drafts.push(d);
    return d;
  };
  const setFont = (ctx: CanvasRenderingContext2D, s: Style) => {
    ctx.font = `${s.weight} ${s.size}px ${font}`;
    ctx.fillStyle = s.color;
    ctx.textAlign = s.align;
  };

  for (const chapter of CHAPTERS) {
    let d = newPage(chapter);
    const fits = (h: number) => d.y + h <= bottom;
    const ensure = (h: number) => {
      if (!fits(h)) d = newPage(chapter);
    };
    const lines = (text: string, s: Style, indent = 0) => {
      setFont(d.ctx, s);
      for (const line of wrap(d.ctx, text, width - indent)) {
        ensure(s.line);
        setFont(d.ctx, s);
        const x = s.align === 'center' ? pw / 2 : mx + indent;
        d.ctx.fillText(line, x, d.y);
        d.y += s.line;
      }
    };
    for (const b of chapter.blocks as Block[]) {
      if (b.kind === 'space') d.y += Math.round(b.size * scale);
      else if (b.kind === 'rule') {
        ensure(10);
        d.ctx.fillStyle = COLORS.gold;
        for (let x = mx; x < pw - mx; x += 4) d.ctx.fillRect(x, d.y + 3, 2, 1);
        d.y += Math.round(12 * scale);
      } else if (b.kind === 'ornament') {
        ensure(14);
        ornament(d.ctx, Math.round(pw / 2), d.y + 6, Math.round(width * 0.6));
        d.y += Math.round(16 * scale);
      } else if (b.kind === 'title') lines(b.text, st.title);
      else if (b.kind === 'subtitle') lines(b.text, st.subtitle);
      else if (b.kind === 'heading') {
        // Keep a heading with at least two lines after it.
        ensure(st.heading.line + st.text.line * 2 + (b.tag ? st.tag.line : 0));
        lines(b.text, st.heading);
        if (b.tag) lines(b.tag, st.tag);
        d.y += 2;
      } else if (b.kind === 'text') lines(b.text, st.text);
      else if (b.kind === 'link') {
        ensure(st.link.line);
        setFont(d.ctx, st.link);
        const label = `→ ${b.label}`;
        const tw = Math.min(width, d.ctx.measureText(label).width);
        d.ctx.fillText(label, mx, d.y);
        d.ctx.fillRect(mx, d.y + st.link.size + 1, tw, 1);
        d.links.push({ x0: mx / pw, y0: (d.y - 2) / ph, x1: (mx + tw) / pw, y1: (d.y + st.link.line) / ph, href: b.href });
        d.y += st.link.line;
      }
    }
  }

  return drafts.map((d, i) => {
    // Folio at the foot of every page but the first.
    if (i > 0) {
      setFont(d.ctx, st.folio);
      d.ctx.fillText(String(i + 1), pw / 2, ph - Math.round(ph * 0.065));
    }
    harden(d.ink);
    // Right pages (even index) have the spine on the left.
    const paper = paperCanvas(pw, ph, i + 1, i % 2 === 0 ? 'left' : 'right');
    const island = d.chapter.island;
    let state: Page['state'] = 'written';
    if (island && !visited.includes(island)) {
      state = 'dry';
      // The first page of an unwritten chapter carries a note in place of the missing ink.
      if (drafts.findIndex((x) => x.chapter === d.chapter) === i) {
        const note = canvas(pw, ph);
        const nctx = note.getContext('2d')!;
        nctx.textBaseline = 'top';
        setFont(nctx, st.note);
        const text = `The ink of this chapter has not flowed yet. Visit ${REALMS[island].name} and it will write itself.`;
        let y = Math.round(ph * 0.42);
        for (const line of wrap(nctx, text, width)) {
          nctx.fillText(line, pw / 2, y);
          y += st.note.line;
        }
        harden(note);
        paper.getContext('2d')!.drawImage(note, 0, 0);
      }
    } else if (island && !inked.includes(island)) state = 'flow';
    return { paper, ink: d.ink, links: d.links, island, state };
  });
}
