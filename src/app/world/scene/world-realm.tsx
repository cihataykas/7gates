'use client';

import { useTexture } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { soundState } from '../audio/engine';
import * as sfx from '../audio/sfx';
import { renderScale } from '../../particles/engine/render-scale';
import { shapeOffset } from '../../particles/engine/shape-offset';
import { peers, sample } from '../net/connection';
import PeersView from '../net/peers-view';
import { setPresence } from '../net/presence';
import { coffeeSteam, holdCoffee } from './coffee';
import { COFFEE } from './coffee.generated';
import { controls, floatLabel, isTouch, keyHint, nameTag } from './controls';
import { useDialog } from './dialog-store';
import { heroFx, poseHero, WANDERER_SCARF_SRC } from './hero-fx';
import { BODY_CENTER, burstPoints, loadImage, morphPoints, ORB, orbPoints, silhouette } from './light';
import { glowMaterial, readAlpha, spriteMaterial } from './materials';
import { NavGrid } from './nav';
import { makeBackdrop, makePortal, worldUniforms } from './particle-world';
import { pixelLook } from './pixel-pipeline';
import { fitScale, HERO_SCALE, realmLocal, realmToScreen, screenToRealm, takeLeave, useRealmInput } from './realm-common';
import { markDrawn, useRealm } from './realm-store';
import { REALM } from './realms.generated';
import { SPRITES, WANDERER } from './sprites.generated';
import { Walker } from './walker';
import type { Life, Other, Passage, WorldDef } from './worlds/types';

// A world behind an island's gate, as the quantum plane is behind the moon gate's: he comes out of its ring as light
// (the world unfolding out of the ring around him while the view flies in), stands up, walks about, and goes home
// back through the ring, his body pouring into its light while the view dives after it. What the world is and does
// comes from its WorldDef.

// The same timings as the quantum plane's (see quantum-realm.tsx).
const ARRIVE = { fly: 2.6, from: 0.18, form: 0.55, glideAt: 1.35, glideFor: 1.15 };
const DOOR = { dive: 1.5, burst: 1.05 };
const ROOM_FADE = { out: 0.5, in: 0.7 };
const INTERACT = { ring: 110 };
// What the realm draws of the others itself (see Life.others).
const OWN_MODES = ['sit', 'caught'] as const;

type Mode = 'wait' | 'arrive' | 'enter' | 'condense' | 'walk' | 'leaving' | 'door';

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
// How much bigger he is in a room at this depth (a painting whose floor recedes: bigger nearer the eye).
const roomScale = (r: { depth?: { y0: number; k0: number; y1: number; k1: number } }, y: number) =>
  r.depth ? r.depth.k0 + (r.depth.k1 - r.depth.k0) * clamp01((y - r.depth.y0) / (r.depth.y1 - r.depth.y0)) : 1;
const easeOutCubic = (v: number) => 1 - Math.pow(1 - v, 3);
const easeInOut = (v: number) => (v < 0.5 ? 2 * v * v : 1 - Math.pow(-2 * v + 2, 2) / 2);
const approach = (current: number, target: number, rate: number, delta: number) =>
  current + (target - current) * (1 - Math.pow(rate, delta));

