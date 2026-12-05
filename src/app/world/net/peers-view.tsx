'use client';

import { useTexture } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { COFFEE } from '../scene/coffee.generated';
import { createCreature, CREATURE_SCALE, FORMS, type Creature } from '../scene/creatures';
import { poseHero, shadowMaterial, WANDERER_SCARF_SRC } from '../scene/hero-fx';
import { ORB as LIGHT } from '../scene/light';
import { glowMaterial } from '../scene/materials';
import { WANDERER } from '../scene/sprites.generated';
import { ROW, Walker } from '../scene/walker';
import type { Other } from '../scene/worlds/types';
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
// Whatever the visitor's own wanderer shows, theirs does too: the coffee in their hand (and at their lips), the
// creature their light has become, the room of the realm they are in (the café is not the street), how big the room
// makes them, and what the realm draws its own way (`own`: on the train's sofa, in the demon's grip).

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
  // The room the visitor is in now, where the realm has rooms: those in another are not here.
  room?: () => string;
  // How much bigger someone standing at art (x, y) is drawn (a room whose floor recedes).
  size?: (x: number, y: number) => number;
  // What the realm draws itself (see Life.others): in these modes, it is handed who is so and says where their names go.
  own?: { modes: readonly NetMode[]; draw: (list: Other[], t: number) => Map<string, { x: number; y: number } | null> | null };
};

// Where a traveler is drawn here: art coordinates, scale (1: as in this realm), and how.
type Spot = { x: number; y: number; k: number; m: NetMode; d: NetDir; f: number; c: number; v: number };

// A creature their light has become, drawn as its own points.
type Form = { f: number; creature: Creature; points: THREE.Points; mat: THREE.ShaderMaterial; geo: THREE.BufferGeometry };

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
  // Their light's creature (if it is one), which way it faces (eased, -1..1), and where the light was a frame ago.
  form: Form | null;
  face: number;
  last: { x: number; y: number } | null;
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

const formVertex = /* glsl */ `
attribute vec4 aColor;
uniform float uSize;
varying vec4 vColor;
void main() {
  vColor = aColor;
  gl_PointSize = uSize;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position.xy, 0.0, 1.0);
}
`;
const formFragment = /* glsl */ `
uniform float uOpacity;
varying vec4 vColor;
void main() {
  gl_FragColor = vec4(vColor.rgb, vColor.a * uOpacity);
}
`;

const FADE_IN = 0.35;
const FLASH = 0.5; // s the arrival and leaving puff lasts
const FADE_OUT = 0.3;
const HOLD = 4; // s someone away (crossing over) is still shown where they were last seen
const EASE_K = 0.35; // s: the scale eases (a light shrinking into an island, or growing out of it)
// Sized like the visitor's own light (light.ts) and the halo around it.
const ORB = { halo: 230, core: LIGHT.radius * 2, radius: LIGHT.radius };

