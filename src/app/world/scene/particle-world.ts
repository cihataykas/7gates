import * as THREE from 'three';
import { REALM } from './realms.generated';

// The worlds behind the islands' gates, made of particles like the quantum plane: every painting is read into
// square motes (one per `pitch` realm px, the block's average color), and each layer moves its motes its own way in
// the vertex shader: a heaving sea, swaying trees, flowing lava, scenery sliding past a train's windows. Figures
// (people, monkeys, eyes in the dark) are small point clouds placed each frame; weather (rain, snow, embers,
// fireflies, spray) is made of motes with no painting behind them. Realm px throughout (1672×941, y down); the
// points sit in a realm's view group like quantum-field's.

export type Rect = { x: number; y: number; w: number; h: number };

export type Motion =
  // Still, with the quantum plane's faint uncertainty: now and then a mote is a pixel off.
  | { kind: 'still' }
  // Swells rolling across: rows lower in the frame (nearer) heave more; crests whiten. `top` is the horizon's y;
  // `near` the y where it heaves its fullest (the bottom of the view unless given).
  | { kind: 'sea'; amp: number; len: number; speed: number; top: number; foam?: number; near?: number }
  // Leaves and grass bending in the wind, more the higher above `root` (their footing, realm y).
  | { kind: 'sway'; amp: number; speed: number; root: number }
  // Molten: light runs through it in slow waves.
  | { kind: 'lava'; speed: number }
  // Scenery past a window: slides left, `tiles` widths of the painting per loop (see uLoop), wrapping seamlessly.
  | { kind: 'scroll'; tiles: number }
  // A shore, as the waves come up it (see uShore): `foam` is the painted surf line itself, carried up the sand and
  // back; otherwise the sand below the line's `top` (realm y; `height` its depth) goes under the water and stays wet
  // a while (nothing else of that layer may be within the waves' reach).
  | { kind: 'shore'; top: number; height: number; foam: boolean };

const MOTION = { still: 0, sea: 1, sway: 2, lava: 3, scroll: 4, agent: 5, shore: 6 } as const;

// What every layer of a world shares and the realm sets each frame.
export function worldUniforms() {
  return {
    uTime: { value: 0 },
    uPx: { value: 1 },
    uSize: { value: new THREE.Vector2(REALM.width, REALM.height) },
    // Coming in through the gate the world unfolds out of it (0 → 1, from `uFocus`).
    uArrive: { value: 1 },
    uFocus: { value: new THREE.Vector2(REALM.width / 2, REALM.height / 2) },
    // Seconds into the scenery's loop, over its length (0..1).
    uLoop: { value: 0 },
    // A lightning flash (0..1) and the light the world is lit by.
    uFlash: { value: 0 },
    // Shock waves through the air (up to four at once): where each started (realm px), how far it has gone, how hard.
    uShock: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) },
    // The whole world crumbling away (0 → 1): its pixels coming loose and pouring down off the screen, the floor first.
    uCrumble: { value: 0 },
    uTint: { value: new THREE.Color(1, 1, 1) },
  };
}
export type WorldUniforms = ReturnType<typeof worldUniforms>;

const common = /* glsl */ `
uniform float uTime;
uniform float uPx;
uniform vec2 uSize;
uniform float uArrive;
uniform vec2 uFocus;
uniform float uLoop;
uniform float uFlash;
uniform vec3 uTint;
uniform vec4 uShock[4];
uniform float uCrumble;
uniform float uVis;
uniform float uAlpha;
varying vec4 vColor;

float hash(float n) { return fract(sin(n) * 43758.5453); }

// Unfolding out of the gate, and a room coming (or going) as its motes gather from (or scatter into) the air.
vec2 assemble(vec2 rp, float seed, inout float alpha, inout float size) {
  if (uArrive < 1.0) {
    float dist = min(length(rp - uFocus) / uSize.y, 1.1);
    float k = clamp((uArrive - dist * 0.4 - hash(seed * 17.3) * 0.12) / 0.42, 0.0, 1.0);
    float e = 1.0 - pow(1.0 - k, 3.0);
    rp = mix(uFocus, rp, e);
    alpha *= smoothstep(0.0, 0.35, k);
    size *= 1.0 + (1.0 - k) * 1.5;
  }
  if (uVis < 1.0) {
    float k = clamp((uVis - hash(seed * 5.1) * 0.35) / 0.65, 0.0, 1.0);
    float e = k * k * (3.0 - 2.0 * k);
    float a = hash(seed * 9.7) * 6.2831853;
    rp += vec2(cos(a), sin(a) - 0.6) * (1.0 - e) * (60.0 + hash(seed * 3.3) * 160.0);
    alpha *= e;
  }
  return rp;
}

void place(vec2 rp, float size) {
  // Shock waves: as each front passes, the air bends everything behind it outward, then lets it go.
  for (int i = 0; i < 4; i++) {
    vec4 s = uShock[i];
    if (s.w > 0.0) {
      vec2 off = rp - s.xy;
      float d = length(off) + 0.001;
      float x = (d - s.z) / 26.0;
      float band = exp(-x * x) * (x < 0.0 ? 1.0 : 0.6);
      rp += off / d * s.w * band * (sin(x * 2.4) * 0.6 + 0.8);
    }
  }
  if (uCrumble > 0.0) {
    float h = hash(floor(rp.x) * 0.731 + floor(rp.y) * 13.17);
    float delay = (1.0 - clamp(rp.y / uSize.y, 0.0, 1.0)) * 0.5 + h * 0.3;
    float k = max(0.0, uCrumble * 1.8 - delay);
    rp.y += k * k * 2400.0;
    rp.x += (hash(h * 7.7) - 0.5) * k * 60.0;
  }
  vec2 local = vec2(rp.x - uSize.x * 0.5, uSize.y * 0.5 - rp.y);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(local, 0.0, 1.0);
  gl_PointSize = max(1.0, size * uPx);
}
`;

