import * as THREE from 'three';
import { windUniforms } from './wind';

export const EFFECT = { none: 0, sway: 1, water: 2, glow: 3, sunlit: 4, scarf: 5 } as const;
export type Effect = keyof typeof EFFECT;

const spriteVertex = /* glsl */ `
varying vec2 vUv;
varying float vFade;
varying float vFlash;
void main() {
  vUv = uv;
  vFade = 1.0;
  vFlash = 0.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

// A sprite cut into fine grains (see chunks.ts) that rain down into place and land with a short flash. Bottom grains
// set off first, so the island piles up from its base. `uAssemble` is the time since this
// sprite began assembling (negative: nothing shown yet); positions stay in the unit quad, so the mesh keeps its scale.
const chunkVertex = /* glsl */ `
attribute vec2 aCenter;
attribute vec4 aSeed;
uniform float uAssemble;
uniform float uSpan;
uniform vec2 uSize;
uniform vec2 uScatter;
varying vec2 vUv;
varying float vFade;
varying float vFlash;
// Gravity: every grain drops in from above (uScatter is how high, and how far to the side it may start), falling
// faster and faster, then lands with a flash.
const float FALL = 0.8;
void main() {
  vUv = uv;
  float since = uAssemble - aSeed.w * uSpan;
  float k = clamp(since / FALL, 0.0, 1.0);
  float drop = 1.0 - k * k;
  vec2 corner = (position.xy - aCenter) * uSize;
  vec2 off = vec2(aSeed.x * uScatter.x * 0.1 * drop, ((0.4 + 0.6 * abs(aSeed.y)) * drop) * uScatter.y);
  vec2 p = aCenter * uSize + corner + off;
  vFade = step(0.0, since) * smoothstep(0.0, 0.12, k);
  vFlash = since >= FALL ? max(0.0, 1.0 - (since - FALL) / 0.35) : 0.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p / uSize, position.z, 1.0);
}
`;

// One material for every painted sprite; `uEffect` picks how it lives:
// sway  — leaves (or a scarf) ripple with the wind, more near the top of the sprite;
// water — the falls' own paint flows down inside their shape; they pour in from the top as `uReveal` grows;
// glow  — slow breathing brightness (the sun), hidden wherever the sky's own clouds pass in front (uMask = sky);
// sunlit — clouds lit by a low sun: their edges facing it catch a bright rim, the rest a warm wash, in slow rays;
//          uHover is the sun's strength here (it rises, it flares);
// scarf  — the wanderer's sheet: the free ends of his scarf flap in the wind (uMask is the scarf map, see
//          tools/world/build_scarf.py: red = scarf, green = how far out along it, 0 at his body; uAmp in texels), and
//          his body moves within the frame (uPose: bob, lean, breath, in texels; see Walker.pose). Only the scarf's
//          ends flap; every offset is whole texels and steps at a drawn frame rate, so the pixels never shimmer.
// Everything reads the one wind (wind.ts). `uGrass` adds the wind's waves rolling over the green of a land.
const spriteFragment = /* glsl */ `
uniform sampler2D map;
uniform float uTime;
uniform int uEffect;
uniform float uAmp;
uniform float uHover;
uniform float uOpacity;
uniform float uBright;
uniform float uReveal;
uniform vec2 uTexel;
uniform vec2 uUvOffset;
uniform vec2 uUvScale;
uniform sampler2D uMask;
uniform float uUseMask;
uniform vec4 uMaskRect;
uniform vec2 uSunUv;
uniform vec2 uSize;
uniform float uSunReach;
uniform float uSunPower;
uniform float uBillow;
uniform float uBillowBelow;
uniform float uDrift;
uniform float uWind;
uniform float uWindTravel;
uniform float uWindTime;
uniform float uGrass;
uniform vec3 uPose;
// How the place he stands in lights him (the wanderer only): a tint over him, a light from below (rgb, strength), a
// white flash (lightning), a shiver (cold, in texels) and a heat shimmer (texels).
uniform vec3 uTint;
uniform vec4 uUnder;
uniform float uFlashC;
uniform float uShiver;
uniform float uHaze;
uniform vec3 uRise;
varying vec2 vUv;
varying float vFade;
varying float vFlash;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}

