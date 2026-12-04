'use client';

import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { poseHero, shadowMaterial } from '../scene/hero-fx';
import { ORB as LIGHT } from '../scene/light';
import { glowMaterial } from '../scene/materials';
import { WANDERER } from '../scene/sprites.generated';
import { Walker } from '../scene/walker';
import { peers, sample } from './connection';
import { peerTags } from './presence';
import type { NetDir, NetMode, NetRealm } from './protocol';

// The other travelers in this realm, drawn in it: each a wanderer of their own (the same sprite sheet, walking as
// the network moves them, a shadow under their feet), sitting where they sit, or a small lavender light while they
// fly. They come and go in a puff of light, fading in and out. Each realm mounts one inside the group its own wanderer
// is drawn in, and says how its art coordinates map there.
// A realm can also show those in others (`elsewhere`): the sky world shows everyone on its islands, small, standing
// where they stand on the land. Someone diving into an island stays one traveler throughout: the light shrinks into
// the island and walks on there. While they are between places (away: crossing over) they are held where they were
// last seen for a moment, so a crossing never blinks.

type Props = {
  realm: NetRealm;
  // The realm's wanderer material: each traveler gets a copy (sharing its textures, time and wind).
  body: THREE.ShaderMaterial;
  // The sitting sprite, where the realm has one.
  sit?: { material: THREE.ShaderMaterial; w: number; h: number };
  // Art coordinates (top-left origin, y down) to the group's own space.
  local: (x: number, y: number) => readonly [number, number];
  scale?: number;
  // Draw order for something standing at art y.
  order: (y: number) => number;
  // Where someone in another realm shows in this one (art coordinates here, and how much smaller), if they do.
  elsewhere?: (realm: NetRealm, x: number, y: number) => { x: number; y: number; k: number } | null;
};

// Where a traveler is drawn here: art coordinates, scale (1: as in this realm), and how.
type Spot = { x: number; y: number; k: number; m: NetMode; d: NetDir; f: number };

type Traveler = {
  walker: Walker;
  mat: THREE.ShaderMaterial;
  body: THREE.Mesh;
  sit: THREE.Mesh | null;
  halo: THREE.Mesh;
  core: THREE.Mesh;
  shadow: THREE.Mesh;
  fade: number;
  // The puff of light they come and go in (1 at its brightest).
  flash: number;
  leaving: boolean;
  // Where they were last drawn, their scale as it eases toward the spot's, and since when they have been away.
  spot: Spot | null;
  k: number;
  awayAt: number;
};

// Another traveler's light: a bright cream core in a lavender ring (the pixel pass steps it), pulsing a little.
const orbFragment = /* glsl */ `
uniform float uTime;
uniform float uIntensity;
varying vec2 vUv;
void main() {
  float r = length(vUv * 2.0 - 1.0) * (1.0 - 0.06 * sin(uTime * 11.0));
  if (r > 1.0) discard;
  vec3 c = mix(vec3(1.0, 0.96, 0.84), vec3(0.73, 0.64, 1.0), smoothstep(0.42, 0.62, r));
  float a = r < 0.62 ? 1.0 : 0.55 * smoothstep(1.0, 0.7, r);
  gl_FragColor = vec4(c, a * uIntensity);
}
`;

const FADE_IN = 0.35;
const FLASH = 0.5; // s the arrival and leaving puff lasts
const FADE_OUT = 0.3;
const HOLD = 4; // s someone away (crossing over) is still shown where they were last seen
const EASE_K = 0.35; // s: the scale eases (a light shrinking into an island, or growing out of it)
// Sized like the visitor's own light (light.ts) and the halo around it.
const ORB = { halo: 230, core: LIGHT.radius * 2, radius: LIGHT.radius };