const layerVertex = /* glsl */ `
attribute vec3 color;
attribute float aSeed;
uniform int uMotion;
uniform vec4 uM;
uniform vec4 uRect;
uniform float uPitch;
uniform vec4 uAgent; // x, y, scale (negative: mirrored), alpha
uniform vec2 uWalk; // phase, how much the legs move (0: standing)
uniform float uLegs; // local y (from the feet up, realm px at scale 1) below which a figure's legs are
uniform float uTurn; // a figure's turn about its origin (radians, clockwise on screen)
uniform vec4 uWave; // a flag (or a cloth) in the painting: x0, y0, x1, y1 (realm px), fastened along x0
uniform vec4 uWaveP; // its ripple: amp (px), speed, wavelength (px), gusts (0..1)
uniform vec4 uCut; // a stretch of the journey (loop s; with CUT defined): from, to, how fast the boundary crosses (px/s), show (1: in it, -1: outside)
uniform float uCutLen; // the journey's loop (s)
uniform vec4 uRope; // rigging in the painting: left of x, right of z, between y and w (realm px), made fast at both
uniform vec4 uRopeP; // its swing: amp (px), speed, gust (0..1)
uniform vec4 uShore; // a wave up the shore: how far it has run now, how far it ran (realm px), how wet it left the sand (0..1), its shape
uniform vec4 uDust; // a figure torn away to ash: how far (0..1), toward x, toward y (a unit direction), how far it blows (realm px)
uniform vec2 uShed; // a figure flaking as it stands (with uDust's direction): how much of it at a time (0..1), how fast (cycles/s)
${common}

void main() {
  vec2 rp = position.xy;
  vec3 col = color;
  float alpha = uAlpha;
  // A little over the pitch, so neighbours overlap and no column of the screen falls between them.
  float size = uPitch * 1.18;
  float seed = aSeed;

  if (uMotion == ${MOTION.sea}) {
    // uM: amp, wavelength, speed, foam. uRect.y: the horizon; uRect.w: where it heaves fullest (0: the bottom).
    float nearY = uRect.w > 0.0 ? uRect.w : uSize.y;
    float near = clamp((rp.y - uRect.y) / max(1.0, nearY - uRect.y), 0.0, 1.0);
    float ph = rp.x / uM.y + uTime * uM.z;
    float h = sin(ph) + 0.55 * sin(ph * 2.13 - uTime * uM.z * 0.7 + rp.y * 0.031) + 0.3 * sin(rp.x * 0.021 + uTime * min(uM.z * 2.2, 1.9));
    rp.y -= h * uM.x * (0.15 + near * near * 1.6);
    // Choppy where it is wild (much foam): short, steep waves tossing on the swell.
    rp.y -= sin(rp.x * 0.09 + uTime * uM.z * 3.1 + rp.y * 0.2) * uM.x * 0.14 * near * uM.w;
    float crest = smoothstep(0.9, 1.6, h);
    col = mix(col, vec3(0.86, 0.94, 1.0), crest * uM.w * (0.3 + near));
  } else if (uMotion == ${MOTION.sway}) {
    // uM: amp, speed, root y.
    float up = clamp((uM.z - rp.y) / 260.0, 0.0, 1.6);
    rp.x += sin(uTime * uM.y + rp.x * 0.004 + rp.y * 0.006) * uM.x * pow(up, 1.4)
      + sin(uTime * uM.y * 2.7 + seed * 40.0) * uM.x * 0.12 * up;
  } else if (uMotion == ${MOTION.lava}) {
    float run = sin(rp.x * 0.018 - uTime * uM.x + sin(rp.y * 0.05 + uTime * 0.7) * 1.6);
    float pulse = 0.5 + 0.5 * run;
    col = mix(col * 0.75, min(col * 1.6 + vec3(0.25, 0.12, 0.0), vec3(1.0, 0.95, 0.7)), pulse);
    rp.y += sin(uTime * 3.0 + seed * 30.0) * 0.6;
  } else if (uMotion == ${MOTION.scroll}) {
    // uM.x: tiles per loop. Wrap around the painting's own width.
    float off = fract(uLoop * uM.x) * uRect.z;
    rp.x = uRect.x + mod(rp.x - uRect.x - off, uRect.z);
  } else if (uMotion == ${MOTION.shore}) {
    // uM: the surf line's top and its height (realm px), foam (1) or sand (0). The wave's front is ragged along the beach.
    float edge = 0.74 + 0.17 * sin(rp.x * 0.0083 + uShore.w) + 0.09 * sin(rp.x * 0.029 + uShore.w * 2.3);
    if (uM.y > 0.5) {
      rp.y += uShore.x * edge + sin(uTime * 0.9 + rp.x * 0.004) * 1.2;
      rp.x += sin(uTime * 2.3 + seed * 40.0) * 0.5;
      // Pushed far it thins out, the sand showing through.
      alpha *= step(hash(seed * 13.0) * 0.6, 1.0 - smoothstep(30.0, 80.0, uShore.x * edge) * 0.55);
    } else if (rp.y > uM.x) {
      // Its front runs at the surf line's lower edge, the sand between the painted foam going under as it sets off.
      float front = uM.x + uM.z * smoothstep(0.0, 12.0, uShore.x) + uShore.x * edge;
      float under = step(rp.y, front);
      // A thin sheet of water over the sand: shallow and light at its front, deeper teal behind, rippling, glinting.
      float depth = clamp((front - rp.y) / max(uShore.x * edge, 1.0), 0.0, 1.0);
      float ripple = sin(rp.x * 0.045 + rp.y * 0.21 - uTime * 2.2) * sin(rp.x * 0.017 - uTime * 0.9);
      vec3 water = mix(vec3(0.42, 0.86, 0.88), vec3(0.08, 0.56, 0.68), smoothstep(0.1, 0.9, depth)) * (0.94 + 0.1 * ripple);
      float glint = step(0.985, fract(seed * 57.0 + uTime * 0.8));
      col = mix(col, water + glint * 0.4, under * smoothstep(0.0, 0.12, depth));
      // Where it has been, the sand stays dark a while.
      float wet = step(rp.y, uM.x + uM.z + uShore.y * edge) * (1.0 - under) * uShore.z;
      col *= 1.0 - 0.2 * wet;
    }
  } else if (uMotion == ${MOTION.agent}) {
    // A figure: points around its feet; the legs scissor while it walks, the body bobs.
    vec2 q = rp;
    float ct = cos(uTurn);
    float st = sin(uTurn);
    q = vec2(q.x * ct - q.y * st, q.x * st + q.y * ct);
    if (uWalk.y > 0.0) {
      float legs = smoothstep(uLegs, 0.0, -q.y);
      float side = q.x >= 0.0 ? 1.0 : -1.0;
      q.x += side * sin(uWalk.x) * legs * 2.4 * uWalk.y;
      q.y -= abs(sin(uWalk.x)) * 1.6 * uWalk.y * (1.0 - legs * 0.6);
    }
    rp = uAgent.xy + vec2(q.x * uAgent.z, q.y * abs(uAgent.z));
    size *= abs(uAgent.z);
    alpha *= uAgent.w;
    if (uDust.x > 0.0) {
      // Torn away mote by mote, the side toward the pull first: each lights up at its edge, darkens to ash and
      // drifts off that way, turning on the air, and is gone.
      float lead = clamp(0.5 + q.x * uAgent.z * uDust.y / 90.0, 0.0, 1.0);
      float from = hash(seed * 17.3) * 0.45 + (1.0 - lead) * 0.2;
      float k = clamp((uDust.x - from) / 0.35, 0.0, 1.0);
      float swirl = seed * 50.0 + uTime * (2.0 + seed * 3.0);
      rp += uDust.yz * k * k * uDust.w * (0.6 + hash(seed * 5.1) * 0.8) + vec2(sin(swirl), cos(swirl * 0.8) - 1.2) * k * 16.0;
      col = mix(col, vec3(1.0, 0.42, 0.16), smoothstep(0.0, 0.12, k) * (1.0 - smoothstep(0.12, 0.45, k)));
      col = mix(col, vec3(0.14, 0.05, 0.06), smoothstep(0.3, 0.7, k));
      alpha *= 1.0 - smoothstep(0.6, 1.0, k);
      size *= 1.0 - 0.35 * k;
    }
    if (uShed.x > 0.0) {
      // Flakes coming off it all the while, and coming back: each mote now and then lifts away toward the pull,
      // flares, darkens and fades, while the figure itself stays whole.
      float cyc = uTime * uShed.y * (0.7 + hash(seed * 2.3) * 0.6) + hash(seed * 3.1) * 7.0;
      float ph = fract(cyc);
      float pick = step(hash(seed * 9.7 + floor(cyc) * 1.37), uShed.x);
      float f = pick * ph;
      float swirl = seed * 31.0 + uTime * (3.0 + seed * 2.0);
      rp += uDust.yz * pow(f, 1.5) * (70.0 + hash(seed * 4.3) * 160.0) + vec2(sin(swirl), cos(swirl * 0.7) - 1.4) * f * 14.0;
      col = mix(col, vec3(1.0, 0.5, 0.2), pick * smoothstep(0.0, 0.08, ph) * (1.0 - smoothstep(0.35, 0.7, ph)));
      col = mix(col, vec3(0.2, 0.05, 0.08), pick * smoothstep(0.55, 0.85, ph));
      alpha *= 1.0 - pick * smoothstep(0.7, 1.0, ph);
    }
  } else {
    // Uncertainty, faintly: a mote now and then a pixel off.
    float blink = step(0.996, fract(seed * 91.7 + uTime * (0.2 + seed * 0.5)));
    rp += vec2(hash(seed + floor(uTime * 3.0)) - 0.5, 0.0) * 2.0 * blink;
  }

  // Cloth in the wind: ripples running out from where it is fastened, bigger toward its free end.
  if (uWaveP.x > 0.0 && rp.x > uWave.x && rp.x < uWave.z && rp.y > uWave.y && rp.y < uWave.w) {
    float k = clamp((rp.x - uWave.x) / (uWave.z - uWave.x), 0.0, 1.0);
    float gust = 1.0 + uWaveP.w * sin(uTime * 0.37) * sin(uTime * 0.21 + 1.0);
    float ph = rp.x / uWaveP.z - uTime * uWaveP.y;
    rp.y += sin(ph) * uWaveP.x * k * gust;
    rp.x -= (0.5 + 0.5 * sin(ph * 0.5 + 1.3)) * uWaveP.x * 0.35 * k * k * gust;
    col *= 0.9 + 0.1 * cos(ph);
  }
  // Rigging in the wind: the ropes (and the torn sails) sway, most in the middle, made fast at the yard and the rail.
  if (uRopeP.x > 0.0 && (rp.x < uRope.x || rp.x > uRope.z) && rp.y > uRope.y && rp.y < uRope.w) {
    float along = (rp.y - uRope.y) / (uRope.w - uRope.y);
    float up = sin(3.14159 * along) * (1.0 - smoothstep(0.7, 1.0, along));
    float side = rp.x < uRope.x ? 0.0 : 2.1;
    rp.x += (sin(uTime * uRopeP.y + rp.y * 0.011 + side) + 0.4 * sin(uTime * uRopeP.y * 2.3 + rp.y * 0.03 + side)) * uRopeP.x * up * (0.6 + uRopeP.z);
    rp.y += sin(uTime * uRopeP.y * 1.3 + rp.x * 0.02) * uRopeP.x * 0.25 * up;
  }
  // A stretch of the journey (a bridge): it comes in from the right edge and goes out at the left as the scenery
  // passes, at this layer's own speed, so near things change first and far ones after.
  // Only in the layers that have one (CUT defined): left to a branch on the uniform, some GPUs hid every layer.
#ifdef CUT
  float s = uLoop * uCutLen - (uSize.x + 30.0 - rp.x) / max(uCut.z, 1.0) + (hash(seed * 3.7) - 0.5) * 0.12;
  float inside = step(uCut.x, s) * step(s, uCut.y);
  alpha *= uCut.w > 0.0 ? inside : 1.0 - inside;
#endif
  col = col * uTint + uFlash * vec3(0.55, 0.6, 0.75) * (0.4 + 0.6 * dot(col, vec3(0.33)));
  rp = assemble(rp, seed, alpha, size);
  vColor = vec4(col, alpha);
  place(rp, size);
}
`;