export default function PeersView({ realm, body, sit, local, scale = 1, order, elsewhere, room, size: sizeAt, own }: Props) {
  const [plainTex, plainMask, cupTex, cupMask] = useTexture([WANDERER.src, WANDERER_SCARF_SRC, COFFEE.src, COFFEE.scarf]);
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
  const w = useMemo(() => new THREE.Vector3(), []);

  useEffect(
    () => () => {
      travelers.forEach((tr) => {
        tr.mat.dispose();
        tr.form?.geo.dispose();
        tr.form?.mat.dispose();
      });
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
      // Their own sheet: the plain one, or with a coffee in hand.
      map: { value: plainTex },
      uMask: { value: plainMask },
      uTexel: { value: new THREE.Vector2(1 / (plainTex.image as { width: number }).width, 1 / (plainTex.image as { height: number }).height) },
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
      form: null,
      face: 1,
      last: null,
    };
  };

  function dropForm(tr: Traveler) {
    if (!tr.form) return;
    root.remove(tr.form.points);
    tr.form.geo.dispose();
    tr.form.mat.dispose();
    tr.form = null;
  }

  // The creature their light is now (made the first time it is needed, kept while it stays that one).
  const formOf = (tr: Traveler, f: number) => {
    if (tr.form?.f === f) return tr.form;
    dropForm(tr);
    const creature = createCreature(FORMS[f]);
    const buffer = new THREE.InterleavedBuffer(creature.points, 6);
    buffer.setUsage(THREE.DynamicDrawUsage);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.InterleavedBufferAttribute(buffer, 2, 0));
    geo.setAttribute('aColor', new THREE.InterleavedBufferAttribute(buffer, 4, 2));
    const mat = new THREE.ShaderMaterial({
      vertexShader: formVertex,
      fragmentShader: formFragment,
      uniforms: { uSize: { value: 2 }, uOpacity: { value: 0 } },
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    points.renderOrder = 204;
    root.add(points);
    tr.form = { f, creature, points, mat, geo };
    return tr.form;
  };

  // Their sheet and its cell: their coffee in hand (at their lips, sipping), else as the realm's own wanderer is.
  const dress = (tr: Traveler, c: number) => {
    const u = tr.mat.uniforms;
    const [map, mask] = c ? [cupTex, cupMask] : [plainTex, plainMask];
    if (u.map.value !== map) {
      u.map.value = map;
      u.uMask.value = mask;
      const img = map.image as { width: number; height: number };
      u.uTexel.value.set(1 / img.width, 1 / img.height);
    }
    if (!c) return;
    const sipping = c === 2 && !tr.walker.walking();
    const row = sipping ? 4 : ROW[tr.walker.dir];
    const col = sipping ? 2 : tr.walker.frame();
    u.uUvScale.value.set(1 / COFFEE.cols, 1 / COFFEE.rows);
    u.uUvOffset.value.set(col / COFFEE.cols, 1 - (row + 1) / COFFEE.rows);
  };

  const drop = (id: string, tr: Traveler) => {
    [tr.body, tr.sit, tr.halo, tr.core, tr.shadow].forEach((m) => m && root.remove(m));
    tr.mat.dispose();
    dropForm(tr);
    travelers.delete(id);
  };

  useFrame(({ camera, size, gl }, delta) => {
    const t = performance.now() / 1000;
    glow.halo.uniforms.uIntensity.value = 0.9 + Math.sin(t * 9) * 0.08;
    glow.halo.uniforms.uTime.value = glow.core.uniforms.uTime.value = t;
    let shown = true;
    for (let o: THREE.Object3D | null = root; o; o = o.parent) if (!o.visible) shown = false;
    root.updateWorldMatrix(true, false);

    const here = new Set<string>();
    const mine = room?.();
    // Those the realm draws itself this frame, and where their names go once it has.
    const theirs: Other[] = [];
    const place = (id: string, x: number, y: number) => {
      const [hx, hy] = local(x, y);
      v.set(hx, hy, 0);
      root.localToWorld(v).project(camera);
      const tag = peerTags.get(id);
      const tx = (v.x * size.width) / 2;
      const ty = (v.y * size.height) / 2;
      if (tag) Object.assign(tag, { x: tx, y: ty, at: performance.now() });
      else peerTags.set(id, { x: tx, y: ty, at: performance.now(), lift: 0 });
    };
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
        const c = s.c ?? 0;
        const along = s.v ?? 0;
        // In another room of this realm (old pages say none): not here.
        if (s.r === realm && (mine === undefined || s.o === undefined || s.o === mine))
          spot = { x: s.x, y: s.y, k: sizeAt?.(s.x, s.y) ?? 1, m: s.m, d: s.d, f: s.f, c, v: along };
        else if (s.r !== realm) {
          const e = elsewhere?.(s.r, s.x, s.y);
          if (e) spot = { x: e.x, y: e.y, k: e.k, m: s.m, d: s.d, f: s.f, c, v: along };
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

      // Drawn by the realm itself: only fading and their name are ours.
      const drawn = !!own && own.modes.includes(spot.m) && spot.k === 1;
      const lit = spot.m === 'light';
      const sitting = spot.m === 'sit' && !!tr.sit && !drawn;
      if (lit || drawn) tr.walker.pos = { x: spot.x, y: spot.y };
      else tr.walker.drive({ x: spot.x, y: spot.y }, spot.d);
      const [x, y] = local(spot.x, spot.y);
      if (drawn) theirs.push({ id, x: spot.x, y: spot.y, d: spot.d, m: spot.m, v: spot.v });

      // Their light as a creature: posed with its flight, turning to face where it heads.
      const shape = lit && spot.f >= 0 && spot.f < FORMS.length ? formOf(tr, spot.f) : null;
      if (!shape) dropForm(tr);
      if (shape) {
        const vx = tr.last ? (spot.x - tr.last.x) / Math.max(delta, 1e-3) : 0;
        const vy = tr.last ? (spot.y - tr.last.y) / Math.max(delta, 1e-3) : 0;
        if (Math.abs(vx) > 40) tr.face += (Math.sign(vx) - tr.face) * Math.min(1, delta * 6);
        const speed = Math.min(1, Math.hypot(vx, vy) / 600);
        shape.creature.update({ t, speed, vx, vy: -vy, face: tr.face }, CREATURE_SCALE);
        (shape.geo.getAttribute('position') as THREE.InterleavedBufferAttribute).data.needsUpdate = true;
        shape.points.position.set(x, y, 0);
        shape.points.scale.set(scale * tr.k, scale * tr.k, 1);
        shape.points.visible = true;
        // A point about a pixel of the creature's own across, on screen.
        const px = w.setFromMatrixScale(root.matrixWorld).x * scale * tr.k * CREATURE_SCALE * gl.getPixelRatio();
        shape.mat.uniforms.uSize.value = Math.max(1, Math.min(8, px * 1.2));
      }
      tr.last = lit ? { x: spot.x, y: spot.y } : null;

      tr.body.visible = !lit && !sitting && !drawn;
      if (tr.body.visible) {
        poseHero(tr.mat, tr.walker);
        dress(tr, spot.c);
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
      tr.shadow.visible = !lit && !drawn;
      if (tr.shadow.visible) {
        tr.shadow.position.set(x, y + k, 0);
        tr.shadow.renderOrder = order(spot.y) - 0.000005;
      }
      tr.core.visible = lit && !shape;
      // The halo: around the light, or (a puff) around a wanderer just come.
      const c = lit ? [x, y] : [x, y + (WANDERER.cellH * k) / 2];
      tr.halo.position.set(c[0], c[1], 0);
      tr.core.position.set(x, y, 0);
      tr.halo.renderOrder = 203;
      tr.core.renderOrder = 204;

      // Their name, over the head, the light or the creature (the realm places those it draws).
      if (shown && !drawn) {
        const headY = lit
          ? spot.y - (shape ? shape.creature.top * CREATURE_SCALE * scale : ORB.radius) * tr.k - 4
          : sitting && sit
            ? spot.y - (sit.h - 6) * tr.k
            : spot.y - WANDERER.cellH * k + 2 * tr.k;
        place(id, spot.x, headY);
      }
    });
    if (own && theirs.length) {
      const tags = own.draw(theirs, t);
      if (shown) tags?.forEach((at, id) => at && place(id, at.x, at.y));
    } else own?.draw([], t);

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
      if (tr.form) tr.form.mat.uniforms.uOpacity.value = f;
      tr.core.scale.set(ORB.core * f * tr.k, ORB.core * f * tr.k, 1);
      tr.shadow.scale.x = WANDERER.cellW * scale * 0.5 * f * tr.k;
      tr.shadow.scale.y = 11 * scale * f * tr.k;
    });
  });

  return <primitive object={root} />;
}
