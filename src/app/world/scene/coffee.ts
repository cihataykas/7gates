import * as THREE from 'three';
import * as sfx from '../audio/sfx';
import { COFFEE } from './coffee.generated';
import { ROW, type Walker } from './walker';
import { wind } from './wind';

// A coffee from the city's café: he carries it in his free hand wherever he goes (out of the café, through the gates,
// across the islands), steaming, and now and then, standing still, stops to take a sip (facing us), until after a
// minute and a half or so it is gone and he is himself again. It is drawn from wanderer_coffee.webp, the walk sheet
// again with the cup in his hand and a fifth row, the sip (tools/world/build_coffee.py).

const SIPS = 6;
// Seconds: to the first sip, between sips (a range), a sip (raise, drink, lower).
const FIRST = 6;
const EVERY = [11, 16];
const SIP = { raise: 0.45, drink: 1.5, lower: 1.3 };
const SIP_LEN = SIP.raise + SIP.drink + SIP.lower;

const now = () => performance.now() / 1000;
// Kept outside any realm, so it outlasts them all.
const cup = { since: -1, sips: 0, next: 0, sipAt: -1 };

// The barista hands him a coffee (a new one if he still had one).
export function takeCoffee() {
  const t = now();
  cup.since = t;
  cup.sips = 0;
  cup.next = t + FIRST;
  cup.sipAt = -1;
}

export const hasCoffee = () => cup.since >= 0;
// What the others see of it: 0 none, 1 in his hand, 2 at his lips.
export const coffeeNow = () => (cup.since < 0 ? 0 : cup.sipAt >= 0 && now() - cup.sipAt > SIP.raise * 0.5 && now() - cup.sipAt < SIP_LEN - SIP.lower * 0.5 ? 2 : 1);

// Where the top of the cup is in each cell (from build_coffee.py); where it was out of sight, the nearest one seen.
const CUPS = COFFEE.cups.map((row) =>
  row.map((at, c) => {
    if (at.length) return at;
    for (let d = 1; d < row.length; d++) {
      const near = row[c - d]?.length ? row[c - d] : row[c + d]?.length ? row[c + d] : null;
      if (near) return near;
    }
    return [0, 90];
  }),
);

export type CoffeeLook = { cup: THREE.Texture; mask: THREE.Texture };

// Every frame, after poseHero: if he has a coffee, his sprite is the coffee sheet's cell for this frame (a sip's, if
// he is sipping), else his own. Returns where the cup's top is (sprite px: across from his middle, up from his feet)
// and how hot it still is (0..1), or null.
export function holdCoffee(m: THREE.ShaderMaterial, w: Walker, own: CoffeeLook, look: CoffeeLook) {
  const t = now();
  const u = m.uniforms;
  const has = hasCoffee();
  const tex = has ? look : own;
  if (u.map.value !== tex.cup) {
    u.map.value = tex.cup;
    u.uMask.value = tex.mask;
    const img = tex.cup.image as { width: number; height: number };
    u.uTexel.value.set(1 / img.width, 1 / img.height);
  }
  if (!has) return null;
  const walking = w.walking();
  // Walking off cuts a sip short (it does not count); standing still when one is due, he drinks.
  if (cup.sipAt >= 0 && walking) {
    cup.sipAt = -1;
    cup.next = t + 3;
  }
  if (cup.sipAt < 0 && !walking && !w.sitting && t >= cup.next) {
    cup.sipAt = t;
    window.setTimeout(sfx.sip, SIP.raise * 1000);
  }
  let row = ROW[w.dir];
  let col = w.frame();
  if (cup.sipAt >= 0) {
    const s = t - cup.sipAt;
    row = 4;
    col = s < SIP.raise ? 1 : s < SIP.raise + SIP.drink ? 2 : s < SIP.raise + SIP.drink + 0.35 ? 1 : 3;
    if (s >= SIP_LEN) {
      cup.sipAt = -1;
      cup.sips += 1;
      cup.next = t + EVERY[0] + Math.random() * (EVERY[1] - EVERY[0]);
      // The last of it: the cup is put away.
      if (cup.sips >= SIPS) {
        cup.since = -1;
        sfx.cup(0);
        return null;
      }
    }
  }
  u.uUvScale.value.set(1 / COFFEE.cols, 1 / COFFEE.rows);
  u.uUvOffset.value.set(col / COFFEE.cols, 1 - (row + 1) / COFFEE.rows);
  const at = CUPS[row][col];
  return { x: at[0], y: at[1], hot: 1 - (cup.sips / SIPS) * 0.7, sipping: cup.sipAt >= 0 && row === 4 && col === 2 };
}