export default function WorldRealm({ def }: { def: WorldDef }) {
  // How big he is here: the realms' size, larger where the painting is nearer (a street, people his own height).
  const heroScale = HERO_SCALE * (def.heroScale ?? 1);
  const [heroTex, scarfTex, skyTex, cupTex, cupScarfTex] = useTexture([WANDERER.src, WANDERER_SCARF_SRC, SPRITES.sky.src, COFFEE.src, COFFEE.scarf]);
  const looks = useMemo(() => ({ own: { cup: heroTex, mask: scarfTex }, coffee: { cup: cupTex, mask: cupScarfTex } }), [heroTex, scarfTex, cupTex, cupScarfTex]);
  const size = useThree((s) => s.size);
  const ring = def.ring;
  const main = Object.keys(def.rooms)[0];
  const touch = useMemo(isTouch, []);
  const ringFoot = useMemo(() => ({ x: ring.x, y: ring.y + ring.ry - 6 }), [ring]);
  const navs = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(def.rooms).map(([id, r]) => [id, new NavGrid({ ...REALM, areas: [r.walk], obstacles: r.obstacles, corridors: [] })]),
      ),
    [def],
  );
  const input = useRealmInput();

  const mats = useMemo(() => {
    const hero = spriteMaterial(heroTex, 'scarf');
    hero.uniforms.uMask.value = scarfTex;
    return { hero, aura: glowMaterial('#ffd36b', 0) };
  }, [heroTex, scarfTex]);
  const sheet = useMemo(() => readAlpha(heroTex), [heroTex]);
  useEffect(() => () => Object.values(mats).forEach((m) => m.dispose()), [mats]);
  const feetFx = useMemo(() => heroFx(), []);
  useEffect(() => () => feetFx.dispose(), [feetFx]);
  // His breath, white in the cold.
  const breathFx = useMemo(() => heroFx([0.95, 0.97, 1, 0.6]), []);
  useEffect(() => () => breathFx.dispose(), [breathFx]);
  // The steam off his coffee, if he has one.
  const steam = useMemo(() => coffeeSteam(), []);
  useEffect(() => () => steam.dispose(), [steam]);
  // How the world lights him, eased so nothing about him jumps (but lightning's own flicker).
  const lightNow = useMemo(() => ({ tint: [1, 1, 1], under: [0, 0, 0, 0], shiver: 0, haze: 0, scarf: 1 }), []);

  // The world itself: its layers, figures and weather, built from its paintings once they have loaded.
  const shared = useMemo(() => worldUniforms(), []);
  const scene = useMemo(() => {
    const group = new THREE.Group();
    // What stays put while the deck rocks.
    const fixed = new THREE.Group();
    const backdrop = makeBackdrop(def.backdrop, 0);
    fixed.add(backdrop.mesh);
    const portal = makePortal(shared, ring, skyTex, def.ringOrder ?? 6, def.ringHue);
    group.add(portal.points);
    return { group, fixed, backdrop, portal, rooms: new Map<string, { value: number }[]>(), parts: [] as { dispose: () => void }[] };
  }, [def, shared, ring, skyTex]);
  const life = useRef<Life | null>(null);
  useEffect(() => {
    let gone = false;
    const parts: { dispose: () => void }[] = [];
    def
      .build({
        shared,
        add: (o, room) => {
          const obj = o.points ?? o.mesh;
          if (obj) (o.fixed ? scene.fixed : scene.group).add(obj);
          parts.push(o);
          if (room && o.vis) {
            if (!scene.rooms.has(room)) scene.rooms.set(room, []);
            scene.rooms.get(room)!.push(o.vis);
            o.vis.value = room === main ? 1 : 0;
          }
        },
        image: (name) => loadImage(`/world/worlds/${def.id}/${name}.webp`),
      })
      .then((l) => {
        if (gone) {
          l.dispose();
          return;
        }
        life.current = l;
      })
      .catch((e) => console.error(e));
    return () => {
      gone = true;
      life.current?.dispose();
      life.current = null;
      parts.forEach((p) => {
        p.dispose();
      });
      scene.group.clear();
      scene.fixed.clear();
      scene.fixed.add(scene.backdrop.mesh);
      scene.backdrop.dispose();
      scene.portal.dispose();
    };
  }, [def, shared, scene, main]);

  useEffect(() => {
    pixelLook.extra = true;
    pixelLook.colors = def.palette;
    pixelLook.cold = def.cold ?? true;
    soundState.surface = def.surface;
    return () => {
      soundState.room = '';
      soundState.hero = null;
      pixelLook.extra = false;
      pixelLook.colors = [];
      pixelLook.cold = true;
      floatLabel.visible = false;
      keyHint.visible = false;
      nameTag.visible = false;
      controls.interact = false;
      morphPoints({ kind: 'idle' });
    };
  }, [def]);

  const view = useRef<THREE.Group>(null);
  const deck = useRef<THREE.Group>(null);
  const hero = useRef<THREE.Mesh>(null);
  const aura = useRef<THREE.Mesh>(null);
  const shade = useRef<THREE.Mesh>(null);
  const dark = useMemo(
    () => new THREE.MeshBasicMaterial({ color: '#020106', transparent: true, opacity: 0, depthTest: false, depthWrite: false }),
    [],
  );
  useEffect(() => () => dark.dispose(), [dark]);
  const walker = useRef(new Walker(ringFoot));
  const live = useRef({
    start: -1,
    mode: 'wait' as Mode,
    came: false,
    modeAt: 0,
    orb: { x: ring.x, y: ring.y },
    grown: false,
    flash: 0,
    cursor: '',
    doorAt: -1,
    burst: false,
    burstAt: 0,
    now: 0,
    room: main,
    // Going through a passage: where to, and when it began (-1: not).
    passage: null as Passage | null,
    passAt: -1,
    roomFade: 1,
    // He used the world's offer (taken by its next frame).
    use: false,
  });

  // In development: go straight through a passage (into the café), and reach him (to walk him by hand).
  useEffect(() => {
    if (process.env.NODE_ENV !== 'development') return;
    const dev = window as unknown as { __world?: unknown };
    dev.__world = {
      go: (to: string) => {
        const p = def.passages?.find((q) => q.to === to);
        if (p) Object.assign(live.current, { passage: p, passAt: live.current.now });
      },
      hero: walker.current,
      use: () => (live.current.use = true),
    };
    return () => {
      delete dev.__world;
    };
  }, [def]);

  // The others in his room as they are drawn now, for the world to answer to (a seat taken, the demon's prey).
  const others = (now: number): Other[] => {
    const out: Other[] = [];
    peers.forEach((p, id) => {
      const s = sample(p, now);
      if (!s || s.r !== def.id || s.m === 'away' || (s.o !== undefined && s.o !== live.current.room)) return;
      out.push({ id, x: s.x, y: s.y, d: s.d, m: s.m, v: s.v ?? 0 });
    });
    return out;
  };
  const peerRoom = useMemo(() => () => live.current.room, []);
  const peerSize = useMemo(() => (_x: number, y: number) => roomScale(def.rooms[live.current.room], y), [def]);
  const peerOwn = useMemo(
    () => ({ modes: OWN_MODES, draw: (list: Other[], t: number) => life.current?.others?.(list, t) ?? null }),
    [],
  );

  const leave = () => {
    const s = live.current;
    const w = walker.current;
    if (s.mode !== 'walk' || s.room !== main || s.passage) return;
    s.mode = 'leaving';
    const pour = () => {
      const v = view.current;
      if (!v || s.mode !== 'leaving') return;
      w.path = [];
      w.face('up');
      const feet = realmToScreen(w.pos, v);
      shapeOffset.x = feet.x;
      shapeOffset.y = feet.y;
      morphPoints({ kind: 'points', points: silhouette(sheet, 'up', 0, fitScale(size) * heroScale), pointSize: 1.6, teleport: true, jitter: 0.4 });
      s.mode = 'door';
      s.modeAt = s.doorAt = s.now;
      s.burst = false;
    };
    if (!w.goTo(navs[main], ringFoot, pour)) pour();
  };

  const takePassage = (p: Passage) => {
    const s = live.current;
    if (s.passage) return;
    walker.current.goTo(navs[s.room], p.at, () => {
      s.passage = p;
      s.passAt = s.now;
      sfx.chime(true);
    });
  };

  useFrame((three, delta) => {
    const s = live.current;
    const v = view.current;
    if (!v || !deck.current) return;
    const l = life.current;
    const { crossing } = useRealm.getState();
    const scale = fitScale(size);
    // Until its paintings are read, the world waits (the crossing holds the last frame of the island meanwhile).
    if (!l) {
      v.visible = false;
      return;
    }
    v.visible = true;
    if (s.start < 0) {
      s.start = three.clock.elapsedTime;
      s.came = crossing?.tone === 'seamless';
      if (s.came) {
        s.mode = 'enter';
        sfx.quantumArrive(ARRIVE.fly);
      } else s.mode = 'arrive';
    }
    const t = three.clock.elapsedTime - s.start;
    s.now = t;
    const dt = Math.min(delta, 0.05);
    soundState.light = s.mode === 'enter' || s.mode === 'leaving' || s.mode === 'door';
    const w = walker.current;
    const p = input.current;
    const { dialog } = useDialog.getState();
    markDrawn(def.id);

    // The view: flying in from far off around the ring, or diving into it on the way home.
    const fly = s.came ? easeOutCubic(clamp01(t / ARRIVE.fly)) : 1;
    const dz = s.doorAt >= 0 ? Math.pow(clamp01((t - s.doorAt) / DOOR.dive), 2.2) : 0;
    const zoom = Math.pow(ARRIVE.from, 1 - fly) * Math.pow((1.3 * REALM.height) / (ring.ry * 2), dz);
    const m = Math.max((1 - fly) * (1 - fly) * (3 - 2 * (1 - fly)), dz * dz * (3 - 2 * dz));
    const gloom = THREE.MathUtils.smoothstep(dz, 0.35, 0.92);
    dark.opacity = gloom;
    if (shade.current) {
      shade.current.visible = gloom > 0.001;
      shade.current.scale.set(size.width * 1.2, size.height * 1.2, 1);
    }
    const [gx, gy] = realmLocal(ring.x, ring.y);
    v.scale.setScalar(scale * zoom);
    const c = dz > 0 ? zoom - (1 - m) : zoom * m;
    v.position.set(-gx * scale * c, -gy * scale * c, 0);

    // The world's own life, and its sway.
    const moving = w.walking();
    const tl = screenToRealm(-three.size.width / 2, three.size.height / 2, v);
    const br = screenToRealm(three.size.width / 2, -three.size.height / 2, v);
    const now = performance.now() / 1000;
    const sway =
      l.update({
        t,
        dt,
        hero: w.pos,
        walking: moving,
        room: s.room,
        present: s.mode === 'walk' && !s.passage,
        use: s.use,
        view: { x0: tl.x, y0: tl.y, x1: br.x, y1: br.y },
        now,
        others: others(now),
      }) || {};
    s.use = false;
    if (sway.face) w.face(sway.face);
    if (sway.sit !== undefined) w.sitting = sway.sit;
    // Where he is, for the sounds that come from a place (the café's door, the lava, the rails).
    soundState.room = s.room;
    soundState.hero = w.pos;
    // Lost there: back to the sky, onto the main island.
    if (sway.gone && !crossing) useRealm.getState().cross('world', { x: 0, y: 0 }, 'black');
    deck.current.rotation.z = (sway.roll ?? 0) * (1 - m);
    deck.current.position.y = (sway.lift ?? 0) * (1 - m);
    if (sway.shake) v.position.set(v.position.x + sway.shake.x * scale * zoom, v.position.y + sway.shake.y * scale * zoom, 0);

    shared.uTime.value = t;
    shared.uPx.value = scale * zoom * (renderScale.value || three.viewport.dpr);
    shared.uArrive.value = s.came ? clamp01(t / (ARRIVE.fly * 0.92)) : 1;
    shared.uFocus.value.set(ring.x, ring.y);
    if (def.loop) shared.uLoop.value = (t % def.loop) / def.loop;
    scene.backdrop.mesh.material.opacity = shared.uArrive.value * (1 - shared.uCrumble.value);
    (scene.backdrop.mesh.material as THREE.MeshBasicMaterial).transparent = shared.uArrive.value < 1 || shared.uCrumble.value > 0;
    scene.portal.vis.value = s.room === main ? s.roomFade : 0;

    // The light comes out of the ring, glides down a few paces in, and he stands up there.
    if (s.mode === 'enter') {
      if (!s.grown && t > ARRIVE.form) {
        s.grown = true;
        morphPoints({ kind: 'points', points: orbPoints(scale), pointSize: 1.8, jitter: 0 });
      }
      const k = easeInOut(clamp01((t - ARRIVE.glideAt) / ARRIVE.glideFor));
      const spot = { x: def.arrive.x, y: def.arrive.y - BODY_CENTER * heroScale };
      s.orb.x = ring.x + (spot.x - ring.x) * k;
      s.orb.y = ring.y + (spot.y - ring.y) * k - Math.sin(Math.PI * k) * 50;
      const o = realmToScreen(s.orb, v);
      shapeOffset.x = o.x;
      shapeOffset.y = o.y;
      if (k >= 1) {
        w.pos = { ...def.arrive };
        w.face('down');
        const f = realmToScreen(w.pos, v);
        shapeOffset.x = f.x;
        shapeOffset.y = f.y;
        morphPoints({ kind: 'points', points: silhouette(sheet, 'down', 0, scale * heroScale), pointSize: 1.6, jitter: 0.4 });
        s.mode = 'condense';
        s.modeAt = t;
        s.flash = 0.8;
      }
    }
    if (s.mode === 'condense' && t - s.modeAt >= ORB.condense) {
      morphPoints({ kind: 'idle' });
      feetFx.puff(...realmLocal(w.pos.x, w.pos.y), 12, heroScale, 1.4);
      s.flash = Math.max(s.flash, 0.4);
      s.mode = 'walk';
    }
    // Without the gate (straight in), he steps out of the ring and a few paces in.
    if (s.mode === 'arrive') {
      w.pos = { ...ringFoot };
      w.walkRoute([def.arrive], () => w.face('down'));
      s.mode = 'walk';
    }
    // Home: into the ring's light, then motes in its dark, then through.
    if (s.mode === 'door') {
      if (t - s.modeAt >= ORB.gather && t - s.modeAt - dt < ORB.gather)
        morphPoints({ kind: 'points', points: orbPoints(scale * 0.35), pointSize: 1.4, jitter: 0 });
      if (!s.burst && dz > 0.15) {
        s.burst = true;
        s.burstAt = t;
        morphPoints({ kind: 'points', points: burstPoints(scale * 0.35), pointSize: 1, jitter: 0.6 });
        sfx.quantumBurst();
      }
      const k = easeInOut(clamp01((t - s.modeAt) / (DOOR.dive * 0.6)));
      const from = { x: w.pos.x, y: w.pos.y - BODY_CENTER * heroScale * 0.5 };
      s.orb.x = from.x + (ring.x - from.x) * k;
      s.orb.y = from.y + (ring.y - from.y) * k;
      const o = realmToScreen(s.orb, v);
      shapeOffset.x = o.x;
      shapeOffset.y = o.y;
      if (dz >= 1 && s.burst && t - s.burstAt >= DOOR.burst && !crossing)
        useRealm.getState().cross(def.home, realmToScreen({ x: ring.x, y: ring.y }, v), 'seamless');
    }

    // Through a passage (into the café and out): his room fades into its motes, the next gathers out of the air.
    if (s.passage) {
      const u = t - s.passAt;
      if (u < ROOM_FADE.out) s.roomFade = 1 - u / ROOM_FADE.out;
      else {
        if (s.room !== s.passage.to) {
          s.room = s.passage.to;
          w.path = [];
          w.pos = { ...s.passage.spawn };
          w.face(s.passage.face);
        }
        s.roomFade = clamp01((u - ROOM_FADE.out) / ROOM_FADE.in);
        if (s.roomFade >= 1) s.passage = null;
      }
    }
    scene.rooms.forEach((vis, id) => {
      const on = id === s.room ? s.roomFade : 0;
      for (const x of vis) x.value = on;
    });

    // Pointer, clicks and keys.
    const nav = navs[s.room];
    const at = p.inside ? screenToRealm(p.x, p.y, v) : null;
    const free = s.mode === 'walk' && !dialog && !crossing && !s.passage && !sway.held;
    const onRing = s.room === main && !!at && ((at.x - ring.x) / ring.rx) ** 2 + ((at.y - ring.y) / ring.ry) ** 2 < 1;
    const passages = (def.passages ?? []).filter((q) => q.room === s.room);
    const onPassage = at ? passages.find((q) => Math.hypot(at.x - q.hit.x, at.y - q.hit.y) < q.hit.r) : undefined;
    const ground = at ? nav.nearest(at, 40) : null;
    const cursor = free && (onRing || onPassage || ground) ? 'pointer' : '';
    if (cursor !== s.cursor) document.body.style.cursor = s.cursor = cursor;
    floatLabel.visible = free && (onRing || !!onPassage);
    if (floatLabel.visible) {
      const a = onPassage
        ? realmToScreen({ x: onPassage.hit.x, y: onPassage.hit.y - onPassage.hit.r - 6 }, v)
        : realmToScreen({ x: ring.x, y: ring.y - ring.ry - 6 }, v);
      floatLabel.x = a.x;
      floatLabel.y = a.y;
      floatLabel.title = onPassage ? onPassage.label : 'The Way Home';
      floatLabel.sub = onPassage ? onPassage.sub : `Back to ${def.gate.title.replace(/^The /, 'the ')}`;
    }
    if (p.down) {
      p.down = false;
      if (free && at) {
        const offer = sway.offer;
        if (onRing) {
          if (!sway.trapped) leave();
        } else if (onPassage) takePassage(onPassage);
        else if (offer && Math.hypot(at.x - offer.hint.x, at.y - offer.hint.y) < 90) {
          // A click (a tap) on what he can use: he goes to it and uses it.
          if (Math.hypot(w.pos.x - offer.at.x, w.pos.y - offer.at.y) < offer.reach) s.use = true;
          else if (!w.goTo(nav, offer.at, () => (live.current.use = true))) s.use = true;
        } else if (ground && !touch) w.goTo(nav, ground); // (on a touch screen only the joystick walks)
      }
    }
    const escape = p.escape;
    const space = p.space;
    p.escape = p.space = false;
    if ((takeLeave(p) || escape || space) && free && !sway.bound) {
      // Out of a side room first, then home.
      const back = passages.find((q) => q.to === main);
      if (s.room !== main && back) takePassage(back);
      else leave();
    }
    const eKey = p.shift || controls.interact;
    p.shift = controls.interact = false;
    let near: Passage | 'ring' | 'offer' | null = null;
    if (free) {
      near = passages.find((q) => Math.hypot(w.pos.x - q.at.x, w.pos.y - q.at.y) < q.reach) ?? null;
      if (!near && s.room === main && !sway.trapped && Math.hypot(w.pos.x - ringFoot.x, w.pos.y - ringFoot.y) < INTERACT.ring) near = 'ring';
      if (!near && sway.offer && Math.hypot(w.pos.x - sway.offer.at.x, w.pos.y - sway.offer.at.y) < sway.offer.reach) near = 'offer';
    }
    if (eKey && near === 'ring' && !sway.trapped) leave();
    else if (eKey && near === 'offer') s.use = true;
    else if (eKey && near && near !== 'ring' && near !== 'offer') takePassage(near);
    keyHint.visible = !!near;
    if (near) {
      keyHint.kind = 'interact';
      keyHint.label = near === 'ring' ? 'go home' : near === 'offer' ? sway.offer!.label : near.sub.toLowerCase();
      const a =
        near === 'ring'
          ? realmToScreen({ x: ring.x, y: ring.y - ring.ry - 6 }, v)
          : near === 'offer'
            ? realmToScreen(sway.offer!.hint, v)
            : realmToScreen({ x: near.hit.x, y: near.hit.y - near.hit.r - 6 }, v);
      keyHint.x = a.x;
      keyHint.y = a.y;
      if ((near === 'ring' && onRing) || (near !== 'ring' && near !== 'offer' && onPassage === near)) floatLabel.visible = false;
    }

    if (sway.held) w.path = [];
    else if (s.mode === 'walk' && !dialog && !s.passage) w.update(dt, nav, crossing ? { x: 0, y: 0 } : p.dir());
    else if (s.mode === 'walk' && s.passage) w.update(dt, nav, { x: 0, y: 0 });
    if (s.mode === 'leaving') w.update(dt, nav, { x: 0, y: 0 });
    if (s.mode === 'walk') w.idle(null);

    // His name over his head (over the light while it flies), and what the others see of him.
    const depth = roomScale(def.rooms[s.room], w.pos.y);
    w.size = depth;
    const asLight = s.mode === 'enter' || s.mode === 'door';
    const head = asLight
      ? realmToScreen({ x: s.orb.x, y: s.orb.y - ORB.radius - 4 }, v)
      : realmToScreen({ x: w.pos.x, y: w.pos.y - WANDERER.cellH * heroScale * depth + 2 }, v);
    nameTag.visible = !crossing && !(s.mode === 'enter' && !s.grown) && !(s.mode === 'door' && s.burst) && s.roomFade > 0.5 && !sway.hidden;
    nameTag.x = head.x;
    nameTag.y = head.y;
    // (While the world draws him its own way, it says how the others are to see him.)
    const seen = sway.hidden && sway.seen && !crossing && s.roomFade > 0.5 ? sway.seen : null;
    if (seen) setPresence(def.id, seen.m, seen.x, seen.y, w.dir, -1, s.room, seen.v ?? 0);
    else if (!nameTag.visible) setPresence(def.id, 'away', w.pos.x, w.pos.y, w.dir, -1, s.room);
    else if (s.mode === 'walk') setPresence(def.id, 'walk', w.pos.x, w.pos.y, w.dir, -1, s.room);
    else setPresence(def.id, 'light', s.orb.x, s.orb.y, w.dir, -1, s.room);

    // Him, his shadow, the glow when the light comes and goes.
    const inRing = s.room === main ? clamp01(1 - Math.hypot(w.pos.x - ring.x, w.pos.y - (ring.y + 40)) / 90) : 0;
    const k = heroScale * depth * (1 - inRing * 0.5);
    const order = 100 + w.pos.y / 10000;
    const onFoot = s.mode !== 'enter' && s.mode !== 'condense' && s.mode !== 'door';
    feetFx.update({
      feet: { x: realmLocal(w.pos.x, w.pos.y)[0], y: realmLocal(w.pos.x, w.pos.y)[1] },
      lift: 0,
      scale: k,
      width: WANDERER.cellW * k,
      visible: inRing < 0.6 && onFoot && s.roomFade > 0.5 && !sway.hidden,
      walking: moving,
      frame: w.frame(),
      order,
      px: scale * zoom * (renderScale.value || three.viewport.dpr),
      dt,
    });
    let cupAt: ReturnType<typeof holdCoffee> = null;
    const [fx, fy] = realmLocal(w.pos.x, w.pos.y);
    if (hero.current) {
      hero.current.visible = onFoot && !sway.hidden;
      poseHero(mats.hero, w);
      cupAt = holdCoffee(mats.hero, w, looks.own, looks.coffee);
      // Sitting (on the train's sofa): lower, his legs folded under him.
      const tall = WANDERER.cellH * k * (sway.sit ? 0.8 : 1);
      hero.current.scale.set(WANDERER.cellW * k, tall, 1);
      hero.current.position.set(fx, fy + 2 + tall / 2, 0);
      hero.current.renderOrder = order;
      mats.hero.uniforms.uOpacity.value = (1 - inRing * 0.8) * s.roomFade;
      // The world on him: its light, its weather.
      const lit = sway.lit ?? {};
      const ease = Math.min(1, dt * 4);
      const want = { tint: lit.tint ?? [1, 1, 1], under: lit.under ?? [0, 0, 0, 0] };
      for (let i = 0; i < 3; i++) lightNow.tint[i] += (want.tint[i] - lightNow.tint[i]) * ease;
      for (let i = 0; i < 4; i++) lightNow.under[i] += (want.under[i] - lightNow.under[i]) * ease;
      lightNow.shiver += ((lit.shiver ?? 0) - lightNow.shiver) * ease;
      lightNow.haze += ((lit.haze ?? 0) - lightNow.haze) * ease;
      lightNow.scarf += ((lit.scarf ?? 1) - lightNow.scarf) * ease;
      const u = mats.hero.uniforms;
      u.uTint.value.set(lightNow.tint[0], lightNow.tint[1], lightNow.tint[2]);
      u.uUnder.value.set(lightNow.under[0], lightNow.under[1], lightNow.under[2], lightNow.under[3]);
      u.uFlashC.value = lit.flash ?? 0;
      u.uShiver.value = lightNow.shiver;
      u.uHaze.value = lightNow.haze;
      u.uAmp.value *= lightNow.scarf;
      // A breath: a little white cloud out in front of his face, carried off.
      if (lit.breath && hero.current.visible && w.dir !== 'up') {
        const face = w.dir === 'left' ? -1 : w.dir === 'right' ? 1 : 0;
        breathFx.puff(fx + face * 9 * k, fy + tall * 0.8, 5, k * 0.8, 0.5);
      }
    }
    const showCup = cupAt && hero.current?.visible && s.roomFade > 0.5 && inRing < 0.6;
    steam.update(showCup && cupAt ? { ...cupAt, x: fx + cupAt.x * k, y: fy + 2 + cupAt.y * k } : null, k, order, scale * zoom * (renderScale.value || three.viewport.dpr), dt);
    breathFx.update({
      feet: { x: 0, y: 0 },
      lift: 0,
      scale: k,
      width: 0,
      visible: false,
      walking: false,
      frame: 0,
      order: order + 0.00001,
      px: scale * zoom * (renderScale.value || three.viewport.dpr),
      dt,
    });
    const portalHover = scene.portal.uniforms.uHover;
    portalHover.value = approach(portalHover.value, onRing || s.mode === 'leaving' || s.mode === 'door' ? 1 : 0, 0.05, delta);
    s.flash = approach(s.flash, 0, 0.02, delta);
    const lit = s.mode === 'enter';
    if (aura.current) {
      const cc = lit ? s.orb : { x: w.pos.x, y: w.pos.y - BODY_CENTER * heroScale };
      aura.current.position.set(...realmLocal(cc.x, cc.y), 0);
      const r = lit ? 230 + Math.sin(t * 20) * 14 : 260 + (1 - s.flash) * 200;
      aura.current.scale.set(r, r, 1);
    }
    mats.aura.uniforms.uIntensity.value = lit ? Math.max(0.9 + Math.sin(t * 17) * 0.08, s.flash * 1.2) : s.flash * 1.2;
  });

  return (
    <>
      <group ref={view}>
        <primitive object={scene.fixed} />
        <group ref={deck}>
          <primitive object={scene.group} />
          <primitive object={feetFx.shadow} />
          <primitive object={feetFx.dust} />
          <primitive object={breathFx.dust} />
          <primitive object={steam.points} />
          <PeersView
            realm={def.id}
            body={mats.hero}
            local={realmLocal}
            scale={heroScale}
            order={(y) => 100 + y / 10000}
            room={peerRoom}
            size={peerSize}
            own={peerOwn}
          />
          <mesh ref={hero} material={mats.hero}>
            <planeGeometry />
          </mesh>
          <mesh ref={aura} material={mats.aura} renderOrder={206}>
            <planeGeometry />
          </mesh>
        </group>
      </group>
      {/* Under the light's own particles (200), over everything else here. */}
      <mesh ref={shade} material={dark} renderOrder={199} visible={false} frustumCulled={false}>
        <planeGeometry />
      </mesh>
    </>
  );
}
