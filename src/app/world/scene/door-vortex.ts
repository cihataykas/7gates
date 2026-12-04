import * as THREE from 'three';
import { REALM } from './realms.generated';

// The pull of a door into another realm, as particles: motes stream in from all around it, spiralling faster and
// tighter toward its dark middle. `uStrength` (0 faint .. 1 full, more is a torrent) says how hard it is pulling.
// Realm px, like quantum-field: the points are placed by the vertex shader, so they live in a realm's view group.

const vertexShader = /* glsl */ `
attribute vec4 aA; // phase, angle, seed, spare
uniform float uTime;
uniform float uStrength;
uniform float uPx;
uniform vec2 uSize;
uniform vec2 uCenter;
uniform vec2 uRadius;
varying vec3 vColor;
varying float vAlpha;

float hash(float n) { return fract(sin(n) * 43758.5453); }

void main() {
  float seed = aA.z;
  float pace = (0.18 + seed * 0.22) * (0.5 + uStrength * 1.3);
  float life = fract(aA.x - uTime * pace);
  // From well outside the door to its middle, turning faster as it nears.
  float r = 0.15 + pow(life, 0.8) * (1.6 + seed * 1.6);
  float th = aA.y + uTime * 0.35 + (1.0 / r) * 1.4;
  vec2 rp = uCenter + vec2(cos(th), sin(th)) * r * uRadius;
  float inside = smoothstep(0.15, 0.6, r);
  vColor = mix(vec3(0.62, 0.45, 1.0), mix(vec3(0.45, 0.95, 1.0), vec3(1.0, 0.85, 0.5), hash(seed * 7.0)), hash(seed * 3.0));
  vAlpha = clamp(uStrength, 0.0, 1.4) * smoothstep(1.0, 0.75, life) * inside * (0.35 + 0.65 * (1.0 - life));
  vec2 local = vec2(rp.x - uSize.x * 0.5, uSize.y * 0.5 - rp.y);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(local, 0.0, 1.0);
  gl_PointSize = max(1.0, (1.4 + (1.0 - life) * 1.6) * uPx);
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

export function doorVortex(door: { x: number; y: number; h: number }, count = 1600) {
  let s = 7;
  const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const a = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) a.set([rand(), rand() * Math.PI * 2, rand(), 0], i * 4);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute('aA', new THREE.Float32BufferAttribute(a, 4));
  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uTime: { value: 0 },
      uStrength: { value: 0 },
      uPx: { value: 1 },
      uSize: { value: new THREE.Vector2(REALM.width, REALM.height) },
      uCenter: { value: new THREE.Vector2(door.x, door.y) },
      uRadius: { value: new THREE.Vector2(door.h * 0.42, door.h * 0.5) },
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
