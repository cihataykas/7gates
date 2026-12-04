import * as THREE from 'three';
import { REALM } from './realms.generated';

// The quantum plane made of particles, all of it: a floor of atoms receding to the horizon, rippling out from the
// sage; a sky of motes, thick near the horizon; and above the sage an atom, its electrons racing round three tilted
// orbits around a jittering nucleus; and the way home, a vortex of motes the colors of the sunset sky it leads to,
// spiralling in inside a rippling ring of gold, throwing off sparks. One Points object; each point knows which of these it belongs to (`aKind`)
// and the numbers it needs (`aA`), and the vertex shader places it every frame.

export type FieldOptions = {
  horizon: number; // share of the realm height, from the bottom
  sage: { x: number; y: number }; // realm px, his feet
  atom: { x: number; y: number }; // realm px, the nucleus
  portal: { x: number; y: number; rx: number; ry: number }; // realm px, the ring home
  sky: THREE.Texture; // what the portal shows: the sky world
};

const FLOOR = 0;
const SKY = 1;
const ORBIT = 2;
const NUCLEUS = 3;
const PORTAL = 4;
// The portal's motes: the swirl inside, the ring, the sparks off it.
const SWIRL = 0;
const RIM = 1;
const SPARK = 2;
const PORTAL_COUNT: Record<number, number> = { [SWIRL]: 2600, [RIM]: 900, [SPARK]: 260 };

// Three orbits (semi-major axis in realm px; the minor is a fifth of it), tilted, with this many points each.
const ORBITS = [
  { tilt: 0, a: 270, n: 520 },
  { tilt: 0.62, a: 250, n: 480 },
  { tilt: -0.62, a: 250, n: 480 },
];

