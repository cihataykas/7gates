'use client';

import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { renderScale } from '../../particles/engine/render-scale';
import { liveShape } from '../../particles/engine/live-shape';
import { shapeOffset } from '../../particles/engine/shape-offset';
import * as sfx from '../audio/sfx';
import { doorVortex } from './door-vortex';
import { morphPoints, orbPoints } from './light';
import { glowMaterial } from './materials';
import { fitScale } from './realm-common';
import { useRealm } from './realm-store';
import { REALM } from './realms.generated';

// The opening: the page starts pitch dark. A single pixel of light fades in at the middle; clicking (tap, Space)
// charges it, like an unseen bar: each click adds a little and it keeps draining, faster the fuller it is, so only
// quick, steady clicking fills it, and left alone it sinks back to nothing. Everything about the light (its size,
// brightness, rays, the dark streaming into it, the shaking) follows the charge. Full, it draws in on itself for an instant and bursts: a flash, a ragged shock ring, and its
// matter flung out across the dark, cooling from white through gold to violet as it goes.
// Then the dark holds for a moment, only cold embers drifting, seen from close up. Gravity takes them: they wheel
// into a flat disc around where the sun will be, falling in faster and faster and heating from violet through red
// and orange to white. Squeezed into a small ball, it goes still and dim for a breath, and ignites: a flash and a
// shock ring from it, and the sun's light runs out across the sky. All the while the view pulls back from the
// close-up to the whole world. From there the sky world takes over (living-miniature): the blast throws the rest of
// the matter to the sides, it streams in from left and right into the clouds, then on into the islands, and the
// last of it comes down and becomes the wanderer.
//
// It plays on every visit, once the visitor has given a name (name-prompt.tsx). Escape jumps past it, and with
// reduced motion there is none.

export type GenesisMode = 'off' | 'name' | 'wait' | 'run';

export const genesis = {
  // 'name': dark, asking the visitor's name; 'wait': dark, the light charging; 'run': after the bang (or skipped);
  // 'off': none this visit.
  mode: 'off' as GenesisMode,
  // performance.now() seconds of the bang.
  bangAt: 0,
  charge: 0,
  // When the light first showed and when it was last fed (performance seconds), for the prompt.
  litAt: 0,
  clickAt: 0,
  // Where the sun will be on screen (CSS px from the middle, y up, unzoomed) and its radius; the sky world keeps
  // these current.
  sunAt: { x: 0, y: 0 },
  sunR: 30,
  // The world has finished making itself (the wanderer stands there): the page's frame and links come in.
  done: false,
};

const now = () => performance.now() / 1000;

// Every time the page opens (the scene mounts): back to the dark.
function resetGenesis() {
  // It always starts by asking the visitor's name (see begin).
  genesis.mode = 'name';
  genesis.charge = 0;
  genesis.bangAt = 0;
  genesis.litAt = 0;
  genesis.clickAt = 0;
  genesis.done = false;
}
if (typeof window !== 'undefined') resetGenesis();

// Seconds since the bang; while still waiting, null.
export function genesisSince(): number | null {
  return genesis.mode === 'run' ? now() - genesis.bangAt : null;
}

export const GENESIS = {
  appear: 0.9, // the pixel of light fading in
  click: 0.12, // charge per click
  // Drain per second: `drain` plus `drainFull` times the charge. About three clicks a second just holds it near the
  // top; five fill it in under three seconds.
  drain: 0.1,
  drainFull: 0.25,
  implode: 0.24, // the light drawing in on itself before it bursts
  skip: 1e3, // how far past the bang skipping jumps
  // After the bang (seconds): gravity starts gathering the embers (`accrete`); the ball goes still (`ignite - hold`)
  // and ignites (`ignite`); the view is back to the whole world at `settle`.
  accrete: 1.4,
  hold: 0.4,
  ignite: 3.9,
  settle: 5.5,
  zoom: 2.4, // how close the view starts
};

const bang = () => {
  genesis.mode = 'run';
  genesis.bangAt = now();
  sfx.bang();
};

// The name is given: the light appears (with reduced motion there is no opening: the world is simply there).
export const beginGenesis = () => {
  if (genesis.mode !== 'name') return;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced) {
    genesis.mode = 'run';
    genesis.bangAt = now() - GENESIS.skip;
    morphPoints({ kind: 'idle' });
  } else genesis.mode = 'wait';
};

