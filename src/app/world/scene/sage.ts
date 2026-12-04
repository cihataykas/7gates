// The sage, drawn as pixel art on a small canvas, then lifted into particles. Seated cross-legged, hooded, hands
// open and palms up under the book he keeps afloat. Each pixel becomes three points: the figure and two ghosts of
// it, so the particles can hold him in superposition until someone looks.

export const SAGE = { w: 72, h: 64 };

const C = {
  void: '#050308',
  cloakDark: '#1b1440',
  cloak: '#2c2368',
  cloakLight: '#43389a',
  gold: '#d9a640',
  goldLight: '#ffd77a',
  cream: '#efe0bf',
  creamShade: '#c4ad84',
  red: '#c23a2b',
  redDark: '#7a1f1a',
  eye: '#ffe48a',
};

function drawSage(ctx: CanvasRenderingContext2D) {
  const px = (x: number, y: number, w: number, h: number, c: string) => {
    ctx.fillStyle = c;
    ctx.fillRect(x, y, w, h);
  };
  ctx.imageSmoothingEnabled = false;

  // Crossed legs: a wide fold of cloak, lit along the top, a gold hem.
  ctx.fillStyle = C.cloakDark;
  ctx.beginPath();
  ctx.ellipse(36, 55, 31, 8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = C.cloak;
  ctx.beginPath();
  ctx.ellipse(36, 53, 28, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = C.cloakLight;
  ctx.beginPath();
  ctx.ellipse(30, 51, 14, 2.5, -0.1, 0, Math.PI * 2);
  ctx.ellipse(43, 51, 12, 2.5, 0.12, 0, Math.PI * 2);
  ctx.fill();
  for (let x = 8; x < 65; x++) {
    const y = Math.round(55 + Math.sqrt(Math.max(0, 1 - ((x - 36) / 31) ** 2)) * 7.5);
    px(x, y, 1, 1, x % 3 ? C.gold : C.goldLight);
  }

  // Body: the cloak falls from the shoulders to the lap.
  ctx.fillStyle = C.cloak;
  ctx.beginPath();
  ctx.moveTo(23, 25);
  ctx.lineTo(49, 25);
  ctx.lineTo(57, 50);
  ctx.lineTo(15, 50);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = C.cloakDark;
  ctx.beginPath();
  ctx.moveTo(23, 25);
  ctx.lineTo(29, 25);
  ctx.lineTo(24, 50);
  ctx.lineTo(15, 50);
  ctx.closePath();
  ctx.fill();
  // The robe under it and a gold seam down the front.
  ctx.fillStyle = C.creamShade;
  ctx.beginPath();
  ctx.moveTo(33, 27);
  ctx.lineTo(39, 27);
  ctx.lineTo(41, 46);
  ctx.lineTo(31, 46);
  ctx.closePath();
  ctx.fill();
  px(35, 27, 1, 19, C.gold);
  px(37, 27, 1, 19, C.gold);

  // Embroidery: scattered gold rumi dots over the cloak.
  for (let y = 27; y < 50; y += 3) {
    for (let x = 17; x < 56; x += 4) {
      const inCloak = x > 23 - (y - 25) * 0.33 && x < 49 + (y - 25) * 0.33 && (x < 31 || x > 41);
      if (inCloak && (x * 7 + y * 13) % 5 < 2) px(x + (y % 2), y, 1, 1, (x + y) % 3 ? C.gold : C.goldLight);
    }
  }

  // Scarf: across the chest and down the right side.
  ctx.strokeStyle = C.red;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(24, 27);
  ctx.lineTo(48, 33);
  ctx.lineTo(53, 49);
  ctx.stroke();
  ctx.strokeStyle = C.redDark;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(24, 29);
  ctx.lineTo(47, 35);
  ctx.lineTo(51, 50);
  ctx.stroke();

  // Sleeves come forward to the hands, which rest open, palms up, fingers lifted toward the book.
  ctx.fillStyle = C.cloakLight;
  ctx.beginPath();
  ctx.moveTo(21, 29);
  ctx.lineTo(27, 31);
  ctx.lineTo(30, 41);
  ctx.lineTo(19, 43);
  ctx.closePath();
  ctx.moveTo(51, 29);
  ctx.lineTo(45, 31);
  ctx.lineTo(42, 41);
  ctx.lineTo(53, 43);
  ctx.closePath();
  ctx.fill();
  px(19, 42, 11, 1, C.gold);
  px(42, 42, 11, 1, C.gold);
  px(23, 39, 7, 2, C.cream);
  px(42, 39, 7, 2, C.cream);
  px(23, 37, 1, 2, C.cream);
  px(25, 36, 1, 3, C.cream);
  px(27, 37, 1, 2, C.cream);
  px(44, 37, 1, 2, C.cream);
  px(46, 36, 1, 3, C.cream);
  px(48, 37, 1, 2, C.cream);

  // Hood: a tall peak over the head, gold-edged, dark inside with two embers for eyes.
  ctx.fillStyle = C.cloak;
  ctx.beginPath();
  ctx.moveTo(36, 1);
  ctx.quadraticCurveTo(50, 6, 51, 27);
  ctx.lineTo(21, 27);
  ctx.quadraticCurveTo(22, 6, 36, 1);
  ctx.fill();
  ctx.fillStyle = C.cloakDark;
  ctx.beginPath();
  ctx.moveTo(36, 1);
  ctx.quadraticCurveTo(24, 6, 22, 27);
  ctx.lineTo(27, 27);
  ctx.quadraticCurveTo(28, 9, 36, 1);
  ctx.fill();
  ctx.strokeStyle = C.gold;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(36, 1.5);
  ctx.quadraticCurveTo(50, 6, 50.5, 26);
  ctx.moveTo(36, 1.5);
  ctx.quadraticCurveTo(22, 6, 21.5, 26);
  ctx.stroke();
  ctx.fillStyle = C.void;
  ctx.beginPath();
  ctx.ellipse(36, 18, 7.5, 8, 0, 0, Math.PI * 2);
  ctx.fill();
  px(32, 18, 2, 1, C.eye);
  px(38, 18, 2, 1, C.eye);
}

export type SageShape = {
  // Figure pixels: x, y (screen units, y up, from the bottom center at scale 1) and r, g, b.
  base: Float32Array;
  count: number;
};

export function sageShape(): SageShape {
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  ctx.canvas.width = SAGE.w;
  ctx.canvas.height = SAGE.h;
  drawSage(ctx);
  const data = ctx.getImageData(0, 0, SAGE.w, SAGE.h).data;
  const out: number[] = [];
  for (let y = 0; y < SAGE.h; y++) {
    for (let x = 0; x < SAGE.w; x++) {
      const i = (y * SAGE.w + x) * 4;
      if (data[i + 3] < 128) continue;
      out.push(x + 0.5 - SAGE.w / 2, SAGE.h - y - 0.5, data[i] / 255, data[i + 1] / 255, data[i + 2] / 255);
    }
  }
  return { base: new Float32Array(out), count: out.length / 5 };
}

// Ghost tints: one cyan, one violet; the figure itself keeps its colors.
const TINT: [number, number, number][] = [
  [0.45, 0.95, 1.0],
  [0.72, 0.5, 1.0],
];

// Points for the particle field, three per pixel (figure, ghost A, ghost B). `collapsed` picks the colors: in
// superposition the ghosts glow cold and the figure is half-lit; collapsed, all three wear the real colors.
export function sagePoints(shape: SageShape, collapsed: boolean): Float32Array {
  const out = new Float32Array(shape.count * 3 * 6);
  for (let i = 0; i < shape.count; i++) {
    const b = i * 5;
    for (let k = 0; k < 3; k++) {
      const o = (i * 3 + k) * 6;
      out[o] = shape.base[b];
      out[o + 1] = shape.base[b + 1];
      let r = shape.base[b + 2];
      let g = shape.base[b + 3];
      let bl = shape.base[b + 4];
      if (!collapsed) {
        const tint = k === 0 ? [0.85, 0.8, 1.0] : TINT[k - 1];
        const m = k === 0 ? 0.35 : 0.75;
        const lum = 0.3 * r + 0.59 * g + 0.11 * bl;
        r = r * (1 - m) + tint[0] * (0.35 + lum) * m;
        g = g * (1 - m) + tint[1] * (0.35 + lum) * m;
        bl = bl * (1 - m) + tint[2] * (0.35 + lum) * m;
      }
      out[o + 2] = r;
      out[o + 3] = g;
      out[o + 4] = bl;
      out[o + 5] = 1;
    }
  }
  return out;
}

// Moves the points in place: each copy sits at its own offset and wobbles in its own probability cloud, both
// shrinking to nothing as `collapse` reaches 1. `scale` maps sage pixels to screen units.
export function placeSage(points: Float32Array, shape: SageShape, t: number, collapse: number, scale: number) {
  const open = 1 - collapse;
  const spread = open * 26;
  const cloud = Math.pow(open, 1.4) * 5;
  const breathe = 1 + Math.sin(t * 1.3) * 0.012;
  for (let i = 0; i < shape.count; i++) {
    const b = i * 5;
    const bx = shape.base[b];
    const by = shape.base[b + 1];
    for (let k = 0; k < 3; k++) {
      const o = (i * 3 + k) * 6;
      const phase = i * 0.37 + k * 2.1;
      // Ghosts drift sideways and lean; all copies breathe.
      const ox = k === 0 ? 0 : (k === 1 ? -1 : 1) * spread * (1 + 0.25 * Math.sin(t * 0.9 + k));
      const oy = k === 0 ? 0 : spread * 0.15 * Math.sin(t * 1.1 + k * 3);
      const wx = Math.sin(t * (2.3 + (i % 7) * 0.31) + phase) * cloud;
      const wy = Math.cos(t * (1.9 + (i % 5) * 0.27) + phase) * cloud;
      points[o] = (bx * breathe + ox + wx) * scale;
      points[o + 1] = (by * breathe + oy + wy) * scale;
    }
  }
}