// Slowly curling flow (noise warped by noise): pushes the UVs a few texels so cloud billows roll and swell.
vec2 billow(vec2 uv) {
  vec2 p = uv * uSize / 110.0;
  float t = uTime * 0.14;
  vec2 q = vec2(vnoise(p + vec2(t, 0.0)), vnoise(p + vec2(5.2, 1.3) - vec2(0.0, t)));
  vec2 r = vec2(vnoise(p + 2.4 * q + vec2(1.7, 9.2) + t * 0.8), vnoise(p + 2.4 * q + vec2(8.3, 2.8) - t * 0.6));
  return r * 2.0 - 1.0;
}

// The painted sky is orange-red where it is open sky and pink-lavender where it is cloud: blue against red tells them apart.
float cloudness(vec4 c) {
  return smoothstep(0.3, 0.45, c.b / max(c.r, 0.01));
}

void main() {
  vec2 uv = uUvOffset + vUv * uUvScale;
  vec2 at = uv;
  if (uBillow > 0.0) {
    // Only below uBillowBelow (UV y), fading in, so the sky's open air stays still: there the clouds drift sideways
    // (uDrift, UV per second; the texture mirrors at its edges) and roll and swell as they go.
    float region = smoothstep(uBillowBelow, uBillowBelow - 0.06, uv.y);
    uv.x -= uWindTravel * uDrift * region;
    uv += billow(uv) * uBillow * region * uTexel;
  }
  if (uEffect == 1) {
    float wind = (0.45 + uWind * 0.65) * (1.0 + uHover * 1.5);
    if (uUseMask > 0.5) {
      // Leaves only: each small patch flutters on its own, faster in a gust, and the crown leans with the wind (a
      // gust rolls across it from the windward side); trunk and branches (mask 0) never move.
      float leaf = texture2D(uMask, vUv).r;
      vec2 cell = floor(vUv * vec2(70.0, 34.0));
      float phase = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453) * 6.283;
      float flutter = uWindTime * (2.0 + uWind * 0.9);
      float lean = max(0.0, uWind - 0.7) * (0.75 + 0.25 * sin(uWindTime * 1.3 - vUv.x * 5.0));
      uv.x += (sin(flutter * 1.3 + phase) * wind - lean * 0.9) * uAmp * leaf * uTexel.x;
      uv.y += cos(flutter + phase * 1.3) * uAmp * 0.6 * wind * leaf * uTexel.y;
    } else {
      float weight = smoothstep(0.3, 0.95, uv.y);
      uv.x += (sin(uTime * 1.3 + uv.y * 14.0 + uv.x * 7.0) + 0.6 * sin(uTime * 2.1 + uv.x * 23.0)) * uAmp * wind * weight * uTexel.x;
      uv.y += sin(uTime * 1.7 + uv.x * 17.0) * uAmp * 0.6 * wind * weight * uTexel.y;
    }
  }
  vec4 c = texture2D(map, uv);
  if (uEffect == 2) {
    // The falls move in their own paint: inside the water's painted shape the texture slides down, two copies half
    // a cycle apart crossfading so it never jumps, each 3-texel column on its own phase so they don't move in step.
    float speed = 1.0 + uHover * 1.5;
    float period = 20.0 * uTexel.y;
    float jit = hash(vec2(floor(uv.x * uSize.x / 3.0), 7.0));
    float p1 = fract(uTime * 0.85 * speed + jit);
    float p2 = fract(p1 + 0.5);
    vec4 a1 = texture2D(map, uv + vec2(0.0, p1 * period));
    vec4 a2 = texture2D(map, uv + vec2(0.0, p2 * period));
    vec4 moved = mix(a2, a1, 1.0 - abs(p1 * 2.0 - 1.0));
    c.rgb = mix(c.rgb, moved.rgb, step(0.5, c.a) * step(0.5, moved.a));
    // Pours in from the lip: every 3-texel column has its own ragged head, bright where the water is new,
    // with a few drops falling just ahead of it.
    vec2 cell = floor(uv * uSize / 3.0);
    float depth = 1.0 - uv.y;
    float head = uReveal * 1.35 - hash(vec2(cell.x, 3.0)) * 0.35;
    float drop = step(hash(cell), 0.2) * step(depth, head + 0.07);
    float poured = step(depth, head);
    c.rgb = mix(c.rgb, vec3(0.94, 0.98, 1.0), smoothstep(0.06, 0.0, head - depth) * 0.6 * poured);
    c.a *= max(poured, drop);
  }
  if (uEffect == 5) {
    vec2 lo = uUvOffset + uTexel * 0.5;
    vec2 hi = uUvOffset + uUvScale - uTexel * 0.5;
    // Height within this frame of the sheet: 0 at his feet, 1 at the top of his hat.
    float v = (uv.y - uUvOffset.y) / uUvScale.y;
    // His body: above the knees it rises and falls as one (the legs take the bend), leans from the ankles up, and
    // breathing lifts the chest, shoulders and head.
    float body = uPose.x * smoothstep(0.06, 0.42, v) + uPose.z * smoothstep(0.42, 0.62, v);
    float lean = uPose.y * clamp((v - 0.03) / 0.9, 0.0, 1.0);
    // Shivering: the upper body a pixel this way and that, fast. Heat: rows wavering sideways, as through hot air.
    float tw = floor(uWindTime * 18.0);
    lean += uShiver * smoothstep(0.3, 0.6, v) * (step(0.5, fract(tw * 0.5)) * 2.0 - 1.0);
    lean += floor(sin(v * 38.0 + uWindTime * 9.0) * uHaze + 0.5);
    uv = clamp(uv - floor(vec2(lean, body) + 0.5) * uTexel, lo, hi);
    vec4 here = texture2D(uMask, uv);
    if (here.g > 0.0) {
      // Only the free ends move: past the middle of the scarf's free part they rise and fall together, a whole
      // pixel at a time (the knot and the cloth on his body stay put). The very tips lag a little, so the ends
      // flick rather than slide. Stepped at 12 drawings a second.
      float along = here.g;
      float tip = smoothstep(0.5, 0.95, along);
      float tq = floor(uWindTime * 12.0) / 12.0;
      float wave = sin(tq * (6.5 + uWind * 3.0) - along * 1.4);
      float dy = floor(uAmp * tip * wave + max(0.0, uWind - 1.0) * 0.8 * tip + 0.5);
      vec2 from = clamp(uv - vec2(0.0, dy) * uTexel, lo, hi);
      c = texture2D(map, uv);
      if (texture2D(uMask, from).r > 0.5) c = texture2D(map, from);
      // Where the end has lifted off, it leaves sky behind; nowhere else is the scarf ever cut.
      else if (here.r > 0.5 && tip > 0.5) c = vec4(0.0);
    } else {
      c = texture2D(map, uv);
    }
  }
  if (uEffect == 3) {
    c.rgb *= 1.0 + 0.1 * sin(uTime * 1.4) + uHover * 0.3;
    if (uUseMask > 0.5) {
      // Hidden behind the sky's clouds, drifting as they do.
      vec2 m = uMaskRect.xy + vUv * uMaskRect.zw;
      m.x -= uWindTravel * uDrift * smoothstep(uBillowBelow, uBillowBelow - 0.06, m.y);
      c.a *= 1.0 - cloudness(texture2D(uMask, m));
    }
  }
  if (uEffect == 4) {
    vec2 toSun = (uSunUv - at) * uSize;
    // Light spreads further along the horizon than up and down.
    float fall = exp(-length(toSun * vec2(0.55, 1.0)) / uSunReach);
    vec4 n = texture2D(map, uv + normalize(toSun) * uTexel * 2.5);
    float cloud = cloudness(c) * c.a;
    float rim = cloud * (1.0 - cloudness(n) * n.a);
    float lum = dot(c.rgb, vec3(0.299, 0.587, 0.114));
    float body = cloud * smoothstep(0.35, 0.85, lum);
    float angle = atan(toSun.y, toSun.x);
    float rays = 0.72 + 0.28 * sin(angle * 23.0 + uTime * 0.21) * sin(angle * 9.0 - uTime * 0.13);
    float breathe = 0.88 + 0.12 * sin(uTime * 0.7);
    c.rgb += vec3(1.0, 0.7, 0.36) * fall * rays * breathe * (body * 0.4 + rim * 1.3) * uSunPower * uHover;
  }
  if (uGrass > 0.0 && c.a > 0.5) {
    // Wind over grass: bands of brighter, paler green roll across in the wind's direction, broken up by noise,
    // stronger in a gust. Measured in the quad's own UVs, so a mirrored land still feels the wind blow the same way.
    float green = smoothstep(0.015, 0.09, c.g - max(c.r, c.b));
    if (green > 0.0) {
      vec2 p = vUv * uSize;
      float n = vnoise(p / 85.0 + vec2(0.0, uWindTime * 0.06));
      float s = p.x / 240.0 + p.y / 700.0 - uWindTravel * 0.5 + n * 1.4;
      float band = pow(0.5 + 0.5 * sin(s * 6.2832), 6.0);
      float k = green * band * (0.35 + 0.65 * clamp(uWind - 0.5, 0.0, 1.0)) * uGrass;
      c.rgb = mix(c.rgb, c.rgb * vec3(1.16, 1.2, 1.02) + vec3(0.035, 0.045, 0.0), k);
    }
  }
  if (uEffect == 4 && (uRise.x < 1.0 || uRise.y < 1.0)) {
    // The opening (genesis.tsx): the sun's light spreads out across the dark from the sun (uRise.x), its front
    // burning bright as it passes, and then the clouds condense out of it cell by cell, from the left and right edges
    // in (uRise.y). uRise.z = 1 counts the whole sprite as cloud.
    vec2 cell = floor(at * uSize / 3.0);
    float n = hash(cell);
    float d = length((at - uSunUv) * uSize) / max(uSize.x, uSize.y);
    float front = uRise.x * 1.3 - d - n * 0.12;
    float lit = step(0.0, front);
    float cl = max(cloudness(c), uRise.z);
    float side = abs(at.x - 0.5) * 2.0;
    float condensed = step(n * 0.35 + (1.0 - side) * 0.8, uRise.y * 1.15);
    c.a *= lit * mix(1.0, condensed, step(0.5, cl));
    c.rgb = mix(c.rgb, vec3(1.0, 0.88, 0.64), smoothstep(0.09, 0.0, front) * lit * step(uRise.x, 0.999) * 0.7);
  }
  c.rgb *= uBright * uTint;
  if (uUnder.w > 0.0) {
    // Light from below: strongest at his feet, gone by his chest.
    float hv = clamp((uv.y - uUvOffset.y) / uUvScale.y, 0.0, 1.0);
    c.rgb += uUnder.rgb * uUnder.w * pow(1.0 - hv, 2.2) * (0.5 + 0.5 * dot(c.rgb, vec3(0.33)));
  }
  c.rgb = mix(c.rgb, vec3(0.86, 0.9, 1.0), uFlashC * 0.75);
  c.rgb = mix(c.rgb, vec3(1.0, 0.93, 0.74), vFlash * 0.55);
  gl_FragColor = vec4(c.rgb, c.a * uOpacity * vFade);
}
`;

export function spriteMaterial(map: THREE.Texture, effect: Effect = 'none', amp = 0) {
  const image = map.image as { width: number; height: number };
  return new THREE.ShaderMaterial({
    vertexShader: spriteVertex,
    fragmentShader: spriteFragment,
    uniforms: {
      map: { value: map },
      uTime: { value: 0 },
      uEffect: { value: EFFECT[effect] },
      uAmp: { value: amp },
      uHover: { value: 0 },
      uOpacity: { value: 1 },
      uBright: { value: 1 },
      uReveal: { value: 1 },
      uTexel: { value: new THREE.Vector2(1 / image.width, 1 / image.height) },
      // Sub-rectangle of the texture, for sprite sheets.
      uUvOffset: { value: new THREE.Vector2(0, 0) },
      uUvScale: { value: new THREE.Vector2(1, 1) },
      uMask: { value: null },
      uUseMask: { value: 0 },
      // Where uMask is read for this sprite: offset and scale applied to its UVs.
      uMaskRect: { value: new THREE.Vector4(0, 0, 1, 1) },
      // sunlit: the sun in this sprite's UVs (y up), the sprite's size in world px, falloff and strength.
      uSunUv: { value: new THREE.Vector2() },
      uSize: { value: new THREE.Vector2(1, 1) },
      uSunReach: { value: 600 },
      uSunPower: { value: 0 },
      // Curling cloud motion: amplitude in texels, and the UV height below which it applies.
      uBillow: { value: 0 },
      uBillowBelow: { value: 2 },
      uDrift: { value: 0 },
      uGrass: { value: 0 },
      uPose: { value: new THREE.Vector3() },
      uTint: { value: new THREE.Vector3(1, 1, 1) },
      uUnder: { value: new THREE.Vector4(0, 0, 0, 0) },
      uFlashC: { value: 0 },
      uShiver: { value: 0 },
      uHaze: { value: 0 },
      // sunlit: how far the opening has lit the sky and condensed its clouds (see genesis.tsx); whole by default.
      uRise: { value: new THREE.Vector3(1, 1, 0) },
      ...windUniforms,
    },
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
}

// The same sprite material, for a chunked geometry: pieces assemble as `uAssemble` runs (see chunkVertex).
export function chunkMaterial(map: THREE.Texture, size: { w: number; h: number }, effect: Effect = 'none', amp = 0) {
  const m = spriteMaterial(map, effect, amp);
  m.vertexShader = chunkVertex;
  m.uniforms.uSize.value.set(size.w, size.h);
  // Seconds since assembly began (large: already whole), the spread of start times, and how far pieces fly from.
  m.uniforms.uAssemble = { value: 1e4 };
  m.uniforms.uSpan = { value: 1 };
  m.uniforms.uScatter = { value: new THREE.Vector2(300, 400) };
  return m;
}


// Soft additive light: a round glow, optionally with slowly turning rays (the sun) — lanterns use glow only.
const glowFragment = /* glsl */ `
uniform float uTime;
uniform float uIntensity;
uniform float uRays;
uniform vec3 uColor;
varying vec2 vUv;

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float angle = atan(p.y, p.x);
  float rays = pow(max(0.0, sin(angle * 12.0 + uTime * 0.12)), 5.0) + 0.6 * pow(max(0.0, sin(angle * 7.0 - uTime * 0.08)), 7.0);
  rays *= smoothstep(1.0, 0.3, r) * smoothstep(0.18, 0.34, r) * uRays;
  float glow = exp(-r * 3.4) * smoothstep(1.0, 0.6, r);
  float a = clamp((glow + rays * 0.55) * uIntensity, 0.0, 1.0);
  gl_FragColor = vec4(uColor, a);
}
`;

export function glowMaterial(color: THREE.ColorRepresentation, rays: number) {
  return new THREE.ShaderMaterial({
    vertexShader: spriteVertex,
    fragmentShader: glowFragment,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0 },
      uRays: { value: rays },
      uColor: { value: new THREE.Color(color) },
    },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

export type AlphaMap = { width: number; height: number; data: Uint8ClampedArray };

// CPU copy of a sprite's alpha, for pixel-accurate hover and click tests. Reading an image back is slow (it is most
// of the scene's first heavy moment), so each image is read once, however many sprites and pieces share it.
const alphaCache = new WeakMap<object, AlphaMap>();
export function readAlpha(texture: THREE.Texture): AlphaMap {
  const image = texture.image as CanvasImageSource & { width: number; height: number };
  const known = alphaCache.get(image);
  if (known) return known;
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(image, 0, 0);
  const alpha = { width: image.width, height: image.height, data: ctx.getImageData(0, 0, image.width, image.height).data };
  alphaCache.set(image, alpha);
  return alpha;
}

// A small gold arrow that bobs over the wanderer, inviting a click (drawn in sprite space, pixelated by the pass).
const markerFragment = /* glsl */ `
uniform float uOpacity;
varying vec2 vUv;

