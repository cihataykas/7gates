'use client';

import { soundState } from '../audio/engine';
import * as sfx from '../audio/sfx';
import { useTexture } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { liveShape } from '../../particles/engine/live-shape';
import { renderScale } from '../../particles/engine/render-scale';
import { shapeOffset } from '../../particles/engine/shape-offset';
import { controls, floatLabel, keyHint, nameTag } from './controls';
import { useDialog } from './dialog-store';
import { BODY_CENTER, burstPoints, morphPoints, ORB, orbPoints, silhouette } from './light';
import { heroFx, poseHero, WANDERER_SCARF_SRC } from './hero-fx';
import { glowMaterial, readAlpha, spriteMaterial } from './materials';
import { NavGrid } from './nav';
import { pixelLook } from './pixel-pipeline';
import { quantumField } from './quantum-field';
import { fitScale, HERO_SCALE, realmLocal, realmToScreen, screenToRealm, takeLeave, useRealmInput } from './realm-common';
import { markDrawn, useRealm } from './realm-store';
import PeersView from '../net/peers-view';
import { setPresence } from '../net/presence';
import { REALM } from './realms.generated';
import { placeSage, sagePoints, sageShape, SAGE } from './sage';
import Spellbook, { bookUi } from './spellbook';
import { SPRITES, WANDERER } from './sprites.generated';
import { Walker } from './walker';
import type { Point } from './world-map';

const HORIZON = 0.56; // share of the realm height, from the bottom
const SAGE_AT: Point = { x: 836, y: 560 }; // where he sits (bottom center)
const SAGE_SCALE = 2.4; // realm px per sage pixel
const SAGE_TOP = SAGE_AT.y - SAGE.h * SAGE_SCALE;
const HANDS: Point = { x: SAGE_AT.x, y: SAGE_AT.y - 27 * SAGE_SCALE };
const BOOK_FLOAT = 7 * SAGE_SCALE; // realm px above his hands: the book lies flat over his palms, below his eyes
// The way home: the moon gate seen from inside, a vortex of particles with the sunset sky in it (see quantum-field).
const RING = { x: 240, y: 470, rx: 78, ry: 118 };
const RING_FOOT: Point = { x: RING.x, y: RING.y + RING.ry - 6 };
const ARRIVE_AT: Point = { x: 350, y: 640 };
const ATOM: Point = { x: SAGE_AT.x, y: 175 }; // the atom turning over the sage's head
const OBSERVE = { pointer: 150, walker: 240 }; // realm px within which the sage counts as observed
// Coming in through the moon gate, as the dive on the other side left it: the light (his particles) in the gate and
// the realm far off and not yet made. The light broke up in the dark on the way; its motes gather again in the gate
// as the ring forms (`form`). The view flies on in (`from` is how far off it starts), easing to rest over
// `fly` seconds while the realm unfolds out of the gate around the light; then the light glides out of the ring
// (from `glideAt`, for `glideFor`) and he stands up where it comes down. The sage forms once he is here.
const ARRIVE = { fly: 2.6, from: 0.18, form: 0.55, glideAt: 1.35, glideFor: 1.15, sage: 0.45 };
// Going home the way he came in (the moon gate's door on the island side): at the ring his body pours into its
// light, the view dives after it into the dark, and his light breaks into motes there; the crossing waits for them.
const DOOR = { dive: 1.5, burst: 1.05 };
const EXIT_POINTS = 2400; // his share of the live shape while he goes (as many as the orb has)