export const skipGenesis = () => {
  if (genesis.mode !== 'wait') return;
  genesis.mode = 'run';
  genesis.bangAt = now() - GENESIS.skip;
  morphPoints({ kind: 'idle' });
};

const ringVertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
// The shock ring: a ragged band of light running out from the middle, white-hot at first and cooling to gold and
// violet, a fainter one behind it, and the space inside it glowing as it clears.
const ringFragment = /* glsl */ `
uniform vec2 uRes;
uniform vec2 uCenter;
uniform float uCool;
uniform float uR;
uniform float uK;
uniform float uA;
varying vec2 vUv;
float hash(float n) { return fract(sin(n) * 43758.5453); }
void main() {
  vec2 p = (vUv - 0.5) * uRes - uCenter;
  float r = length(p);
  float a = atan(p.y, p.x);
  float w = 10.0 + uK * 26.0;
  float rag = (hash(floor(a * 48.0)) - 0.5) * w * 1.4 + sin(a * 7.0 + uK * 6.0) * w * 0.4;
  float ring = smoothstep(w, 0.0, abs(r - uR + rag));
  float echo = smoothstep(w * 0.6, 0.0, abs(r - uR * 0.62 + rag * 0.5)) * 0.45;
  float inside = smoothstep(uR, 0.0, r) * 0.35 * (1.0 - uK);
  vec3 hot = vec3(1.0, 0.97, 0.88);
  float cool = uK * uCool;
  vec3 col = mix(hot, mix(vec3(1.0, 0.72, 0.36), vec3(0.62, 0.42, 1.0), smoothstep(0.35, 0.9, cool)), smoothstep(0.0, 0.35, cool));
  float k = (ring + echo + inside) * uA;
  if (k < 0.01) discard;
  gl_FragColor = vec4(col * k, 1.0);
}
`;

// Matter flung out from the middle, `reach` screen px at most, colored by how far out it lands (`cool` shifts the
// whole of it toward violet as it cools).
function burstPoints(reach: number, cool: number, alpha: number) {
  const n = 2400;
  const out = new Float32Array(n * 6);
  const hot = [1, 0.97, 0.88];
  const gold = [1, 0.74, 0.38];
  const rose = [0.95, 0.5, 0.55];
  const violet = [0.55, 0.4, 1];
  const mix = (a: number[], b: number[], k: number) => a.map((v, i) => v + (b[i] - v) * k);
  for (let i = 0; i < n; i++) {
    const r = Math.pow(Math.random(), 0.55) * reach;
    const a = Math.random() * Math.PI * 2;
    const f = Math.min(1, r / reach + cool);
    const c = f < 0.33 ? mix(hot, gold, f / 0.33) : f < 0.66 ? mix(gold, rose, (f - 0.33) / 0.33) : mix(rose, violet, (f - 0.66) / 0.34);
    out.set([Math.cos(a) * r, Math.sin(a) * r * 0.85, c[0], c[1], c[2], alpha * (0.5 + 0.5 * Math.random())], i * 6);
  }
  return out;
}

const easeInOutCubic = (v: number) => (v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2);
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

// The camera through the opening: still while the light charges, rushing in as it implodes; from the bang it starts
// close on the middle, drifts over to where the sun will gather and pulls back out to the whole world (the zoom is
// anchored on that point, so the sun ends up where it belongs), shaking at the bang and at ignition. `since` null
// with the opening still waiting; the camera is put back once it is over.
const view = { on: false, implodeAt: -1 };
function aim(camera: THREE.OrthographicCamera, since: number | null) {
  let zoom = 1;
  let ax = 0;
  let ay = 0;
  let shake = 0;
  if (genesis.mode === 'wait' && view.implodeAt >= 0) {
    const k = clamp01((now() - view.implodeAt) / GENESIS.implode);
    zoom = 1 + (GENESIS.zoom - 1) * k * k * k;
  } else if (genesis.mode === 'run' && since !== null && since < GENESIS.settle) {
    zoom = GENESIS.zoom + (1 - GENESIS.zoom) * easeInOutCubic(clamp01((since - 0.15) / (GENESIS.settle - 0.15)));
    const k = easeInOutCubic(clamp01((since - 0.5) / (GENESIS.accrete + 0.6 - 0.5)));
    ax = genesis.sunAt.x * k;
    ay = genesis.sunAt.y * k;
    const ig = since - GENESIS.ignite;
    shake = Math.max(0, 1 - since / 0.4) * 9 + (ig >= 0 ? Math.pow(Math.max(0, 1 - ig / 0.55), 2) * 7 : 0);
  }
  if (zoom === 1 && shake === 0 && !view.on) return;
  view.on = zoom !== 1 || shake !== 0;
  camera.zoom = zoom;
  camera.position.x = ax * (1 - 1 / zoom) + (Math.random() - 0.5) * shake / zoom;
  camera.position.y = ay * (1 - 1 / zoom) + (Math.random() - 0.5) * shake / zoom;
  camera.updateProjectionMatrix();
}