// Square motes: the world stays pixel art, just loose.
const squareFragment = /* glsl */ `
varying vec4 vColor;
void main() {
  if (vColor.a < 0.02) discard;
  gl_FragColor = vColor;
}
`;
// A raindrop: a thin streak across its point, slanted with the wind.
const rainFragment = /* glsl */ `
uniform float uWind;
varying vec4 vColor;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  if (abs(c.x + c.y * uWind * 0.5) > 0.11 || vColor.a < 0.02) discard;
  gl_FragColor = vColor;
}
`;
// Round, soft, added light (glows, sparks).
const glowFragment = /* glsl */ `
varying vec4 vColor;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.15, d) * vColor.a;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vColor.rgb * a, 1.0);
}
`;

export type LayerOptions = {
  rect: Rect;
  pitch: number;
  motion?: Motion;
  order: number;
  alpha?: number;
  flip?: boolean;
  crop?: Rect;
};

export type WorldLayer = {
  points: THREE.Points;
  material: THREE.ShaderMaterial;
  // 0..1, shown (its room is the one he is in).
  vis: { value: number };
  dispose: () => void;
};

function layerMaterial(shared: WorldUniforms, motion: number, m: THREE.Vector4, rect: Rect, pitch: number, alpha = 1) {
  return new THREE.ShaderMaterial({
    vertexShader: layerVertex,
    fragmentShader: squareFragment,
    uniforms: {
      ...shared,
      uMotion: { value: motion },
      uM: { value: m },
      uRect: { value: new THREE.Vector4(rect.x, rect.y, rect.w, rect.h) },
      uPitch: { value: pitch },
      uAgent: { value: new THREE.Vector4(0, 0, 1, 1) },
      uWalk: { value: new THREE.Vector2() },
      uLegs: { value: 0 },
      uTurn: { value: 0 },
      uWave: { value: new THREE.Vector4() },
      uWaveP: { value: new THREE.Vector4() },
      uCut: { value: new THREE.Vector4() },
      uCutLen: { value: 1 },
      uShore: { value: new THREE.Vector4() },
      uRope: { value: new THREE.Vector4() },
      uRopeP: { value: new THREE.Vector4() },
      uDust: { value: new THREE.Vector4() },
      uShed: { value: new THREE.Vector2() },
      uVis: { value: 1 },
      uAlpha: { value: alpha },
    },
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
}

// Reads a picture at one sample per `pitch` realm px over `rect` (each the average of its block) into motes; `crop`
// (fractions of the picture) is the part of it that is shown there.
export function sampleImage(
  img: CanvasImageSource & { width: number; height: number },
  rect: Rect,
  pitch: number,
  flip = false,
  crop: Rect = { x: 0, y: 0, w: 1, h: 1 },
) {
  const cols = Math.max(1, Math.round(rect.w / pitch));
  const rows = Math.max(1, Math.round(rect.h / pitch));
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  ctx.canvas.width = cols;
  ctx.canvas.height = rows;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (flip) {
    ctx.translate(cols, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(img, crop.x * img.width, crop.y * img.height, crop.w * img.width, crop.h * img.height, 0, 0, cols, rows);
  const data = ctx.getImageData(0, 0, cols, rows).data;
  const pos: number[] = [];
  const col: number[] = [];
  const seed: number[] = [];
  const px = rect.w / cols;
  const py = rect.h / rows;
  let s = 11;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const i = (y * cols + x) * 4;
      if (data[i + 3] < 120) continue;
      // Undo the premultiplied fringe of the keyed edge.
      const a = data[i + 3] / 255;
      pos.push(rect.x + (x + 0.5) * px, rect.y + (y + 0.5) * py, 0);
      col.push(Math.min(1, data[i] / 255 / a), Math.min(1, data[i + 1] / 255 / a), Math.min(1, data[i + 2] / 255 / a));
      s = (s * 16807) % 2147483647;
      seed.push(s / 2147483647);
    }
  }
  return { pos: new Float32Array(pos), col: new Float32Array(col), seed: new Float32Array(seed) };
}

export type Motes = ReturnType<typeof sampleImage>;

function geometryOf(m: Motes) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(m.col, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(m.seed, 1));
  return g;
}

export function makeLayer(shared: WorldUniforms, motes: Motes, o: LayerOptions): WorldLayer {
  const mo = o.motion ?? { kind: 'still' };
  const m = new THREE.Vector4();
  let rect = o.rect;
  if (mo.kind === 'sea') {
    m.set(mo.amp, mo.len, mo.speed, mo.foam ?? 0.6);
    rect = { ...rect, y: mo.top, h: mo.near ?? 0 };
  } else if (mo.kind === 'sway') m.set(mo.amp, mo.speed, mo.root, 0);
  else if (mo.kind === 'lava') m.set(mo.speed, 0, 0, 0);
  else if (mo.kind === 'scroll') m.set(mo.tiles, 0, 0, 0);
  else if (mo.kind === 'shore') m.set(mo.top, mo.foam ? 1 : 0, mo.height, 0);
  const material = layerMaterial(shared, MOTION[mo.kind], m, rect, o.pitch, o.alpha);
  const geometry = geometryOf(motes);
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = o.order;
  return { points, material, vis: material.uniforms.uVis, dispose: () => (geometry.dispose(), material.dispose()) };
}

// A figure: its motes around its feet (sampled from its sprite, feet at the bottom middle), placed every frame.
// `turn` turns it about that point; `show` swaps in another frame of it; `order`, if set, is where it draws
// instead of among the others by its feet.
export type Figure = {
  points: THREE.Points;
  material: THREE.ShaderMaterial;
  set: (x: number, y: number, scale: number, alpha: number, walk?: number, phase?: number) => void;
  turn: (radians: number) => void;
  show: (frame: THREE.BufferGeometry) => void;
  order: number | null;
  vis: { value: number };
  dispose: () => void;
};

export function figureMotes(img: CanvasImageSource & { width: number; height: number }, height: number, pitch: number) {
  const w = (img.width / img.height) * height;
  return sampleImage(img, { x: -w / 2, y: -height, w, h: height }, pitch);
}

export function makeFigure(shared: WorldUniforms, geometry: THREE.BufferGeometry, pitch: number, height: number): Figure {
  const material = layerMaterial(shared, MOTION.agent, new THREE.Vector4(), { x: 0, y: 0, w: 0, h: 0 }, pitch);
  material.uniforms.uLegs.value = height * 0.38;
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  const u = material.uniforms;
  const f: Figure = {
    points,
    material,
    vis: u.uVis,
    order: null,
    set(x, y, scale, alpha, walk = 0, phase = 0) {
      u.uAgent.value.set(x, y, scale, alpha);
      u.uWalk.value.set(phase, walk);
      points.visible = alpha > 0.01;
      points.renderOrder = f.order ?? 100 + y / 10000;
    },
    turn: (a) => (u.uTurn.value = a),
    show: (g) => {
      if (points.geometry !== g) points.geometry = g;
    },
    dispose: () => material.dispose(),
  };
  return f;
}
export const figureGeometry = geometryOf;

// Light instead of paint: a figure (or a layer) drawn as soft round glows, added to what is behind.
export function glowing(material: THREE.ShaderMaterial) {
  material.fragmentShader = glowFragment;
  material.blending = THREE.AdditiveBlending;
  material.needsUpdate = true;
}

// --- Weather: motes with no painting behind them --------------------------------------------------------------------

// Footprints, each a few motes pressed into the ground, fading away `life` seconds after they were made: a ring of
// `max` prints, the oldest giving way to the next. `step(x, y, t)` presses one there at time t.
const printVertex = /* glsl */ `
attribute float aSeed;
attribute float aBorn;
uniform float uPitch;
uniform float uLife;
uniform vec3 uColor;
${common}

void main() {
  vec2 rp = position.xy;
  float age = uTime - aBorn;
  float alpha = uAlpha * step(0.0, aBorn) * (1.0 - smoothstep(uLife * 0.35, uLife, age + hash(aSeed * 7.0) * uLife * 0.2));
  float size = uPitch * 1.18;
  vec3 col = uColor * uTint;
  rp = assemble(rp, aSeed, alpha, size);
  vColor = vec4(col, alpha);
  place(rp, size);
}
`;

// One print's motes (offsets from its middle, realm px): a little oval, a heel and a toe.
const PRINT: [number, number][] = [
  [-1.2, -4],
  [1.2, -4],
  [-1.6, -1.5],
  [1.4, -1.2],
  [-1.2, 2.5],
  [1.2, 2.5],
  [0, 4.2],
];

export function makePrints(shared: WorldUniforms, o: { max: number; life: number; color: string; pitch: number; order: number; spread?: number }) {
  const n = o.max * PRINT.length;
  const pos = new Float32Array(n * 3);
  const born = new Float32Array(n).fill(-1);
  const seed = new Float32Array(n);
  for (let i = 0; i < n; i++) seed[i] = (i * 0.618) % 1;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('aBorn', new THREE.BufferAttribute(born, 1));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const material = new THREE.ShaderMaterial({
    vertexShader: printVertex,
    fragmentShader: squareFragment,
    uniforms: {
      ...shared,
      uPitch: { value: o.pitch },
      uLife: { value: o.life },
      uColor: { value: new THREE.Color(o.color) },
      uVis: { value: 1 },
      uAlpha: { value: 1 },
    },
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = o.order;
  const k = (o.spread ?? 1) * 1;
  let next = 0;
  return {
    points,
    vis: material.uniforms.uVis,
    step: (x: number, y: number, t: number) => {
      const base = next * PRINT.length;
      PRINT.forEach(([dx, dy], j) => {
        pos.set([x + dx * k, y + dy * k * 0.55, 0], (base + j) * 3);
        born[base + j] = t;
      });
      next = (next + 1) % o.max;
      geometry.attributes.position.needsUpdate = true;
      geometry.attributes.aBorn.needsUpdate = true;
    },
    dispose: () => (geometry.dispose(), material.dispose()),
  };
}

export type WeatherKind = 'rain' | 'snow' | 'ember' | 'firefly' | 'spray' | 'mist' | 'leaf' | 'bubble' | 'eyes';
const WEATHER: Record<WeatherKind, number> = { rain: 0, snow: 1, ember: 2, firefly: 3, spray: 4, mist: 5, leaf: 6, bubble: 7, eyes: 8 };

const weatherVertex = /* glsl */ `
attribute vec4 aA; // x, y (0..1 over the area), seed, spare
uniform int uKind;
uniform vec4 uArea; // x, y, w, h
uniform vec4 uP; // per kind
uniform vec3 uColor;
uniform vec3 uColor2;
uniform float uWind;
uniform float uPitch;
uniform float uBurst; // spray: 0..1 through a splash
uniform vec2 uFrom; // spray: where it breaks
${common}

void main() {
  float seed = aA.z;
  vec2 rp;
  float size = uPitch;
  float alpha = uAlpha;
  vec3 col = mix(uColor, uColor2, hash(seed * 7.7));
  if (uKind == ${WEATHER.rain}) {
    // Streaks driven slant by the wind; uP.x: speed (areas per second).
    float f = fract(aA.y + uTime * uP.x * (0.8 + seed * 0.4));
    rp = uArea.xy + vec2(fract(aA.x + f * uWind * 0.25), f) * uArea.zw;
    alpha *= 0.5 + 0.45 * seed;
    // A streak (see rainFragment), long enough to stay a streak in the pixel pass; or, uP.z 0, a falling speck.
    size *= uP.z > 0.5 ? 3.2 + seed * 1.6 : 0.8;
  } else if (uKind == ${WEATHER.snow}) {
    // Flakes falling and drifting; uP.x: speed, uP.y: drift.
    float f = fract(aA.y + uTime * uP.x * (0.5 + seed * 0.8));
    float x = aA.x + sin(uTime * (0.6 + seed) + seed * 20.0) * uP.y * 0.01 + f * uWind * 0.3;
    rp = uArea.xy + vec2(fract(x), f) * uArea.zw;
    size *= 0.7 + seed * 1.1;
    alpha *= (0.5 + 0.5 * seed) * smoothstep(0.0, 0.06, f) * smoothstep(1.0, 0.92, f);
  } else if (uKind == ${WEATHER.ember}) {
    // Rising, flickering, going out; uP.x: speed.
    float f = fract(aA.y + uTime * uP.x * (0.5 + seed));
    float x = aA.x + sin(uTime * 1.3 + seed * 30.0 + f * 6.0) * 0.012;
    rp = uArea.xy + vec2(x, 1.0 - f) * uArea.zw;
    alpha *= (1.0 - f) * (0.6 + 0.4 * sin(uTime * 13.0 + seed * 50.0));
    size *= 0.8 + seed * 0.8;
  } else if (uKind == ${WEATHER.firefly}) {
    // Wandering slowly, glowing on and off.
    float t = uTime * 0.2 + seed * 10.0;
    rp = uArea.xy + vec2(aA.x + sin(t * 1.3) * 0.04 + sin(t * 3.1) * 0.01, aA.y + cos(t * 1.1) * 0.05) * uArea.zw;
    alpha *= pow(0.5 + 0.5 * sin(uTime * (0.8 + seed * 1.5) + seed * 40.0), 3.0);
    size *= 1.2;
  } else if (uKind == ${WEATHER.spray}) {
    // A wave breaking over the rail: thrown up and over from uFrom, falling across the deck; uBurst 0..1.
    float k = clamp((uBurst - seed * 0.25) / 0.75, 0.0, 1.0);
    float a = (aA.x - 0.5) * 2.2;
    vec2 v = vec2(a * 260.0 * (0.4 + seed), -(300.0 + aA.y * 380.0));
    rp = uFrom + v * k + vec2(uWind * 160.0, 900.0) * k * k;
    alpha *= (k > 0.0 ? 1.0 : 0.0) * (1.0 - k) * 1.2;
    size *= 0.8 + aA.y * 1.4;
  } else if (uKind == ${WEATHER.mist}) {
    // Banks drifting by; uP.x: speed.
    float x = fract(aA.x + uTime * uP.x * (0.4 + seed * 0.6));
    rp = uArea.xy + vec2(x, aA.y + sin(uTime * 0.3 + seed * 9.0) * 0.02) * uArea.zw;
    alpha *= 0.25 * smoothstep(0.0, 0.1, x) * smoothstep(1.0, 0.9, x);
    size *= 2.0 + seed * 3.0;
  } else if (uKind == ${WEATHER.leaf}) {
    // Leaves (or petals) spinning down; uP.x: speed.
    float f = fract(aA.y + uTime * uP.x * (0.4 + seed * 0.5));
    float x = aA.x + sin(uTime * 0.9 + seed * 20.0 + f * 9.0) * 0.03 + f * uWind * 0.2;
    rp = uArea.xy + vec2(fract(x), f) * uArea.zw;
    alpha *= smoothstep(0.0, 0.05, f) * smoothstep(1.0, 0.9, f) * (0.6 + 0.4 * sin(uTime * 4.0 + seed * 30.0));
    size *= 1.1;
  } else if (uKind == ${WEATHER.bubble}) {
    // Sparkles on the water, glinting on and off in place.
    rp = uArea.xy + aA.xy * uArea.zw + vec2(sin(uTime * 0.7 + seed * 9.0) * 3.0, 0.0);
    alpha *= pow(max(0.0, sin(uTime * (1.5 + seed * 2.0) + seed * 60.0)), 12.0);
    size *= 1.4;
  } else {
    // Eyes in the dark (uKind eyes): drawn by the realm as figures instead.
    rp = vec2(-9999.0);
  }
  col = col * uTint + uFlash * 0.5;
  rp = assemble(rp, seed, alpha, size);
  vColor = vec4(col, alpha);
  place(rp, size);
}
`;

export type WeatherOptions = {
  kind: WeatherKind;
  count: number;
  area: Rect;
  colors: [string, string];
  order: number;
  pitch?: number;
  speed?: number;
  drift?: number;
  glow?: boolean;
  alpha?: number;
  // Rain: streaks (the default) or specks (falling stones).
  streak?: boolean;
};

export type Weather = WorldLayer & { uniforms: Record<string, THREE.IUniform> };

export function makeWeather(shared: WorldUniforms, o: WeatherOptions): Weather {
  let s = 3 + o.count;
  const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const a = new Float32Array(o.count * 4);
  for (let i = 0; i < o.count; i++) a.set([rand(), rand(), rand(), rand()], i * 4);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(o.count * 3), 3));
  geometry.setAttribute('aA', new THREE.BufferAttribute(a, 4));
  const streak = o.kind === 'rain' && o.streak !== false;
  const uniforms = {
    ...shared,
    uKind: { value: WEATHER[o.kind] },
    uArea: { value: new THREE.Vector4(o.area.x, o.area.y, o.area.w, o.area.h) },
    uP: { value: new THREE.Vector4(o.speed ?? 0.3, o.drift ?? 1, streak ? 1 : 0, 0) },
    uColor: { value: new THREE.Color(o.colors[0]) },
    uColor2: { value: new THREE.Color(o.colors[1]) },
    uWind: { value: 0 },
    uPitch: { value: o.pitch ?? 3 },
    uBurst: { value: 0 },
    uFrom: { value: new THREE.Vector2() },
    uVis: { value: 1 },
    uAlpha: { value: o.alpha ?? 1 },
  };
  const material = new THREE.ShaderMaterial({
    vertexShader: weatherVertex,
    fragmentShader: o.glow ? glowFragment : streak ? rainFragment : squareFragment,
    uniforms,
    transparent: true,
    blending: o.glow ? THREE.AdditiveBlending : THREE.NormalBlending,
    depthTest: false,
    depthWrite: false,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = o.order;
  return { points, material, uniforms, vis: uniforms.uVis, dispose: () => (geometry.dispose(), material.dispose()) };
}

// --- The way home: a ring of motes with the island's sunset turning inside (as the quantum plane's) ---------------

const portalVertex = /* glsl */ `
attribute vec4 aA; // role, phase, seed, angle
uniform vec4 uPortal;
uniform vec4 uHue; // a world's own color for its ring (rgb), and how much (a)
uniform float uHover;
uniform sampler2D uSky;
${common}

void main() {
  float role = aA.x;
  float seed = aA.z;
  float th0 = aA.w;
  vec2 c = uPortal.xy;
  vec2 R = uPortal.zw;
  float lit = 1.0 + 0.45 * uHover;
  vec2 rp;
  vec3 col;
  float size;
  float alpha;
  if (role < 0.5) {
    float life = fract(aA.y - uTime * (0.13 + seed * 0.09) * lit);
    float r = pow(life, 0.75);
    float th = th0 - uTime * 0.5 - (1.0 - r) * 5.5;
    vec2 q = vec2(cos(th), sin(th)) * r;
    rp = c + q * R;
    vec3 sky = texture2D(uSky, vec2(0.38, 0.5) + q * vec2(0.16, 0.25)).rgb;
    col = mix(vec3(1.0, 0.62, 0.38), sky * 1.25, smoothstep(1.0, 0.45, r));
    size = 1.5 + (1.0 - r) * 1.6;
    alpha = 0.6 * smoothstep(0.0, 0.1, life) * smoothstep(1.0, 0.86, life) * lit;
  } else if (role < 1.5) {
    float th = th0 + uTime * 0.4;
    float wob = 1.0 + 0.035 * sin(th * 9.0 + uTime * 1.7) + 0.02 * sin(th * 23.0 - uTime * 2.3) + (hash(seed) - 0.5) * 0.07;
    rp = c + vec2(cos(th), sin(th)) * R * wob;
    float glint = pow(0.5 + 0.5 * sin(th * 3.0 - uTime * 2.1), 6.0);
    col = mix(vec3(1.0, 0.8, 0.38), vec3(1.0, 0.5, 0.42), 0.5 + 0.5 * sin(th * 2.0 + uTime * 0.8));
    col = mix(col, vec3(1.0, 0.98, 0.9), glint * 0.7);
    size = 1.8 + glint * 1.8;
    alpha = (0.55 + 0.45 * glint) * lit;
  } else {
    float life = fract(aA.y + uTime * (0.35 + seed * 0.5));
    float th = th0 + uTime * 0.4 + life * 0.5;
    rp = c + vec2(cos(th), sin(th)) * R * (1.04 + life * (0.25 + seed * 0.3));
    col = mix(vec3(1.0, 0.88, 0.55), vec3(1.0, 0.6, 0.5), hash(seed * 5.0));
    size = 1.6;
    alpha = (1.0 - life) * 0.9 * lit;
  }
  col = mix(col, uHue.rgb * (0.3 + dot(col, vec3(0.333)) * 1.2), uHue.a);
  alpha *= uAlpha;
  rp = assemble(rp, seed, alpha, size);
  vColor = vec4(col * alpha, alpha);
  place(rp, size);
}
`;

const portalFragment = /* glsl */ `
varying vec4 vColor;
void main() {
  if (vColor.a < 0.02) discard;
  gl_FragColor = vec4(vColor.rgb, 1.0);
}
`;

export type Ring = { x: number; y: number; rx: number; ry: number };

export function makePortal(shared: WorldUniforms, ring: Ring, sky: THREE.Texture, order: number, hue?: [number, number, number]) {
  let s = 5;
  const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const counts = [2200, 800, 240];
  const n = counts.reduce((a, b) => a + b, 0);
  const a = new Float32Array(n * 4);
  let i = 0;
  counts.forEach((c, role) => {
    for (let k = 0; k < c; k++) a.set([role, rand(), rand(), rand() * Math.PI * 2], i++ * 4);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  geometry.setAttribute('aA', new THREE.BufferAttribute(a, 4));
  const uniforms = {
    ...shared,
    uPortal: { value: new THREE.Vector4(ring.x, ring.y, ring.rx, ring.ry) },
    uHover: { value: 0 },
    // (Its w is how much of the hue: none unless the world has one. A bare Vector4's w is 1, which painted it black.)
    uHue: { value: hue ? new THREE.Vector4(...hue, 1) : new THREE.Vector4(0, 0, 0, 0) },
    uSky: { value: sky },
    uVis: { value: 1 },
    uAlpha: { value: 1 },
  };
  const material = new THREE.ShaderMaterial({
    vertexShader: portalVertex,
    fragmentShader: portalFragment,
    uniforms,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthTest: false,
    depthWrite: false,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = order;
  return { points, material, uniforms, vis: uniforms.uVis, dispose: () => (geometry.dispose(), material.dispose()) };
}

// A plain backdrop: a vertical gradient behind everything (the sky, the dark of a cave), drawn as one quad.
export function makeBackdrop(stops: [number, string][], order = 0) {
  const ctx = document.createElement('canvas').getContext('2d')!;
  ctx.canvas.width = 4;
  ctx.canvas.height = 256;
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  stops.forEach(([at, c]) => g.addColorStop(at, c));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(ctx.canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshBasicMaterial({ map: tex, depthTest: false, depthWrite: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
  mesh.scale.set(REALM.width * 7, REALM.height * 7, 1);
  mesh.renderOrder = order;
  mesh.frustumCulled = false;
  const tint = material.color;
  return { mesh, tint, dispose: () => (mesh.geometry.dispose(), material.dispose(), tex.dispose()) };
}