export default function PeersView({ realm, body, sit, local, scale = 1, order, elsewhere }: Props) {
  const root = useMemo(() => new THREE.Group(), []);
  const plane = useMemo(() => new THREE.PlaneGeometry(1, 1), []);
  const glow = useMemo(() => {
    const halo = glowMaterial('#b9a4ff', 0);
    const core = halo.clone();
    core.fragmentShader = orbFragment;
    core.blending = THREE.NormalBlending;
    core.uniforms = { uTime: { value: 0 }, uIntensity: { value: 1 } };
    return { halo, core, shadow: shadowMaterial(0.42) };
  }, []);
  const travelers = useMemo(() => new Map<string, Traveler>(), []);
  const v = useMemo(() => new THREE.Vector3(), []);

  useEffect(
    () => () => {
      travelers.forEach((tr) => tr.mat.dispose());
      travelers.clear();
      glow.halo.dispose();
      glow.core.dispose();
      glow.shadow.dispose();
      plane.dispose();
    },
    [travelers, glow, plane],
  );

  const make = (x: number, y: number): Traveler => {
    const mat = body.clone();
    mat.uniforms = {
      ...body.uniforms,
      uUvOffset: { value: new THREE.Vector2() },
      uUvScale: { value: new THREE.Vector2(1, 1) },
      uPose: { value: new THREE.Vector3() },
      uAmp: { value: 1.2 },
      uOpacity: { value: 0 },
    };
    const mesh = (m: THREE.Material) => {
      const it = new THREE.Mesh(plane, m);
      it.frustumCulled = false;
      it.visible = false;
      root.add(it);
      return it;
    };
    return {
      walker: new Walker({ x, y }),
      mat,
      body: mesh(mat),
      sit: sit ? mesh(sit.material) : null,
      halo: mesh(glow.halo),
      core: mesh(glow.core),
      shadow: mesh(glow.shadow),
      fade: 0,
      flash: 1,
      leaving: false,
      spot: null,
      k: 1,
      awayAt: -1,
    };
  };

  const drop = (id: string, tr: Traveler) => {
    [tr.body, tr.sit, tr.halo, tr.core, tr.shadow].forEach((m) => m && root.remove(m));
    tr.mat.dispose();
    travelers.delete(id);
  };

  useFrame(({ camera, size }, delta) => {
    const t = performance.now() / 1000;
    glow.halo.uniforms.uIntensity.value = 0.9 + Math.sin(t * 9) * 0.08;
    glow.halo.uniforms.uTime.value = glow.core.uniforms.uTime.value = t;
    let shown = true;
    for (let o: THREE.Object3D | null = root; o; o = o.parent) if (!o.visible) shown = false;
    root.updateWorldMatrix(true, false);

    const here = new Set<string>();
    peers.forEach((p, id) => {
      const s = sample(p, t);
      if (!s) return;
      let tr = travelers.get(id);
      let spot: Spot | null = null;
      if (s.m === 'away') {
        // Between places: held where they were last seen, for a moment.
        if (tr?.spot && !tr.leaving) {
          if (tr.awayAt < 0) tr.awayAt = t;
          if (t - tr.awayAt < HOLD) spot = tr.spot;
        }
      } else {
        if (tr) tr.awayAt = -1;
        if (s.r === realm) spot = { x: s.x, y: s.y, k: 1, m: s.m, d: s.d, f: s.f };
        else {
          const e = elsewhere?.(s.r, s.x, s.y);
          if (e) spot = { x: e.x, y: e.y, k: e.k, m: s.m, d: s.d, f: s.f };
        }
      }
      if (!spot) return;
      here.add(id);
      if (!tr) {
        travelers.set(id, (tr = make(spot.x, spot.y)));
        tr.k = spot.k;
      }
      tr.spot = spot;
      tr.fade = Math.min(1, tr.fade + delta / FADE_IN);
      tr.leaving = false;
      tr.k += (spot.k - tr.k) * Math.min(1, delta / EASE_K);
      const k = scale * tr.k;

      const lit = spot.m === 'light';
      const sitting = spot.m === 'sit' && !!tr.sit;
      if (lit) tr.walker.pos = { x: spot.x, y: spot.y };
      else tr.walker.drive({ x: spot.x, y: spot.y }, spot.d);
      const [x, y] = local(spot.x, spot.y);

      tr.body.visible = !lit && !sitting;
      if (tr.body.visible) {
        poseHero(tr.mat, tr.walker);
        const tall = WANDERER.cellH * k;
        tr.body.scale.set(WANDERER.cellW * k, tall, 1);
        tr.body.position.set(x, y + 2 * tr.k + tall / 2, 0);
        tr.body.renderOrder = order(spot.y);
      }
      if (tr.sit && sit) {
        tr.sit.visible = sitting;
        tr.sit.scale.set(sit.w * tr.k, sit.h * tr.k, 1);
        tr.sit.position.set(x, y + ((sit.h / 2 - 4) * tr.k), 0);
        tr.sit.renderOrder = order(spot.y);
      }
      tr.shadow.visible = !lit;
      if (!lit) {
        tr.shadow.position.set(x, y + k, 0);
        tr.shadow.renderOrder = order(spot.y) - 0.000005;
      }
      tr.core.visible = lit;
      // The halo: around the light, or (a puff) around a wanderer just come.
      const c = lit ? [x, y] : [x, y + (WANDERER.cellH * k) / 2];
      tr.halo.position.set(c[0], c[1], 0);
      tr.core.position.set(x, y, 0);
      tr.halo.renderOrder = 203;
      tr.core.renderOrder = 204;

      // Their name, over the head or the light.
      if (shown) {
        const headY = lit
          ? spot.y - ORB.radius * tr.k - 4
          : sitting && sit
            ? spot.y - (sit.h - 6) * tr.k
            : spot.y - WANDERER.cellH * k + 2 * tr.k;
        const [hx, hy] = local(spot.x, headY);
        v.set(hx, hy, 0);
        root.localToWorld(v).project(camera);
        const tag = peerTags.get(id);
        const tx = (v.x * size.width) / 2;
        const ty = (v.y * size.height) / 2;
        if (tag) Object.assign(tag, { x: tx, y: ty, at: performance.now() });
        else peerTags.set(id, { x: tx, y: ty, at: performance.now(), lift: 0 });
      }
    });

    // Fading: in as they come, out where they were last seen as they go, each in a puff of light.
    travelers.forEach((tr, id) => {
      if (!here.has(id)) {
        if (!tr.leaving) {
          tr.leaving = true;
          tr.flash = 1;
        }
        tr.fade -= delta / FADE_OUT;
        if (tr.fade <= 0 && tr.flash <= 0) return drop(id, tr);
      }
      tr.flash = Math.max(0, tr.flash - delta / FLASH);
      tr.mat.uniforms.uOpacity.value = Math.max(0, tr.fade);
      const lit = tr.core.visible;
      const puff = Math.sin(Math.PI * Math.min(1, (1 - tr.flash) * 1.2)) * (tr.flash > 0 ? 1 : 0);
      const r =
        ((lit ? ORB.halo * Math.max(0, tr.fade) : 0) * (0.95 + Math.sin(t * 13 + id.charCodeAt(0)) * 0.05) + puff * ORB.halo * 1.3) * tr.k;
      tr.halo.visible = r > 1;
      tr.halo.scale.set(r, r, 1);
      const f = Math.max(0, tr.fade);
      tr.core.scale.set(ORB.core * f * tr.k, ORB.core * f * tr.k, 1);
      tr.shadow.scale.x = WANDERER.cellW * scale * 0.5 * f * tr.k;
      tr.shadow.scale.y = 11 * scale * f * tr.k;
    });
  });

  return <primitive object={root} />;
}
