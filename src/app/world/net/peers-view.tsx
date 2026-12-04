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
import type { NetRealm } from './protocol';

// The other travelers in this realm, drawn in it: each a wanderer of their own (the same sprite sheet, walking as
// the network moves them, a shadow under their feet), sitting where they sit, or a small lavender light while they
// fly. They come and go in a puff of light, fading in and out. Each realm mounts one inside the group its own wanderer is drawn in, and says how its
// art coordinates map there.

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
};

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
// Sized like the visitor's own light (light.ts) and the halo around it.
const ORB = { halo: 230, core: LIGHT.radius * 2, radius: LIGHT.radius };

export default function PeersView({ realm, body, sit, local, scale = 1, order }: Props) {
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
      if (!s || s.r !== realm || s.m === 'away') return;
      here.add(id);
      let tr = travelers.get(id);
      if (!tr) travelers.set(id, (tr = make(s.x, s.y)));
      tr.fade = Math.min(1, tr.fade + delta / FADE_IN);
      tr.leaving = false;

      const lit = s.m === 'light';
      const sitting = s.m === 'sit' && !!tr.sit;
      if (lit) tr.walker.pos = { x: s.x, y: s.y };
      else tr.walker.drive({ x: s.x, y: s.y }, s.d);
      const [x, y] = local(s.x, s.y);

      tr.body.visible = !lit && !sitting;
      if (tr.body.visible) {
        poseHero(tr.mat, tr.walker);
        const tall = WANDERER.cellH * scale;
        tr.body.scale.set(WANDERER.cellW * scale, tall, 1);
        tr.body.position.set(x, y + 2 + tall / 2, 0);
        tr.body.renderOrder = order(s.y);
      }
      if (tr.sit && sit) {
        tr.sit.visible = sitting;
        tr.sit.scale.set(sit.w, sit.h, 1);
        tr.sit.position.set(x, y + sit.h / 2 - 4, 0);
        tr.sit.renderOrder = order(s.y);
      }
      tr.shadow.visible = !lit;
      if (!lit) {
        tr.shadow.position.set(x, y + scale, 0);
        tr.shadow.scale.set(WANDERER.cellW * scale * 0.5, 11 * scale, 1);
        tr.shadow.renderOrder = order(s.y) - 0.000005;
      }
      tr.core.visible = lit;
      // The halo: around the light, or (a puff) around a wanderer just come.
      const c = lit ? [x, y] : [x, y + (WANDERER.cellH * scale) / 2];
      tr.halo.position.set(c[0], c[1], 0);
      tr.core.position.set(x, y, 0);
      tr.halo.renderOrder = 203;
      tr.core.renderOrder = 204;

      // Their name, over the head or the light.
      if (shown) {
        const headY = lit ? s.y - ORB.radius - 4 : sitting && sit ? s.y - sit.h + 6 : s.y - WANDERER.cellH * scale + 2;
        const [hx, hy] = local(s.x, headY);
        v.set(hx, hy, 0);
        root.localToWorld(v).project(camera);
        const tag = peerTags.get(id);
        const x = (v.x * size.width) / 2;
        const y = (v.y * size.height) / 2;
        if (tag) Object.assign(tag, { x, y, at: performance.now() });
        else peerTags.set(id, { x, y, at: performance.now(), lift: 0 });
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
      const r = (lit ? ORB.halo * Math.max(0, tr.fade) : 0) * (0.95 + Math.sin(t * 13 + id.charCodeAt(0)) * 0.05) + puff * ORB.halo * 1.3;
      tr.halo.visible = r > 1;
      tr.halo.scale.set(r, r, 1);
      const k = Math.max(0, tr.fade);
      tr.core.scale.set(ORB.core * k, ORB.core * k, 1);
      tr.shadow.scale.x = WANDERER.cellW * scale * 0.5 * k;
      tr.shadow.scale.y = 11 * scale * k;
    });
  });

  return <primitive object={root} />;
}