// The embers drawn into the sun: a live shape of points wheeling in a flat disc around it, falling inward faster and
// faster (and turning faster the closer in they are) and heating as they go, until they are one small white ball.
// The particles follow their points loosely at first and closely by the end.
function accretionDisc() {
  const n = 2600;
  const pts = new Float32Array(n * 6);
  const r0 = new Float32Array(n);
  const angle = new Float32Array(n);
  const lift = new Float32Array(n);
  const self = {
    on: false,
    fall: 0,
    reach: 1,
    start(reach: number) {
      self.on = true;
      self.fall = 0;
      self.reach = reach;
      for (let i = 0; i < n; i++) {
        r0[i] = reach * (0.3 + Math.pow(Math.random(), 0.7) * 0.8);
        angle[i] = Math.random() * Math.PI * 2;
        lift[i] = (Math.random() - 0.5) * 2;
      }
      liveShape.follow = 0.02;
      liveShape.colors = true;
      shapeOffset.x = 0;
      shapeOffset.y = 0;
      self.place(genesis.sunAt, genesis.sunR, 0, 0);
      morphPoints({ kind: 'points', points: pts, pointSize: 1.4, jitter: 0, live: true });
    },
    update(since: number, dt: number, sun: { x: number; y: number }, sunR: number) {
      const k = clamp01((since - GENESIS.accrete) / (GENESIS.ignite - GENESIS.hold - GENESIS.accrete));
      const hold = clamp01((since - (GENESIS.ignite - GENESIS.hold)) / GENESIS.hold);
      self.fall = Math.pow(k, 2.2);
      liveShape.follow = 0.02 + 0.22 * Math.pow(k, 1.5);
      self.place(sun, sunR, dt, hold);
      liveShape.dirty = true;
    },
    place(sun: { x: number; y: number }, sunR: number, dt: number, hold: number) {
      const core = sunR * 0.6 * (1 - hold * 0.35);
      const reach = self.reach;
      for (let i = 0; i < n; i++) {
        const r = core * Math.sqrt((i % 97) / 97) + (r0[i] - core) * (1 - self.fall) * (1 - hold);
        angle[i] += dt * Math.min(16, 0.8 * Math.pow((reach * 0.6) / Math.max(r, 12), 1.2));
        const flat = 0.3 + 0.7 * clamp01(1 - (r - core) / (reach * 0.25));
        const heat = Math.pow(clamp01(1 - (r - core) / (reach * 0.6)), 1.5);
        const tremble = hold * 2.5;
        const o = i * 6;
        pts[o] = sun.x + Math.cos(angle[i]) * r + (Math.random() - 0.5) * tremble;
        pts[o + 1] = sun.y + Math.sin(angle[i]) * r * flat + lift[i] * r * 0.06 + (Math.random() - 0.5) * tremble;
        // Violet → crimson → orange → white-gold.
        const c =
          heat < 0.45
            ? mixColor([0.42, 0.36, 0.95], [0.95, 0.25, 0.28], heat / 0.45)
            : heat < 0.8
              ? mixColor([0.95, 0.25, 0.28], [1, 0.62, 0.26], (heat - 0.45) / 0.35)
              : mixColor([1, 0.62, 0.26], [1, 0.95, 0.82], (heat - 0.8) / 0.2);
        pts[o + 2] = c[0];
        pts[o + 3] = c[1];
        pts[o + 4] = c[2];
        // Dim embers, brightening as they heat; held still, the ball dims for a breath.
        pts[o + 5] = (0.3 + 0.7 * heat) * (1 - hold * 0.45);
      }
    },
    stop() {
      self.on = false;
      liveShape.follow = 0.24;
      liveShape.colors = false;
    },
  };
  return self;
}
const mixColor = (a: number[], b: number[], k: number) => a.map((v, i) => v + (b[i] - v) * k);