const vertexShader = /* glsl */ `
attribute float aKind;
attribute vec4 aA;
uniform float uTime;
uniform float uOpen;
uniform float uPx;
uniform vec2 uSize;
uniform float uHorizonY;
uniform float uF;
uniform float uSageZ;
uniform vec2 uAtom;
uniform vec3 uTilt;
uniform vec4 uPortal;
uniform float uPortalHover;
uniform sampler2D uSky;
uniform float uArrive;
uniform vec2 uFocus;
varying vec3 vColor;
varying float vAlpha;

float hash(float n) { return fract(sin(n) * 43758.5453); }

void main() {
  vec2 rp = vec2(-9999.0);
  float size = 1.0;
  vec3 col = vec3(0.0);
  float alpha = 0.0;
  float seed = aA.z;
  // Uncertainty: now and then a point is simply not where it was.
  float blink = step(0.985, fract(seed * 91.7 + uTime * (0.2 + seed * 0.5)));

  if (aKind < 0.5) {
    // Floor: a lattice of atoms on a plane seen from 1 unit up; z is depth, x across.
    float X = aA.x;
    float Z = aA.y;
    float d = length(vec2(X, Z - uSageZ));
    float wave = sin(d * 4.2 - uTime * 2.2) * exp(-d * 0.22);
    float crest = max(0.0, wave);
    float h = wave * (0.03 + 0.07 * uOpen) + sin(uTime * (2.0 + seed * 5.0) + seed * 40.0) * 0.006;
    rp = vec2(uSize.x * 0.5 + uF * X / Z, uHorizonY + uF * (1.0 - h) / Z);
    size = 7.0 / Z + 1.4 + crest * 2.0 * uOpen;
    float fade = exp(-Z * 0.11);
    col = mix(vec3(0.32, 0.22, 0.8), vec3(0.4, 0.92, 1.0), crest * (0.5 + 0.5 * uOpen));
    alpha = fade * (0.42 + 0.58 * crest * (0.4 + 0.6 * uOpen)) * (1.0 - blink);
  } else if (aKind < 1.5) {
    // Sky: motes drifting slowly at their depth, twinkling.
    float depth = aA.w;
    rp = aA.xy + vec2(sin(uTime * 0.05 + seed * 6.0) * 8.0, cos(uTime * 0.04 + seed * 9.0) * 3.0) * depth;
    size = 1.1 + depth * 2.4;
    float tw = 0.55 + 0.45 * sin(uTime * (0.7 + seed * 2.5) + seed * 30.0);
    col = mix(vec3(0.55, 0.45, 1.0), vec3(0.85, 0.92, 1.0), hash(seed * 13.0));
    alpha = (0.25 + 0.6 * depth) * tw * smoothstep(-40.0, 60.0, rp.y) * (1.0 - blink);
  } else if (aKind < 2.5) {
    // Orbit: the points sit on a tilted ellipse; a bright electron runs round it, trailing light.
    float ring = aA.x;
    float th = aA.y;
    float tilt = ring < 0.5 ? uTilt.x : ring < 1.5 ? uTilt.y : uTilt.z;
    float a = aA.w;
    float b = a * 0.2;
    vec2 e = vec2(cos(th) * a, sin(th) * b);
    vec2 r = vec2(e.x * cos(tilt) - e.y * sin(tilt), e.x * sin(tilt) + e.y * cos(tilt));
    rp = uAtom + r + vec2(hash(seed) - 0.5, hash(seed + 1.0) - 0.5) * 6.0;
    float speed = 0.9 + ring * 0.23;
    float lead = mod(uTime * speed + ring * 2.1 - th, 6.2831853);
    float trail = exp(-lead * 2.2);
    float behind = sin(th) < 0.0 ? 0.55 : 1.0;
    size = 1.4 + trail * 3.0;
    col = mix(vec3(0.42, 0.3, 0.95), vec3(0.75, 1.0, 1.0), trail);
    alpha = (0.22 + 0.78 * trail) * behind * (0.55 + 0.45 * uOpen);
  } else if (aKind < 3.5) {
    // Nucleus: a knot of points that never sit still.
    float k = uTime * (6.0 + seed * 9.0);
    rp = uAtom + aA.xy + vec2(sin(k + seed * 20.0), cos(k * 1.3 + seed * 11.0)) * 3.0;
    size = 2.0 + seed * 2.0;
    col = mix(vec3(1.0, 0.85, 0.45), vec3(1.0, 0.98, 0.9), hash(seed * 7.0));
    alpha = 0.8 * (0.6 + 0.4 * uOpen);
  } else {
    // Portal. aA: role, phase, seed, angle.
    float role = aA.x;
    float th0 = aA.w;
    vec2 c = uPortal.xy;
    vec2 R = uPortal.zw;
    float lit = 1.0 + 0.45 * uPortalHover;
    if (role < 0.5) {
      // The swirl: motes spiral in, faster and tighter toward the middle, and are born again at the ring.
      float life = fract(aA.y - uTime * (0.13 + seed * 0.09) * lit);
      float r = pow(life, 0.75);
      float th = th0 - uTime * 0.5 - (1.0 - r) * 5.5;
      vec2 q = vec2(cos(th), sin(th)) * r;
      rp = c + q * R;
      // The sky world shows through, turning with the swirl.
      vec3 sky = texture2D(uSky, vec2(0.38, 0.5) + q * vec2(0.16, 0.25)).rgb;
      col = mix(vec3(0.5, 0.34, 1.0), sky * 1.25, smoothstep(1.0, 0.45, r));
      size = 1.5 + (1.0 - r) * 1.6;
      alpha = 0.6 * smoothstep(0.0, 0.1, life) * smoothstep(1.0, 0.86, life) * lit;
    } else if (role < 1.5) {
      // The ring: gold running into violet, rippling as it turns.
      float th = th0 + uTime * 0.4;
      float wob = 1.0 + 0.035 * sin(th * 9.0 + uTime * 1.7) + 0.02 * sin(th * 23.0 - uTime * 2.3) + (hash(seed) - 0.5) * 0.07;
      rp = c + vec2(cos(th), sin(th)) * R * wob;
      float glint = pow(0.5 + 0.5 * sin(th * 3.0 - uTime * 2.1), 6.0);
      col = mix(vec3(1.0, 0.8, 0.38), vec3(0.66, 0.48, 1.0), 0.5 + 0.5 * sin(th * 2.0 + uTime * 0.8));
      col = mix(col, vec3(1.0, 0.98, 0.9), glint * 0.7);
      size = 1.8 + glint * 1.8;
      alpha = (0.55 + 0.45 * glint) * lit;
    } else {
      // Sparks: flung off the ring, curling with it as they fade.
      float life = fract(aA.y + uTime * (0.35 + seed * 0.5));
      float th = th0 + uTime * 0.4 + life * 0.5;
      rp = c + vec2(cos(th), sin(th)) * R * (1.04 + life * (0.25 + seed * 0.3));
      col = mix(vec3(1.0, 0.88, 0.55), vec3(0.75, 0.6, 1.0), hash(seed * 5.0));
      size = 1.6;
      alpha = (1.0 - life) * 0.9 * lit;
    }
    alpha *= 1.0 - blink * 0.6;
  }

  // Coming in through the gate the realm unfolds out of it: each point flies out from the gate to its place, the
  // near ones first, the far ones last, so the world assembles around the light as the view rushes in.
  if (uArrive < 1.0) {
    float dist = min(length(rp - uFocus) / uSize.y, 1.1);
    float k = clamp((uArrive - dist * 0.4 - hash(seed * 17.3) * 0.12) / 0.42, 0.0, 1.0);
    float e = 1.0 - pow(1.0 - k, 3.0);
    rp = mix(uFocus, rp, e);
    alpha *= smoothstep(0.0, 0.35, k);
    size *= 1.0 + (1.0 - k) * 1.5;
  }

  vColor = col;
  vAlpha = alpha;
  vec2 local = vec2(rp.x - uSize.x * 0.5, uSize.y * 0.5 - rp.y);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(local, 0.0, 1.0);
  gl_PointSize = max(1.0, size * uPx);
}
`;