// Fills his part of the exit shape (after the sage's, which is copied as placed), relative to the sage's feet `S`:
// his body around his feet `F` (scaled by the view's zoom since it was made), drawn into the orb at `C`
// (`gather`, 0..1), then flung out into fading motes (`scatter`, 0..1). Screen units, y up.
type Exit = { points: Float32Array; sage: number; sil: Float32Array; orb: Float32Array; burst: Float32Array };
function placeExit(
  s: { exit: Exit | null },
  sagePts: Float32Array,
  S: { x: number; y: number },
  F: { x: number; y: number },
  C: { x: number; y: number },
  zoom: number,
  gather: number,
  scatter: number,
) {
  const e = s.exit;
  if (!e) return;
  const out = e.points;
  for (let i = 0; i < e.sage; i++) {
    out[i * 6] = sagePts[i * 6];
    out[i * 6 + 1] = sagePts[i * 6 + 1];
  }
  const nSil = e.sil.length / 6;
  for (let j = 0; j < EXIT_POINTS; j++) {
    const a = (j % nSil) * 6;
    const o = j * 6;
    const q = (e.sage + j) * 6;
    let x = F.x + e.sil[a] * zoom + (C.x + e.orb[o] - F.x - e.sil[a] * zoom) * gather;
    let y = F.y + e.sil[a + 1] * zoom + (C.y + e.orb[o + 1] - F.y - e.sil[a + 1] * zoom) * gather;
    let r = e.sil[a + 2] + (e.orb[o + 2] - e.sil[a + 2]) * gather;
    let g = e.sil[a + 3] + (e.orb[o + 3] - e.sil[a + 3]) * gather;
    let b = e.sil[a + 4] + (e.orb[o + 4] - e.sil[a + 4]) * gather;
    let al = 1;
    if (scatter > 0) {
      x += (C.x + e.burst[o] - x) * scatter;
      y += (C.y + e.burst[o + 1] - y) * scatter;
      r += (e.burst[o + 2] - r) * scatter;
      g += (e.burst[o + 3] - g) * scatter;
      b += (e.burst[o + 4] - b) * scatter;
      al += (e.burst[o + 5] - al) * scatter;
    }
    out[q] = x - S.x;
    out[q + 1] = y - S.y;
    out[q + 2] = r;
    out[q + 3] = g;
    out[q + 4] = b;
    out[q + 5] = al;
  }
  liveShape.dirty = true;
}
// On foot within this many realm px, E reads the sage's book (from where he stands before him) or goes home (the
// ring's foot).
const INTERACT = { sage: 140, ring: 100 };
const VOID_SPAN = 7; // the void's size, in realm sizes: enough to fill the frame from as far off as the arrival starts
const SAGE_STAND: Point = { x: SAGE_AT.x, y: SAGE_AT.y + 58 };

const WALK = Array.from({ length: 28 }, (_, i) => {
  const a = (i / 28) * Math.PI * 2;
  return { x: 836 + Math.cos(a) * 760, y: 684 + Math.sin(a) * 196 };
});


const vertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

// The void behind the particles: near-black, a faint glow along the horizon, a breath of violet while the sage is
// unobserved. Everything that shines here is a particle (see quantum-field).
const voidFragment = /* glsl */ `
uniform float uOpen;
uniform float uHorizon;
uniform float uSpan;
varying vec2 vUv;

void main() {
  // The quad reaches far past the realm (seen from afar while coming in); v is the height within the realm.
  float v = 0.5 + (vUv.y - 0.5) * uSpan;
  float glow = exp(-abs(v - uHorizon) * 9.0);
  vec3 col = mix(vec3(0.004, 0.002, 0.012), vec3(0.05, 0.025, 0.12), glow * (0.7 + 0.3 * uOpen));
  gl_FragColor = vec4(col, 1.0);
}
`;

type Mode = 'arrive' | 'enter' | 'condense' | 'walk' | 'leaving' | 'door';

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const easeOutCubic = (v: number) => 1 - Math.pow(1 - v, 3);
const easeInOut = (v: number) => (v < 0.5 ? 2 * v * v : 1 - Math.pow(-2 * v + 2, 2) / 2);
const approach = (current: number, target: number, rate: number, delta: number) =>
  current + (target - current) * (1 - Math.pow(rate, delta));