export default function Genesis() {
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);
  const group = useRef<THREE.Group>(null);
  const field = useRef<THREE.Group>(null);
  const glow = useRef<THREE.Mesh>(null);
  const flash = useRef<THREE.Mesh>(null);
  const ring = useRef<THREE.Mesh>(null);

  // A new visit starts in the dark (before the first frame, so the sky world sees it too).
  // (Not while this visit's opening has yet to play: the name may already have been given.)
  useMemo(() => {
    if (genesis.mode === 'run' || genesis.mode === 'off') resetGenesis();
    view.implodeAt = -1;
  }, []);

  const parts = useMemo(() => {
    const vortex = doorVortex({ x: REALM.width / 2, y: REALM.height / 2, h: 300 });
    const glowMat = glowMaterial('#fff1cc', 1);
    const flashMat = new THREE.MeshBasicMaterial({ color: '#fff6e4', transparent: true, opacity: 0, depthTest: false, depthWrite: false });
    const ringMat = new THREE.ShaderMaterial({
      vertexShader: ringVertex,
      fragmentShader: ringFragment,
      uniforms: {
        uRes: { value: new THREE.Vector2(1, 1) },
        uCenter: { value: new THREE.Vector2() },
        uCool: { value: 1 },
        uR: { value: 0 },
        uK: { value: 0 },
        uA: { value: 0 },
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthTest: false,
      depthWrite: false,
    });
    return { vortex, glowMat, flashMat, ringMat };
  }, []);
  useEffect(
    () => () => {
      parts.vortex.dispose();
      parts.glowMat.dispose();
      parts.flashMat.dispose();
      parts.ringMat.dispose();
    },
    [parts],
  );

  const live = useRef({ start: -1, kick: 0, radius: 0, imploding: -1, burst: 0, pulse: -10, clock: 0, camera: false });
  const disc = useMemo(() => accretionDisc(), []);

  // Clicks, taps and Space feed the light; Escape skips.
  useEffect(() => {
    const feed = () => {
      if (genesis.mode !== 'wait' || live.current.imploding >= 0) return;
      genesis.charge = Math.min(1, genesis.charge + GENESIS.click);
      genesis.clickAt = now();
      sfx.feed(genesis.charge);
      live.current.kick = 1;
      live.current.pulse = live.current.clock;
    };
    const down = (e: PointerEvent) => {
      if (e.target instanceof Element && e.target.closest('a, button')) return;
      feed();
    };
    const key = (e: KeyboardEvent) => {
      if (genesis.mode !== 'wait') return;
      // Typing a name (its Enter included) is not feeding the light.
      if (e.target instanceof Element && e.target.closest('input, textarea, form')) return;
      if (e.key === 'Escape') skipGenesis();
      else if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) feed();
      else return;
      e.preventDefault();
    };
    window.addEventListener('pointerdown', down);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointerdown', down);
      window.removeEventListener('keydown', key);
    };
  }, []);

  useFrame((three, delta) => {
    const s = live.current;
    const g = group.current;
    if (!g) return;
    const inWorld = useRealm.getState().realm === 'world';
    const since = genesisSince();
    const showing = inWorld && genesis.mode !== 'off' && genesis.mode !== 'name' && (since === null || since < GENESIS.settle);
    g.visible = showing;
    aim(three.camera as THREE.OrthographicCamera, showing ? since : null);
    if (!showing) {
      if (disc.on) disc.stop();
      return;
    }
    if (s.start < 0) {
      s.start = three.clock.elapsedTime;
      genesis.litAt = now();
    }
    const t = (s.clock = three.clock.elapsedTime - s.start);
    const dt = Math.min(delta, 0.05);
    const px = renderScale.value || dpr;
    const fit = fitScale(size);
    const u = parts.vortex.material.uniforms;
    u.uTime.value = t;
    u.uPx.value = fit * px;
    field.current?.scale.setScalar(fit);
    for (const m of [flash.current, ring.current]) m?.scale.set(size.width, size.height, 1);
    parts.ringMat.uniforms.uRes.value.set(size.width, size.height);

    if (genesis.mode === 'wait') {
      // Full (a click just topped it up): it draws in on itself for an instant, then bursts. Checked before the
      // drain, which would otherwise take it off the top again in the same frame.
      if (genesis.charge >= 1 && s.imploding < 0) {
        s.imploding = t;
        sfx.implode(GENESIS.implode);
        view.implodeAt = now();
      }
      // Draining all the while; only clicking keeps it up.
      if (s.imploding < 0) genesis.charge = Math.max(0, genesis.charge - dt * (GENESIS.drain + GENESIS.drainFull * genesis.charge));
      s.kick = Math.max(0, s.kick - dt * 2.6);
      const c = genesis.charge;
      const c2 = c * c;
      const appear = Math.min(1, t / GENESIS.appear);
      // The light: a pixel at first, swelling with every click (faster toward the end); it is the particle field's
      // shape, re-aimed whenever it has grown enough to show.
      const want = (0.06 + c * 0.5 + c2 * 0.7 + s.kick * 0.12) * (s.imploding >= 0 ? Math.max(0, 1 - (t - s.imploding) / GENESIS.implode) : 1);
      if (Math.abs(want - s.radius) > Math.max(0.025, s.radius * 0.18) || s.radius === 0) {
        s.radius = want;
        shapeOffset.x = 0;
        shapeOffset.y = 0;
        morphPoints({ kind: 'points', points: orbPoints(Math.max(0.03, want)), pointSize: 1.6, jitter: 0 });
      }
      // The dark streams into it, harder as it fills; each click jolts the frame.
      // The dark streams into it, harder as it fills; each click jolts the frame, harder the fuller it is, and
      // sends a ring of light out from it; near full it trembles on its own.
      u.uStrength.value = appear * (0.12 + c * 1.1 + c2 * 1.2 + s.kick * 0.7) + (s.imploding >= 0 ? 2 : 0);
      const shake = s.kick * (3 + c2 * 14) + c2 * c * 2.5;
      g.position.set((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake, 0);
      const r = (40 + c * 240 + c2 * 420 + s.kick * (60 + c * 120)) * (s.imploding >= 0 ? Math.max(0.1, 1 - (t - s.imploding) / GENESIS.implode) : 1);
      glow.current?.scale.set(r, r, 1);
      parts.glowMat.uniforms.uTime.value = t;
      parts.glowMat.uniforms.uRays.value = Math.min(1, c * 1.4);
      parts.glowMat.uniforms.uIntensity.value =
        appear * (0.35 + c * 0.7 + c2 * 0.9 + s.kick * (0.4 + c * 0.5)) * (0.88 + 0.12 * Math.sin(t * (3 + c * 16)));
      parts.flashMat.opacity = s.kick * c2 * 0.18;
      const age = t - s.pulse;
      parts.ringMat.uniforms.uK.value = 0.15 + c * 0.2;
      parts.ringMat.uniforms.uR.value = 20 + age * (320 + c * 500);
      parts.ringMat.uniforms.uA.value = Math.max(0, 1 - age / 0.7) * (0.25 + c * 0.75);
      if (s.imploding >= 0 && t - s.imploding >= GENESIS.implode) bang();
      return;
    }

    // After the bang (since is set).
    const b = since ?? 0;
    g.position.set(0, 0, 0);
    if (b > GENESIS.skip * 0.5) {
      g.visible = false;
      if (disc.on) disc.stop();
      return;
    }
    const reach = Math.hypot(size.width, size.height) * 0.55;
    const sun = genesis.sunAt;
    const ring2 = parts.ringMat.uniforms;
    // Its matter flies out, hot, then keeps going and cools into dim embers.
    if (s.burst === 0) {
      s.burst = 1;
      shapeOffset.x = 0;
      shapeOffset.y = 0;
      morphPoints({ kind: 'points', points: burstPoints(reach * 0.55, 0, 1), pointSize: 1.5, jitter: 1.5 });
    } else if (s.burst === 1 && b > 0.32) {
      s.burst = 2;
      morphPoints({ kind: 'points', points: burstPoints(reach * 1.05, 0.5, 0.5), pointSize: 1.3, jitter: 2 });
    } else if (s.burst === 2 && b > GENESIS.accrete) {
      // Gravity takes the embers.
      s.burst = 3;
      disc.start(reach);
    }
    if (s.burst === 3 && b < GENESIS.ignite) disc.update(b, dt, sun, genesis.sunR);
    if (s.burst === 3 && b >= GENESIS.ignite) {
      // Ignition: the sky world takes the matter from here.
      s.burst = 4;
      sfx.ignite();
      disc.stop();
    }

    // The bang's flash and shock ring, from the middle.
    const bangK = Math.min(1, b / 1.5);
    // Ignition: a softer flash and a warm ring from the sun.
    const ig = b - GENESIS.ignite;
    if (ig < 0) {
      parts.flashMat.opacity = b < 0.06 ? b / 0.06 : Math.exp(-(b - 0.06) * 5.5);
      ring2.uCenter.value.set(0, 0);
      ring2.uCool.value = 1;
      ring2.uK.value = bangK;
      ring2.uR.value = (1 - Math.pow(1 - bangK, 2.4)) * reach * 1.25;
      ring2.uA.value = (1 - bangK) * Math.min(1, b / 0.04) * 1.3;
    } else {
      const k = Math.min(1, ig / 1.6);
      parts.flashMat.opacity = (ig < 0.05 ? ig / 0.05 : Math.exp(-(ig - 0.05) * 4)) * 0.55;
      ring2.uCenter.value.set(sun.x, sun.y);
      ring2.uCool.value = 0.45;
      ring2.uK.value = k;
      ring2.uR.value = (1 - Math.pow(1 - k, 2.4)) * reach * 1.6;
      ring2.uA.value = (1 - k) * Math.min(1, ig / 0.04) * 1.1;
    }

    // The dark streaming in: into the middle at the bang, then into the gathering sun; still at the hold.
    const fall = disc.fall;
    const held = b > GENESIS.ignite - GENESIS.hold && ig < 0;
    field.current?.position.set(s.burst >= 3 ? sun.x : 0, s.burst >= 3 ? sun.y : 0, 0);
    u.uStrength.value = s.burst >= 3 ? (ig < 0 ? (held ? 0.25 : 0.2 + fall * 1.3) : 0) : Math.max(0, 1 - b * 6);
    // The glow: the bang's fading out; then the sun's, swelling as it gathers, dimming at the hold, blazing at ignition.
    if (s.burst < 3) {
      const r = 300 + b * 900;
      glow.current?.position.set(0, 0, 0);
      glow.current?.scale.set(r, r, 1);
      parts.glowMat.uniforms.uIntensity.value = Math.max(0, 1.4 - b * 1.6);
    } else {
      const flare = ig < 0 ? 0 : Math.exp(-ig * 2.2);
      const r = genesis.sunR * (ig < 0 ? 3 + fall * 3 - (held ? 1.5 : 0) : 6 + (1 - flare) * 4) + flare * 700;
      glow.current?.position.set(sun.x, sun.y, 0);
      glow.current?.scale.set(r, r, 1);
      parts.glowMat.uniforms.uIntensity.value = ig < 0 ? (held ? 0.25 : 0.15 + fall * 0.75) : flare * 1.6;
    }
    parts.glowMat.uniforms.uRays.value = ig < 0 ? 0 : Math.exp(-ig * 1.5);
    parts.glowMat.uniforms.uTime.value = t;
  });

  return (
    <group ref={group} visible={false}>
      <group ref={field}>
        <primitive object={parts.vortex.points} renderOrder={195} />
      </group>
      <mesh ref={glow} material={parts.glowMat} renderOrder={196}>
        <planeGeometry />
      </mesh>
      {/* Over everything, the particles (200) and the near clouds (210) included. */}
      <mesh ref={ring} material={parts.ringMat} renderOrder={214} frustumCulled={false}>
        <planeGeometry />
      </mesh>
      <mesh ref={flash} material={parts.flashMat} renderOrder={215} frustumCulled={false}>
        <planeGeometry />
      </mesh>
    </group>
  );
}