const fragmentShader = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  if (vAlpha < 0.02) discard;
  gl_FragColor = vec4(vColor * vAlpha, 1.0);
}
`;

export function quantumField({ horizon, sage, atom, portal, sky }: FieldOptions) {
  const W = REALM.width;
  const H = REALM.height;
  const horizonY = H * (1 - horizon);
  // Focal length: the nearest row (z = 1) lies just below the bottom edge.
  const F = H + 50 - horizonY;
  const sageZ = F / Math.max(1, sage.y - horizonY);

  const kind: number[] = [];
  const A: number[] = [];
  let seed = 1;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const push = (k: number, a: number, b: number, c: number, d: number) => {
    kind.push(k);
    A.push(a, b, c, d);
  };

  // Floor rows from z = 1 out to 18, spaced so each row is about as dense across the screen as the last.
  for (let z = 1; z < 18; z *= 1.038) {
    const step = (11 / F) * z;
    const half = ((W / 2 + 90) / F) * z;
    for (let x = -half; x <= half; x += step) push(FLOOR, x + (rand() - 0.5) * step * 0.8, z * (1 + (rand() - 0.5) * 0.03), rand(), 0);
  }
  // Sky: thicker toward the horizon.
  for (let i = 0; i < 4200; i++) {
    const y = horizonY + 14 - Math.pow(rand(), 1.7) * (horizonY + 80);
    push(SKY, -60 + rand() * (W + 120), y, rand(), Math.pow(rand(), 2));
  }
  ORBITS.forEach((o, ring) => {
    for (let i = 0; i < o.n; i++) push(ORBIT, ring, (i / o.n) * Math.PI * 2, rand(), o.a);
  });
  for (let i = 0; i < 160; i++) {
    const r = Math.sqrt(rand()) * 15;
    const a = rand() * Math.PI * 2;
    push(NUCLEUS, Math.cos(a) * r, Math.sin(a) * r * 0.9, rand(), 0);
  }

  for (const role of [SWIRL, RIM, SPARK]) {
    for (let i = 0; i < PORTAL_COUNT[role]; i++) push(PORTAL, role, rand(), rand(), rand() * Math.PI * 2);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(kind.length * 3), 3));
  geometry.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 1));
  geometry.setAttribute('aA', new THREE.Float32BufferAttribute(A, 4));

  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uTime: { value: 0 },
      uOpen: { value: 1 },
      uPx: { value: 1 },
      uSize: { value: new THREE.Vector2(W, H) },
      uHorizonY: { value: horizonY },
      uF: { value: F },
      uSageZ: { value: sageZ },
      uAtom: { value: new THREE.Vector2(atom.x, atom.y) },
      uTilt: { value: new THREE.Vector3(...ORBITS.map((o) => o.tilt)) },
      uPortal: { value: new THREE.Vector4(portal.x, portal.y, portal.rx, portal.ry) },
      uPortalHover: { value: 0 },
      uSky: { value: sky },
      uArrive: { value: 1 },
      uFocus: { value: new THREE.Vector2(portal.x, portal.y) },
    },
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthTest: false,
    depthWrite: false,
  });

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  return { points, material, dispose: () => (geometry.dispose(), material.dispose()) };
}