void main() {
  vec2 p = vUv;
  float halfWidth = (p.y - 0.12) * 0.5;
  float inside = step(0.12, p.y) * step(abs(p.x - 0.5), halfWidth);
  // Gold inside a dark outline on all three sides (the top edge included).
  float edge = step(0.12 + 0.16, p.y) * step(p.y, 0.89) * step(abs(p.x - 0.5), halfWidth - 0.1);
  vec3 color = mix(vec3(0.23, 0.16, 0.36), vec3(1.0, 0.8, 0.3), edge);
  gl_FragColor = vec4(color, inside * uOpacity);
}
`;

export function markerMaterial() {
  return new THREE.ShaderMaterial({
    vertexShader: spriteVertex,
    fragmentShader: markerFragment,
    uniforms: { uOpacity: { value: 0 } },
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
}

// An exhibit's pedestal seen from above at an angle: a stone rim, a turquoise İznik band with white dots, a lapis
// field and a gold eight-pointed star that glows when the exhibit is lit.
const pedestalFragment = /* glsl */ `
uniform float uTime;
uniform float uLit;
uniform float uOpacity;
varying vec2 vUv;

// A low marble drum seen from above and in front: its tiled top, its gold-banded side, and its shadow, so it
// stands up off whatever floor it is set on (the Terraces' carpet shares its colors).
const float TOP = 0.3;   // top face center (uv, -1..1)
const float BASE = -0.3; // bottom rim center
const float RY = 0.45;   // ellipse half height: the floor is seen at a low angle

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float ex = p.x / 0.9;
  vec2 top = vec2(ex, (p.y - TOP) / RY);
  vec2 shade = vec2(p.x / 1.0, (p.y - BASE + 0.12) / (RY * 1.05));
  float rTop = length(top);
  float yRim = sqrt(max(0.0, 1.0 - ex * ex)) * RY; // how far the bottom rim bows down at this x
  bool onSide = abs(ex) <= 1.0 && p.y <= TOP && p.y >= BASE - yRim;
  vec4 col = vec4(0.0);
  // Shadow on the floor.
  if (length(shade) <= 1.0) col = vec4(0.05, 0.03, 0.08, 0.45);
  if (onSide) {
    // Rounded: lit toward the middle, falling off at the sides; a gold band near the top rim.
    float round = sqrt(max(0.0, 1.0 - ex * ex));
    vec3 c = vec3(0.93, 0.87, 0.74) * (0.55 + 0.45 * round);
    float k = (p.y - (BASE - yRim)) / (TOP - BASE); // 0 at the bottom rim, 1 at the top rim
    if (k > 0.62 && k < 0.78) c = mix(vec3(0.62, 0.44, 0.16), vec3(1.0, 0.86, 0.5), round) * mix(1.0, 1.35, uLit);
    if (k < 0.12) c *= 0.7;
    col = vec4(c, 1.0);
  }
  if (rTop <= 1.0) {
    float r = rTop;
    float a = atan(top.y, top.x);
    vec3 c = vec3(0.96, 0.92, 0.82);
    if (r < 0.84) {
      c = vec3(0.17, 0.62, 0.62);
      float dots = step(0.82, abs(sin(a * 8.0))) * step(abs(r - 0.76), 0.035);
      c = mix(c, vec3(0.96, 0.94, 0.86), dots);
    }
    if (r < 0.66) c = vec3(0.17, 0.29, 0.6);
    vec2 q = abs(top);
    vec2 q2 = abs(mat2(0.7071, -0.7071, 0.7071, 0.7071) * top);
    float star = step(max(q.x, q.y), 0.4) + step(max(q2.x, q2.y), 0.4);
    vec3 gold = mix(vec3(0.85, 0.65, 0.25), vec3(1.0, 0.92, 0.62), uLit * (0.6 + 0.4 * sin(uTime * 4.0)));
    if (star > 0.5) c = gold;
    if (r < 0.14) c = mix(vec3(0.75, 0.2, 0.15), vec3(1.0, 0.97, 0.85), uLit);
    // The far rim catches the light; the near rim is the edge the eye reads.
    if (r > 0.92) c = top.y > 0.0 ? vec3(1.0, 0.97, 0.9) : vec3(0.72, 0.62, 0.46);
    col = vec4(c, 1.0);
  }
  if (col.a <= 0.0) discard;
  gl_FragColor = vec4(col.rgb, col.a * uOpacity);
}
`;

export function pedestalMaterial() {
  return new THREE.ShaderMaterial({
    vertexShader: spriteVertex,
    fragmentShader: pedestalFragment,
    uniforms: { uTime: { value: 0 }, uLit: { value: 0 }, uOpacity: { value: 0 } },
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
}