const MAX = 90;
const steamVertex = /* glsl */ `
attribute float aLife;
attribute float aSize;
uniform float uPx;
varying float vLife;
void main() {
  vLife = aLife;
  gl_PointSize = max(1.0, aSize * uPx * (1.6 - 0.8 * aLife));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const steamFragment = /* glsl */ `
varying float vLife;
void main() {
  if (vLife <= 0.0) discard;
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = dot(p, p);
  if (r > 1.0) discard;
  // Thin at first, at its fullest a moment later, then it thins out into the air.
  float a = smoothstep(0.0, 0.35, vLife) * smoothstep(1.0, 0.8, vLife) * 0.55 * (1.0 - r * 0.5);
  gl_FragColor = vec4(0.97, 0.96, 0.94, a);
}
`;

// The steam off his cup: wisps that curl up and drift off with the wind, fewer as it cools.
export function coffeeSteam() {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX * 3), 3));
  geo.setAttribute('aLife', new THREE.BufferAttribute(new Float32Array(MAX), 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(MAX).fill(2), 1));
  const mat = new THREE.ShaderMaterial({
    vertexShader: steamVertex,
    fragmentShader: steamFragment,
    uniforms: { uPx: { value: 1 } },
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const life = geo.getAttribute('aLife') as THREE.BufferAttribute;
  const size = geo.getAttribute('aSize') as THREE.BufferAttribute;
  const born = new Float32Array(MAX);
  const phase = new Float32Array(MAX);
  let next = 0;
  let owed = 0;
  let clock = 0;
  return {
    points,
    // `at`: the cup's top (realm-local, y up), or null; `k` his size; `order` his sprite's render order; `px` target
    // pixels per realm unit.
    update(at: { x: number; y: number; hot: number; sipping: boolean } | null, k: number, order: number, px: number, dt: number) {
      clock += dt;
      if (at && !at.sipping) {
        owed += dt * 24 * at.hot;
        while (owed >= 1) {
          owed -= 1;
          const i = next;
          next = (next + 1) % MAX;
          pos.setXYZ(i, at.x + (Math.random() - 0.5) * 6 * k, at.y + Math.random() * 1.5 * k, 0);
          life.setX(i, 1);
          size.setX(i, (0.9 + Math.random() * 0.9) * k);
          born[i] = at.x;
          phase[i] = Math.random() * Math.PI * 2;
        }
      }
      let alive = false;
      const blow = wind.strength * 3 * k;
      for (let i = 0; i < MAX; i++) {
        const l = life.getX(i);
        if (l <= 0) continue;
        alive = true;
        const nl = l - dt / 1.5;
        life.setX(i, nl);
        const up = 1 - nl;
        // Rising, slowing as it goes; curling side to side more the higher it gets.
        const curl = Math.sin(clock * 2.2 + phase[i] + up * 5) * 2.5 * k * up;
        pos.setXYZ(i, born[i] + curl + blow * up, pos.getY(i) + (10 - up * 5) * k * dt, 0);
        born[i] += blow * dt * 0.3;
      }
      if (alive) pos.needsUpdate = life.needsUpdate = size.needsUpdate = true;
      points.visible = alive;
      points.renderOrder = order + 0.000008;
      mat.uniforms.uPx.value = px;
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}
