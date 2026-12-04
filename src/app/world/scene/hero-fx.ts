import * as THREE from 'three';
import { WANDERER } from './sprites.generated';
import { ROW, type Walker } from './walker';
import { step } from '../audio/sfx';
import { wind } from './wind';

// What the wanderer leaves on the ground: a soft shadow under his feet (smaller and fainter the higher he is) and
// puffs of dust where his feet come down, blown off by the wind. Both live in the same space as his sprite (the
// realm's own: x right, y up, his feet at `feet`), so each realm only says where he is and how he moves.

const DUST = 72;
// The wanderer's scarf map, for the sprite shader's scarf effect (tools/world/build_scarf.py).
export const WANDERER_SCARF_SRC = '/world/sprites/wanderer_scarf.png';

const shadowVertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const shadowFragment = /* glsl */ `
uniform float uOpacity;
varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  // A darker core inside a lighter rim, so the pixel pass breaks it into two stepped rings.
  float a = (smoothstep(1.0, 0.7, r) * 0.55 + smoothstep(0.62, 0.4, r) * 0.45) * uOpacity;
  if (a < 0.02) discard;
  gl_FragColor = vec4(0.09, 0.05, 0.14, a);
}
`;

const dustVertex = /* glsl */ `
attribute float aLife;
attribute float aSize;
uniform float uPx;
varying float vLife;
void main() {
  vLife = aLife;
  gl_PointSize = max(1.0, aSize * uPx * (0.6 + 0.4 * aLife));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const dustFragment = /* glsl */ `
uniform vec4 uColor;
varying float vLife;
void main() {
  if (vLife <= 0.0) discard;
  gl_FragColor = vec4(uColor.rgb, min(uColor.a, vLife * 1.2));
}
`;

// His sprite's material (the scarf effect), set for this frame: which cell of the sheet, the body's pose and how
// hard the scarf flaps.
export function poseHero(m: THREE.ShaderMaterial, w: Walker) {
  m.uniforms.uUvScale.value.set(1 / WANDERER.cols, 0.25);
  m.uniforms.uUvOffset.value.set(w.frame() / WANDERER.cols, 1 - (ROW[w.dir] + 1) * 0.25);
  w.pose(m.uniforms.uPose.value);
  m.uniforms.uAmp.value = w.walking() ? 1.6 : 1.2;
}

// The soft stepped shadow under a wanderer's feet (other travelers' too).
export function shadowMaterial(opacity = 0) {
  return new THREE.ShaderMaterial({
    vertexShader: shadowVertex,
    fragmentShader: shadowFragment,
    uniforms: { uOpacity: { value: opacity } },
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
}

export type HeroFx = ReturnType<typeof heroFx>;

// `color`: what the motes are (dust off the ground by default; his breath in the cold is white).
export function heroFx(color: [number, number, number, number] = [0.92, 0.84, 0.68, 0.85]) {
  const shadowMat = shadowMaterial();
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), shadowMat);
  shadow.frustumCulled = false;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(DUST * 3), 3));
  geo.setAttribute('aLife', new THREE.BufferAttribute(new Float32Array(DUST), 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(DUST).fill(2), 1));
  const dustMat = new THREE.ShaderMaterial({
    vertexShader: dustVertex,
    fragmentShader: dustFragment,
    uniforms: { uPx: { value: 1 }, uColor: { value: new THREE.Vector4(...color) } },
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const dust = new THREE.Points(geo, dustMat);
  dust.frustumCulled = false;

  const vel = new Float32Array(DUST * 2);
  let next = 0;
  let lastFrame = -1;
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const life = geo.getAttribute('aLife') as THREE.BufferAttribute;
  const sizes = geo.getAttribute('aSize') as THREE.BufferAttribute;

  // `count` motes kicked up around (x, y), `scale` his size in the realm's units per art px.
  const puff = (x: number, y: number, count: number, scale: number, spread = 1) => {
    for (let k = 0; k < count; k++) {
      const i = next;
      next = (next + 1) % DUST;
      pos.setXYZ(i, x + (Math.random() - 0.5) * 16 * scale * spread, y + Math.random() * 3 * scale, 0);
      vel[i * 2] = (Math.random() - 0.5) * 30 * scale * spread;
      vel[i * 2 + 1] = (10 + Math.random() * 22) * scale;
      life.setX(i, 0.55 + Math.random() * 0.45);
      sizes.setX(i, (Math.random() < 0.35 ? 3 : 2) * scale);
    }
    pos.needsUpdate = life.needsUpdate = sizes.needsUpdate = true;
  };

  return {
    shadow,
    dust,
    puff,
    // Every frame. `feet` is where he stands, `lift` how far above that ground he is (falling, dropping in), both in
    // realm units; `frame` is his walk frame (feet come down on 0 and 2); `order` is his sprite's render order;
    // `px` is how many target pixels one realm unit covers.
    update(o: {
      feet: { x: number; y: number };
      lift: number;
      scale: number;
      width: number;
      visible: boolean;
      walking: boolean;
      frame: number;
      order: number;
      px: number;
      dt: number;
    }) {
      const high = Math.min(1, o.lift / (160 * o.scale));
      shadow.visible = o.visible;
      shadow.position.set(o.feet.x, o.feet.y + 1 * o.scale, 0);
      shadow.scale.set(o.width * 0.5 * (1 - high * 0.5), 11 * o.scale * (1 - high * 0.5), 1);
      shadow.renderOrder = o.order - 0.000005;
      shadowMat.uniforms.uOpacity.value = 0.42 * (1 - high * 0.75);

      if (o.visible && o.walking && o.frame !== lastFrame && (o.frame === 0 || o.frame === 2)) {
        puff(o.feet.x, o.feet.y, 3, o.scale);
        step();
      }
      lastFrame = o.walking ? o.frame : -1;

      // The motes rise a little, slow, and are carried off with the wind.
      const blow = wind.strength * 26 * o.scale;
      let alive = false;
      for (let i = 0; i < DUST; i++) {
        const l = life.getX(i);
        if (l <= 0) continue;
        alive = true;
        life.setX(i, l - o.dt * 1.1);
        vel[i * 2] += (blow - vel[i * 2]) * Math.min(1, o.dt * 1.6);
        vel[i * 2 + 1] *= 1 - Math.min(1, o.dt * 2.2);
        pos.setXYZ(i, pos.getX(i) + vel[i * 2] * o.dt, pos.getY(i) + vel[i * 2 + 1] * o.dt, 0);
      }
      if (alive) pos.needsUpdate = life.needsUpdate = true;
      dust.renderOrder = o.order + 0.000005;
      dustMat.uniforms.uPx.value = o.px;
    },
    dispose() {
      shadow.geometry.dispose();
      shadowMat.dispose();
      geo.dispose();
      dustMat.dispose();
    },
  };
}