export default function QuantumRealm() {
  const [heroTex, skyTex, scarfTex] = useTexture([WANDERER.src, SPRITES.sky.src, WANDERER_SCARF_SRC]);
  const size = useThree((s) => s.size);
  const nav = useMemo(
    () => new NavGrid({ ...REALM, areas: [WALK], obstacles: [{ x: SAGE_AT.x, y: SAGE_AT.y - 8, rx: 92, ry: 30 }], corridors: [] }),
    [],
  );
  const input = useRealmInput(() => !useRealm.getState().book.open);

  const mats = useMemo(() => {
    const hero = spriteMaterial(heroTex, 'scarf');
    hero.uniforms.uMask.value = scarfTex;
    return {
      void: new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader: voidFragment,
        uniforms: { uOpen: { value: 1 }, uHorizon: { value: HORIZON }, uSpan: { value: VOID_SPAN } },
        depthTest: false,
        depthWrite: false,
      }),
      hero,
      bookGlow: glowMaterial('#ffd77a', 0),
      sageGlow: glowMaterial('#6fd8ff', 0),
      aura: glowMaterial('#ffd36b', 0),
    };
  }, [heroTex, scarfTex]);
  const sheet = useMemo(() => readAlpha(heroTex), [heroTex]);
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);
  // His shadow and the dust at his feet.
  const feetFx = useMemo(() => heroFx(), []);
  useEffect(() => () => feetFx.dispose(), [feetFx]);
  const field = useMemo(
    () => quantumField({ horizon: HORIZON, sage: SAGE_AT, atom: ATOM, portal: RING, sky: skyTex }),
    [skyTex],
  );
  useEffect(() => () => field.dispose(), [field]);

  // The sage's pixels, his live points, and which colors the particles wear now.
  const sage = useMemo(() => {
    const shape = sageShape();
    return { shape, points: sagePoints(shape, false), collapsed: false };
  }, []);

  useEffect(() => {
    pixelLook.extra = true;
    return () => {
      pixelLook.extra = false;
      floatLabel.visible = false;
      keyHint.visible = false;
      nameTag.visible = false;
      controls.interact = false;
      morphPoints({ kind: 'idle' });
      liveShape.colors = false;
    };
  }, []);

  const view = useRef<THREE.Group>(null);
  const hero = useRef<THREE.Mesh>(null);
  const bookGlow = useRef<THREE.Mesh>(null);
  const aura = useRef<THREE.Mesh>(null);
  const walker = useRef(new Walker(RING_FOOT));
  const live = useRef({
    start: -1,
    mode: 'arrive' as Mode,
    collapse: 0,
    cursor: '',
    formed: false,
    // Came in through the gate (the dive on the island side); the light's way out of the ring and when the sage forms.
    seeded: false,
    came: false,
    modeAt: 0,
    orb: { x: RING.x, y: RING.y },
    grown: false,
    sageAt: 0,
    flash: 0,
    // The way home: when he went into the ring (-1: not yet), when his light broke up, and the frame time.
    doorAt: -1,
    burst: false,
    burstAt: 0,
    now: 0,
    // The particles while he goes: the sage's and his own in one live shape (the field draws one shape at a time),
    // his walking from his body to the orb to its motes. `sil` is his body around his feet, at zoom 1.
    exit: null as null | { points: Float32Array; sage: number; sil: Float32Array; orb: Float32Array; burst: Float32Array },
  });
  // The ring's dark on the way home, over the whole frame.
  const shade = useRef<THREE.Mesh>(null);
  const dark = useMemo(
    () => new THREE.MeshBasicMaterial({ color: '#020106', transparent: true, opacity: 0, depthTest: false, depthWrite: false }),
    [],
  );
  useEffect(() => () => dark.dispose(), [dark]);

  const leave = () => {
    const s = live.current;
    const w = walker.current;
    if (s.mode !== 'walk') return;
    s.mode = 'leaving';
    // At the ring his body pours into its light (as it does going in through the moon gate).
    const pour = () => {
      const v = view.current;
      if (!v || s.mode !== 'leaving') return;
      w.path = [];
      w.face('up');
      // His light joins the sage's in one live shape around the sage's feet (sized for this frame; the sage keeps
      // whichever form he has until the crossing).
      const scale = fitScale(size);
      const sageN = s.formed ? sage.points.length / 6 : 0;
      const points = new Float32Array((sageN + EXIT_POINTS) * 6);
      if (sageN) points.set(sage.points);
      s.exit = {
        points,
        sage: sageN,
        sil: silhouette(sheet, 'up', 0, scale * HERO_SCALE),
        orb: orbPoints(scale * 0.35),
        burst: burstPoints(scale * 0.35),
      };
      placeExit(s, sage.points, realmToScreen(SAGE_AT, v), realmToScreen(w.pos, v), realmToScreen(w.pos, v), 1, 0, 0);
      morphPoints({ kind: 'points', points, pointSize: 1.6, teleport: true, jitter: 0.4, live: true });
      liveShape.colors = true;
      s.mode = 'door';
      s.modeAt = s.doorAt = s.now;
      s.burst = false;
    };
    if (!w.goTo(nav, RING_FOOT, pour)) pour();
  };

  useFrame((three, delta) => {
    const s = live.current;
    const v = view.current;
    if (!v) return;
    if (s.start < 0) s.start = three.clock.elapsedTime;
    const t = three.clock.elapsedTime - s.start;
    s.now = t;
    const dt = Math.min(delta, 0.05);
    soundState.light = s.mode === 'arrive' || s.mode === 'enter' || s.mode === 'leaving' || s.mode === 'door';
    const w = walker.current;
    const p = input.current;
    const { dialog } = useDialog.getState();
    const { crossing, book, setBook } = useRealm.getState();

    // Through the gate the view is still flying in, the realm far off around the gate and closing in.
    if (!s.seeded) {
      s.seeded = true;
      s.came = crossing?.tone === 'seamless';
      if (s.came) {
        s.mode = 'enter';
        s.modeAt = t;
        sfx.quantumArrive(ARRIVE.fly);
      }
    }
    const scale = fitScale(size);
    const fly = s.came ? easeOutCubic(clamp01(t / ARRIVE.fly)) : 1;
    // Going home, the view dives into the ring's dark (0 to 1), as it dives into the moon gate's coming in.
    const dz = s.doorAt >= 0 ? Math.pow(clamp01((t - s.doorAt) / DOOR.dive), 2.2) : 0;
    const zoom = Math.pow(ARRIVE.from, 1 - fly) * Math.pow((1.3 * REALM.height) / (RING.ry * 2), dz);
    const m = Math.max((1 - fly) * (1 - fly) * (3 - 2 * (1 - fly)), dz * dz * (3 - 2 * dz));
    const gloom = THREE.MathUtils.smoothstep(dz, 0.35, 0.92);
    dark.opacity = gloom;
    if (shade.current) {
      shade.current.visible = gloom > 0.001;
      shade.current.scale.set(size.width * 1.2, size.height * 1.2, 1);
    }
    const [gx, gy] = realmLocal(RING.x, RING.y);
    v.scale.setScalar(scale * zoom);
    // Arriving, the ring sits in the middle while the view closes in; going, the ring slides to the middle as the
    // view dives in (it is well off center, so it must come over as fast as the zoom pushes it out).
    const c = dz > 0 ? zoom - (1 - m) : zoom * m;
    v.position.set(-gx * scale * c, -gy * scale * c, 0);
    field.material.uniforms.uArrive.value = s.came ? clamp01(t / (ARRIVE.fly * 0.92)) : 1;
    // What has formed so far, for the glows and the book in his hands.
    const reveal = s.came ? clamp01((t - 0.6) / 1.6) : 1;
    markDrawn('quantum');

    // The light comes out of the ring, glides down a few paces in, and he stands up there.
    if (s.mode === 'enter') {
      if (!s.grown && t > ARRIVE.form) {
        s.grown = true;
        morphPoints({ kind: 'points', points: orbPoints(scale), pointSize: 1.8, jitter: 0 });
      }
      const k = easeInOut(clamp01((t - ARRIVE.glideAt) / ARRIVE.glideFor));
      const spot = { x: ARRIVE_AT.x, y: ARRIVE_AT.y - BODY_CENTER * HERO_SCALE };
      s.orb.x = RING.x + (spot.x - RING.x) * k;
      s.orb.y = RING.y + (spot.y - RING.y) * k - Math.sin(Math.PI * k) * 50;
      const c = realmToScreen(s.orb, v);
      shapeOffset.x = c.x;
      shapeOffset.y = c.y;
      if (k >= 1) {
        w.pos = { ...ARRIVE_AT };
        w.face('up');
        const f = realmToScreen(w.pos, v);
        shapeOffset.x = f.x;
        shapeOffset.y = f.y;
        morphPoints({ kind: 'points', points: silhouette(sheet, 'up', 0, scale * HERO_SCALE), pointSize: 1.6, jitter: 0.4 });
        s.mode = 'condense';
        s.modeAt = t;
        s.flash = 0.8;
      }
    }
    if (s.mode === 'condense' && t - s.modeAt >= ORB.condense) {
      morphPoints({ kind: 'idle' });
      feetFx.puff(...realmLocal(w.pos.x, w.pos.y), 12, HERO_SCALE, 1.4);
      s.flash = Math.max(s.flash, 0.4);
      s.mode = 'walk';
      s.sageAt = t + ARRIVE.sage;
    }
    // Into the ring: his particles stream into the middle of its light; as the dark comes down they break into motes
    // that scatter and go out with it, and then he is through.
    if (s.mode === 'door') {
      if (!s.burst && dz > 0.15) {
        s.burst = true;
        s.burstAt = t;
        sfx.quantumBurst();
      }
      const k = easeInOut(clamp01((t - s.modeAt) / (DOOR.dive * 0.6)));
      const from = { x: w.pos.x, y: w.pos.y - BODY_CENTER * HERO_SCALE * 0.5 };
      s.orb.x = from.x + (RING.x - from.x) * k;
      s.orb.y = from.y + (RING.y - from.y) * k;
      const gather = easeInOut(clamp01((t - s.modeAt - ORB.gather) / 0.45));
      const scatter = s.burst ? easeOutCubic(clamp01((t - s.burstAt) / 0.9)) : 0;
      placeSage(sage.points, sage.shape, t, s.collapse, scale * zoom * SAGE_SCALE);
      placeExit(s, sage.points, realmToScreen(SAGE_AT, v), realmToScreen(w.pos, v), realmToScreen(s.orb, v), zoom, gather, scatter);
      if (dz >= 1 && s.burst && t - s.burstAt >= DOOR.burst && !crossing)
        useRealm.getState().cross('moongate', realmToScreen({ x: RING.x, y: RING.y }, v), 'seamless');
    }
    // Without the gate (straight in), he steps out of the ring and a few paces in.
    if (s.mode === 'arrive') {
      w.pos = { ...RING_FOOT };
      w.walkRoute([ARRIVE_AT], () => w.face('up'));
      s.mode = 'walk';
    }

    // The sage forms once the visitor is here: particles fly in and take his shape (and its ghosts).
    if (s.mode !== 'door') placeSage(sage.points, sage.shape, t, s.collapse, scale * SAGE_SCALE);
    if (!s.formed && s.mode !== 'enter' && s.mode !== 'condense' && s.mode !== 'door' && t >= s.sageAt) {
      s.formed = true;
      morphPoints({ kind: 'points', points: sage.points, pointSize: 1.5, jitter: 0.7, live: true });
    }
    if (s.formed || s.mode === 'door') {
      const feet = realmToScreen(SAGE_AT, v);
      shapeOffset.x = feet.x;
      shapeOffset.y = feet.y;
      liveShape.dirty = true;
    }

    const at = p.inside ? screenToRealm(p.x, p.y, v) : null;
    const free = s.mode === 'walk' && !dialog && !crossing && !book.open;
    const onRing = !!at && ((at.x - RING.x) / RING.rx) ** 2 + ((at.y - RING.y) / RING.ry) ** 2 < 1;
    const onSage =
      !!at && Math.abs(at.x - SAGE_AT.x) < SAGE.w * SAGE_SCALE * 0.4 && at.y > SAGE_TOP && at.y < SAGE_AT.y + 6;
    const ground = at ? nav.nearest(at, 40) : null;
    const onBook = bookUi.hover && !book.open;

    // Observed: the pointer near him, the wanderer near him, or his book open.
    const pointerNear = !!at && Math.hypot(at.x - SAGE_AT.x, at.y - (SAGE_AT.y - 60)) < OBSERVE.pointer;
    const walkerNear = Math.hypot(w.pos.x - SAGE_AT.x, w.pos.y - SAGE_AT.y) < OBSERVE.walker;
    const observed = pointerNear || walkerNear || book.open || (!!dialog && dialog.speaker === 'The Sage');
    s.collapse = approach(s.collapse, observed ? 1 : 0, observed ? 0.12 : 0.35, delta);
    soundState.observed = s.collapse > 0.6;
    if (s.mode === 'door') {
      // Going: the sage keeps the form he has.
    } else if (!sage.collapsed && s.collapse > 0.82) {
      sage.collapsed = true;
      sage.points = sagePoints(sage.shape, true);
      placeSage(sage.points, sage.shape, t, s.collapse, scale * SAGE_SCALE);
      if (s.formed) morphPoints({ kind: 'points', points: sage.points, pointSize: 1.5, jitter: 0.7, live: true });
    } else if (sage.collapsed && s.collapse < 0.45) {
      sage.collapsed = false;
      sage.points = sagePoints(sage.shape, false);
      placeSage(sage.points, sage.shape, t, s.collapse, scale * SAGE_SCALE);
      if (s.formed) morphPoints({ kind: 'points', points: sage.points, pointSize: 1.5, jitter: 0.7, live: true });
    }


    const cursor = free && (onRing || onSage || onBook || ground) ? 'pointer' : '';
    if (cursor !== s.cursor) document.body.style.cursor = s.cursor = cursor;
    floatLabel.visible = free && (onRing || onSage || onBook);
    if (floatLabel.visible) {
      const anchor = onBook
        ? { x: bookUi.anchor.x, y: bookUi.anchor.y + bookUi.anchor.size * 0.9 }
        : realmToScreen(onRing ? { x: RING.x, y: RING.y - RING.ry - 6 } : { x: SAGE_AT.x, y: SAGE_TOP - 6 }, v);
      floatLabel.x = anchor.x;
      floatLabel.y = anchor.y;
      floatLabel.title = onBook ? 'The Book' : onRing ? 'The Way Home' : 'The Sage';
      floatLabel.sub = onBook ? 'Open it' : onRing ? 'Back through the moon gate' : sage.collapsed ? 'Observed' : 'Unobserved';
    }

    if (p.down) {
      p.down = false;
      if (free && at) {
        if (onBook) setBook(true);
        else if (onRing) leave();
        else if (onSage) w.goTo(nav, { x: SAGE_AT.x, y: SAGE_AT.y + 58 }, () => w.face('up'));
        else if (ground) w.goTo(nav, ground);
      }
    }
    const escape = p.escape;
    const space = p.space;
    p.escape = p.space = false;
    if ((takeLeave(p) || escape || space) && free) leave();

    // On foot, E (or its prompt) uses what he has come up to: the sage's book, or the ring home.
    const eKey = p.shift || controls.interact;
    p.shift = controls.interact = false;
    const near = !free
      ? null
      : s.formed && Math.hypot(w.pos.x - SAGE_STAND.x, w.pos.y - SAGE_STAND.y) < INTERACT.sage
        ? 'sage'
        : Math.hypot(w.pos.x - RING_FOOT.x, w.pos.y - RING_FOOT.y) < INTERACT.ring
          ? 'ring'
          : null;
    if (eKey && near === 'sage') setBook(true);
    else if (eKey && near === 'ring') leave();
    // The visitor's name over his head (over the light while it flies in or out).
    const asLight = s.mode === 'enter' || s.mode === 'door';
    const head = asLight
      ? realmToScreen({ x: s.orb.x, y: s.orb.y - ORB.radius - 4 }, v)
      : realmToScreen({ x: w.pos.x, y: w.pos.y - WANDERER.cellH * HERO_SCALE + 2 }, v);
    nameTag.visible = !crossing && !(s.mode === 'enter' && !s.grown) && !(s.mode === 'door' && s.burst);
    nameTag.x = head.x;
    nameTag.y = head.y;
    // What the other travelers see of him.
    if (!nameTag.visible) setPresence('quantum', 'away', w.pos.x, w.pos.y, w.dir);
    else if (s.mode === 'walk') setPresence('quantum', 'walk', w.pos.x, w.pos.y, w.dir);
    else setPresence('quantum', 'light', s.orb.x, s.orb.y, w.dir);
    keyHint.visible = !!near;
    if (near) {
      keyHint.kind = 'interact';
      keyHint.label = near === 'sage' ? 'read the book' : 'go home';
      const a =
        near === 'sage'
          ? { x: bookUi.anchor.x, y: bookUi.anchor.y + bookUi.anchor.size * 0.9 }
          : realmToScreen({ x: RING.x, y: RING.y - RING.ry - 6 }, v);
      keyHint.x = a.x;
      keyHint.y = a.y;
      // Its prompt names it already; the pointer's label would sit on top of it.
      if ((near === 'sage' && (onBook || onSage)) || (near === 'ring' && onRing)) floatLabel.visible = false;
    }

    if (s.mode === 'walk' && !dialog && !book.open) w.update(dt, nav, crossing ? { x: 0, y: 0 } : p.dir());
    if (s.mode === 'leaving') w.update(dt, nav, { x: 0, y: 0 });

    // Shaders, the wanderer, the book's resting place.
    mats.void.uniforms.uOpen.value = 1 - s.collapse;
    field.material.uniforms.uTime.value = t;
    field.material.uniforms.uOpen.value = 1 - s.collapse;
    field.material.uniforms.uPx.value = scale * zoom * (renderScale.value || three.viewport.dpr);
    const portalHover = field.material.uniforms.uPortalHover;
    const toRing = onRing || s.mode === 'leaving' || s.mode === 'door';
    portalHover.value = approach(portalHover.value, toRing ? 1 : 0, 0.05, delta);
    mats.sageGlow.uniforms.uIntensity.value = ((1 - s.collapse) * 0.35 + 0.12) * reveal;

    // Standing about, he looks at whatever the pointer is on.
    if (s.mode === 'walk') w.idle(floatLabel.visible && !onBook ? at : floatLabel.visible ? SAGE_AT : null);
    // Stepping through the ring he shrinks into it (and out of it, arriving).
    const inRing = clamp01(1 - Math.hypot(w.pos.x - RING.x, w.pos.y - (RING.y + 40)) / 90);
    const k = HERO_SCALE * (1 - inRing * 0.5);
    const order = 100 + w.pos.y / 10000 + (w.pos.y > SAGE_AT.y ? 150 : 0);
    feetFx.update({
      feet: { x: realmLocal(w.pos.x, w.pos.y)[0], y: realmLocal(w.pos.x, w.pos.y)[1] },
      lift: 0,
      scale: k,
      width: WANDERER.cellW * k,
      visible: inRing < 0.6 && s.mode !== 'enter' && s.mode !== 'condense' && s.mode !== 'door',
      walking: w.walking(),
      frame: w.frame(),
      order,
      px: scale * zoom * (renderScale.value || three.viewport.dpr),
      dt,
    });
    if (hero.current) {
      hero.current.visible = s.mode !== 'enter' && s.mode !== 'condense' && s.mode !== 'door';
      const [fx, fy] = realmLocal(w.pos.x, w.pos.y);
      poseHero(mats.hero, w);
      const tall = WANDERER.cellH * k;
      hero.current.scale.set(WANDERER.cellW * k, tall, 1);
      hero.current.position.set(fx, fy + 2 + tall / 2, 0);
      hero.current.renderOrder = order;
      mats.hero.uniforms.uOpacity.value = 1 - inRing * 0.8;
    }

    const bob = Math.sin(t * 1.6) * 5;
    const rest = realmToScreen({ x: HANDS.x, y: HANDS.y - BOOK_FLOAT + bob }, v);
    bookUi.anchor.x = rest.x;
    bookUi.anchor.y = rest.y;
    // Through the gate, the book forms in his hands with the rest of the realm.
    bookUi.anchor.size = 18 * SAGE_SCALE * scale * zoom * Math.max(0.001, easeOutCubic(reveal));
    bookUi.anchor.time = t;
    if (bookGlow.current) {
      bookGlow.current.position.set(...realmLocal(HANDS.x, HANDS.y - BOOK_FLOAT / 2 + bob * 0.5), 0);
      const r = 150 + Math.sin(t * 2.1) * 10;
      bookGlow.current.scale.set(r, r * 0.8, 1);
    }
    mats.bookGlow.uniforms.uIntensity.value = (book.open ? 0.2 : 0.55 + 0.1 * Math.sin(t * 2.6) + (onBook || near === 'sage' ? 0.3 : 0)) * reveal;

    // The light's halo while it comes in, and the flash as he stands up.
    s.flash = approach(s.flash, 0, 0.02, delta);
    const lit = s.mode === 'enter';
    if (aura.current) {
      const c = lit ? s.orb : { x: w.pos.x, y: w.pos.y - BODY_CENTER * HERO_SCALE };
      aura.current.position.set(...realmLocal(c.x, c.y), 0);
      const r = lit ? 230 + Math.sin(t * 20) * 14 : 260 + (1 - s.flash) * 200;
      aura.current.scale.set(r, r, 1);
    }
    mats.aura.uniforms.uIntensity.value = lit ? Math.max(0.9 + Math.sin(t * 17) * 0.08, s.flash * 1.2) : s.flash * 1.2;
  });

  const quad = (x: number, y: number, w: number, h: number) => ({
    position: [...realmLocal(x, y), 0] as [number, number, number],
    scale: [w, h, 1] as [number, number, number],
  });

  return (
    <>
      <group ref={view}>
        <mesh material={mats.void} renderOrder={0} {...quad(REALM.width / 2, REALM.height / 2, REALM.width * VOID_SPAN, REALM.height * VOID_SPAN)}>
          <planeGeometry />
        </mesh>
        <primitive object={field.points} renderOrder={0.5} />
        <mesh material={mats.sageGlow} renderOrder={3} {...quad(SAGE_AT.x, SAGE_AT.y - 60, 420, 300)}>
          <planeGeometry />
        </mesh>
        <mesh ref={bookGlow} material={mats.bookGlow} renderOrder={205}>
          <planeGeometry />
        </mesh>
        <mesh ref={aura} material={mats.aura} renderOrder={206}>
          <planeGeometry />
        </mesh>
        <primitive object={feetFx.shadow} />
        <primitive object={feetFx.dust} />
        <PeersView
          realm="quantum"
          body={mats.hero}
          local={realmLocal}
          scale={HERO_SCALE}
          order={(y) => 100 + y / 10000 + (y > SAGE_AT.y ? 150 : 0)}
        />
        <mesh ref={hero} material={mats.hero}>
          <planeGeometry />
        </mesh>
        <Spellbook />
      </group>
      {/* Under the light's own particles (200), over everything else here. */}
      <mesh ref={shade} material={dark} renderOrder={199} visible={false} frustumCulled={false}>
        <planeGeometry />
      </mesh>
    </>
  );
}
