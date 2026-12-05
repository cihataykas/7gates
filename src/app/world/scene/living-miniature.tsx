'use client';

import { useTexture } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { liveShape } from '../../particles/engine/live-shape';
import { shapeOffset } from '../../particles/engine/shape-offset';
import { controls, floatLabel, isTouch, keyHint, learned, NAME_ROOM, nameTag, stick } from './controls';
import { createCreature, CREATURE_SCALE, FORMS, type Creature } from './creatures';
import { BODY_CENTER, morphPoints, ORB, orbPoints, silhouette } from './light';
import { useDialog } from './dialog-store';
import { chunkGeometry } from './chunks';
import DriftingClouds, { CLOUD_DRIFT, SEA_TOP, SKY_CLEAR_SRC } from './sky-clouds';
import { chunkMaterial, glowMaterial, markerMaterial, readAlpha, spriteMaterial, type AlphaMap } from './materials';
import { NavGrid } from './nav';
import { OCCLUDERS, PLATFORM_KINDS, SPRITES, STEPS, WANDERER, type SpriteDef } from './sprites.generated';
import { fitScale, HERO_SCALE, realmLocal } from './realm-common';
import { coffeeSteam, holdCoffee } from './coffee';
import { COFFEE } from './coffee.generated';
import { heroFx, poseHero, WANDERER_SCARF_SRC } from './hero-fx';
import { renderScale } from '../../particles/engine/render-scale';
import { REALMS } from './content';
import { markDrawn, useRealm, type RealmId } from './realm-store';
import PeersView from '../net/peers-view';
import { setPresence } from '../net/presence';
import type { NetRealm } from '../net/protocol';
import { LANDS } from './realms.generated';
import { Walker } from './walker';
import * as sfx from '../audio/sfx';
import { soundState } from '../audio/engine';
import { genesis, genesisSince, GENESIS } from './genesis';
import { GATES, ISLAND_ORIGIN, PLATFORMS, SPIRIT_HOME, SPOTS, START, WORLD, spotAt, type Dir, type Point, type SpotId } from './world-map';

const TREE_MASK_SRC = '/world/sprites/tree_mask.png';

// The painted island scene keeps its own coordinates; this moves its sprites into the world.
const inWorld = (d: SpriteDef): SpriteDef => ({ ...d, x: d.x + ISLAND_ORIGIN.x, y: d.y + ISLAND_ORIGIN.y });
const S = {
  tree: inWorld(SPRITES.tree),
  base: inWorld(SPRITES.island_base),
};
// A small, far sun sitting in the gap of the cloud sea where the sky glows warmest; the clouds in front of it hide its
// lower half, and it lights the clouds around it (see the sunlit effect).
const SUN_AT: Point = { x: 600, y: 1446 };
const SUN_SIZE = 74;
const SUN: SpriteDef = {
  ...SPRITES.sun,
  x: SUN_AT.x - SUN_SIZE / 2,
  y: SUN_AT.y - (SUN_SIZE * SPRITES.sun.h) / SPRITES.sun.w / 2,
  w: SUN_SIZE,
  h: (SUN_SIZE * SPRITES.sun.h) / SPRITES.sun.w,
};
const SUN_RISE = 46; // world px it climbs out of the clouds at the start
// The sky fills the world; the near clouds hug its bottom edge, below the lowest step, so they never hide the stairway.
const SKY_DEF: SpriteDef = { ...SPRITES.sky, x: 0, y: 0, w: WORLD.width, h: WORLD.height };
const CLOUDS_DEF: SpriteDef = { ...SPRITES.clouds_front, x: 0, y: 1700, w: WORLD.width, h: SPRITES.clouds_front.h * 2 };
// Light the clouds of a sprite from the sun: where the sun is in its UVs, and how far the light reaches.
function sunlit(m: THREE.ShaderMaterial, d: SpriteDef, reach: number, power: number) {
  m.uniforms.uSunUv.value.set((SUN_AT.x - d.x) / d.w, 1 - (SUN_AT.y - d.y) / d.h);
  m.uniforms.uSize.value.set(d.w, d.h);
  m.uniforms.uSunReach.value = reach;
  m.uniforms.uSunPower.value = power;
  return m;
}

// Lit lanterns in scene space [x, y, glow size], picked from island_base.
const LANTERNS: [number, number, number][] = [
  [918, 454, 46],
  [985, 454, 46],
  [1050, 454, 46],
  [658, 534, 40],
  [986, 576, 40],
  [1212, 584, 40],
  [1297, 511, 40],
  [1430, 546, 40],
];

// Intro timeline in seconds: the sun rises; the island, the floating platforms (nearest first) and the tree build
// themselves from falling pixels; the steps rise one by one from the island
// outward, then the wanderer drops onto them.
const T = {
  sun: 0.1,
  island: 0.3,
  islandSpan: 1.1,
  platforms: 0.8,
  platformGap: 0.13,
  tree: 0.95,
  lanterns: 2.0,
  steps: 2.2,
  stepGap: 0.11,
};
const HERO_AT = T.steps + STEPS.length * T.stepGap + 0.25;
// With the opening (genesis.tsx), seconds after the bang: the bang's matter gathers into the sun there, which
// ignites (`sunLit`, over `sunFor`); the blast throws the rest of it to the sides and the sun's light runs across
// the sky (`sky`); the matter streams into the clouds (`clouds`), which condense from the sides in (`cloudsIn`);
// then on into the island and the rest, which build as above `lead` after the bang. Before the wanderer stands
// there, the last of it comes down onto his spot (`heroLight` early) and takes his shape (`heroBody` early).
const GEN = (() => {
  const lit = GENESIS.ignite;
  return { lead: lit + 2, sunLit: lit, sunFor: 0.35, sky: lit, skyFor: 1.4, clouds: lit + 0.8, cloudsIn: lit + 1.2, cloudsFor: 1.3, heroLight: 1.1, heroBody: 0.38 };
})();
const ISLAND_MIDDLE: Point = { x: ISLAND_ORIGIN.x + 1050, y: ISLAND_ORIGIN.y + 500 };
const PLATFORM_START = (() => {
  const dist = PLATFORMS.map((p) => Math.hypot(p.x - ISLAND_MIDDLE.x, p.y - ISLAND_MIDDLE.y));
  const rank = dist.map((d) => dist.filter((e) => e < d).length);
  return rank.map((r) => T.platforms + r * T.platformGap);
})();
// Grain size in texels for each kind of sprite that assembles: about a screen pixel each, so they pile up like sand.
const CHUNK = { island: 5, tree: 5, platform: 4, occluder: 3, gate: 7 };

const PARALLAX = { x: 16, y: 9 };
const BLEED = 1.03;
// Y-sorted things (occluders, the wanderer) render between the ground layers and the lights.
const SORTED_BASE = 100;

// Light form: the wanderer becomes an orb of his own particles that flies freely; dropping it turns him back
// into himself in mid-air and he falls to whatever ground is below.
const GRAVITY = 2600; // world px / s²
const DROP_HEIGHT = 90; // how high above a clicked spot the orb stops before he drops onto it

// On foot, a spot whose approach point he is within this many world px of can be used with E (its prompt says how).
const INTERACT_REACH = 120;
const SPOT_VERB: Record<SpotId, string> = { spirit: 'talk', pavilion: 'look inside', tree: 'sit' };

const SPIRIT_LINES = [
  'Ah, a traveler. Welcome to the floating garden.',
  'This island is the workshop of Cihat Aykaş. He builds AI products end to end, from the model to the App Store.',
  'Press space to become light and fly where you like. Press it again to fall back to earth.',
  'And while you are light, press E: light can take any shape it likes.',
];
// The same, said to fingers.
const SPIRIT_LINES_TOUCH = [
  SPIRIT_LINES[0],
  SPIRIT_LINES[1],
  'Tap twice to become light and fly where you like. Tap twice again to fall back to earth.',
  'And while you are light, hold a finger down: light can take any shape it likes.',
];
const PAVILION_LINES = [
  'The pavilion doors are still closed.',
  'When they open, his work will hang on these walls: TalktoFit, Kanıt Reels, the Zen Garden…',
];

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const progress = (t: number, start: number, duration: number) => clamp01((t - start) / duration);
const easeOutCubic = (v: number) => 1 - Math.pow(1 - v, 3);
const easeInOutCubic = (v: number) => (v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2);
// Frame-rate independent approach toward a target; `rate` is the share left after one second.
const approach = (current: number, target: number, rate: number, delta: number) =>
  current + (target - current) * (1 - Math.pow(rate, delta));

// World space (top-left origin, y down) ↔ the world group's local space (centered, y up).
const local = (x: number, y: number) => [x - WORLD.width / 2, WORLD.height / 2 - y] as const;
const center = (d: SpriteDef) => local(d.x + d.w / 2, d.y + d.h / 2);

// Screen point (CSS px, origin at center, y up) to world space through a group's transform.
function toWorld(x: number, y: number, group: THREE.Group): Point {
  return {
    x: (x - group.position.x) / group.scale.x + WORLD.width / 2,
    y: WORLD.height / 2 - (y - group.position.y) / group.scale.y,
  };
}

// World point to screen (CSS px, centered, y up): what the particle field works in.
function toScreen(p: Point, group: THREE.Group): Point {
  const [x, y] = local(p.x, p.y);
  return { x: group.position.x + x * group.scale.x, y: group.position.y + y * group.scale.y };
}

function hits(alpha: AlphaMap, d: SpriteDef, p: Point | null) {
  if (!p) return false;
  const u = p.x - d.x;
  const v = p.y - d.y;
  if (u < 0 || v < 0 || u >= d.w || v >= d.h) return false;
  const ix = Math.floor((u * alpha.width) / d.w);
  const iy = Math.floor((v * alpha.height) / d.h);
  return alpha.data[(iy * alpha.width + ix) * 4 + 3] > 100;
}

// The opening's matter: a sprite's own pixels as points (every few texels that `keep` takes, `max` of them picked
// evenly at random), each in its own color, placed on screen by `place` (from the texel's UV, v down).
function spritePoints(
  map: AlphaMap,
  max: number,
  place: (u: number, v: number) => Point,
  keep: (r: number, g: number, b: number, a: number, v: number) => boolean = (_r, _g, _b, a) => a > 100,
) {
  const stride = Math.max(1, Math.round(Math.sqrt((map.width * map.height) / (max * 6))));
  const found: number[] = [];
  for (let y = 0; y < map.height; y += stride) {
    for (let x = 0; x < map.width; x += stride) {
      const i = (y * map.width + x) * 4;
      const d = map.data;
      if (keep(d[i], d[i + 1], d[i + 2], d[i + 3], y / map.height)) found.push(i);
    }
  }
  const n = Math.min(max, found.length);
  const out = new Float32Array(n * 6);
  for (let k = 0; k < n; k++) {
    const i = found[Math.floor(Math.random() * found.length)];
    const px = (i / 4) % map.width;
    const py = Math.floor(i / 4 / map.width);
    const q = place((px + 0.5) / map.width, (py + 0.5) / map.height);
    out.set([q.x, q.y, map.data[i] / 255, map.data[i + 1] / 255, map.data[i + 2] / 255, 1], k * 6);
  }
  return out;
}

// Matter waiting at the left and right edges of the frame.
function sideBanks(n: number, size: { width: number; height: number }) {
  const out = new Float32Array(n * 6);
  for (let i = 0; i < n; i++) {
    const side = i % 2 ? 1 : -1;
    const x = side * (size.width / 2 - 16 - Math.pow(Math.random(), 1.5) * size.width * 0.14);
    const y = (Math.random() - 0.5) * size.height * 0.85;
    const warm = Math.random();
    out.set([x, y, 0.6 + warm * 0.35, 0.42 + warm * 0.1, 1 - warm * 0.4, 0.55 + Math.random() * 0.35], i * 6);
  }
  return out;
}

const joinPoints = (parts: Float32Array[]) => {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};

const MOVE_KEYS: Record<string, Point> = {
  w: { x: 0, y: -1 },
  arrowup: { x: 0, y: -1 },
  s: { x: 0, y: 1 },
  arrowdown: { x: 0, y: 1 },
  a: { x: -1, y: 0 },
  arrowleft: { x: -1, y: 0 },
  d: { x: 1, y: 0 },
  arrowright: { x: 1, y: 0 },
};

type Mode = 'walk' | 'dissolve' | 'light' | 'condense' | 'fall';
type Gate = (typeof GATES)[number];
// Door islands draw the light in. Within `reach` of an island's edge the pull starts; it grows slowly on its own
// (`rate` per second, more the closer the light is), Space speeds it up `boost` times, steering away undoes it
// (`escape` per second) until `commit`, past which the island has it. Meanwhile the sky dives at the island (see `dive`).
const PULL = { reach: 150, rate: 0.14, boost: 4, escape: 0.6, release: 1.2, commit: 0.82, finish: 0.32, yield: 0.05 };
const UNPULL = 1.9; // seconds the sky takes to pull back out of an island just left
const ORB_DRIFT = 260; // world px/s the light keeps flying out with as it comes back from a realm
const gateCenter = (gate: Gate): Point => {
  const pl = PLATFORMS[gate.platform];
  const kind = PLATFORM_KINDS[pl.kind];
  return { x: pl.x + kind.w / 2, y: pl.y + kind.h * 0.4 };
};
const gateRadius = (gate: Gate) => PLATFORM_KINDS[PLATFORMS[gate.platform].kind].w / 2 + PULL.reach;

// Where the dive into a door island aims (`focus`, world px), where that point sits on screen when it is done
// (`aim`, CSS px from the center, y up), and how far the sky has zoomed by then. An island ends exactly where its
// realm's land will be, at the same size, so the realm can take over without a cut.
function dive(gate: Gate, size: { width: number; height: number }, scale: number) {
  const pl = PLATFORMS[gate.platform];
  const kind = PLATFORM_KINDS[pl.kind];
  const land = LANDS[REALMS[gate.realm].land];
  const fit = fitScale(size);
  const [x, y] = realmLocal(land.x + land.w / 2, land.y + land.h / 2);
  return {
    focus: { x: pl.x + kind.w / 2, y: pl.y + kind.h / 2 },
    aim: { x: x * fit, y: y * fit },
    zoom: (land.w * fit) / (kind.w * scale),
  };
}

// Someone on an island, as seen from the sky: their place on the island's land (realm art coordinates) put onto the
// floating island it is (world coordinates), and how much smaller they are here. The land is the island drawn large
// (and mirrored with it), lined up the same way the dive lines them up, so a light diving in lands where it shows.
function islandInWorld(realm: NetRealm, x: number, y: number) {
  const gate = GATES.find((g) => g.realm === realm);
  if (!gate) return null;
  const pl = PLATFORMS[gate.platform];
  const kind = PLATFORM_KINDS[pl.kind];
  const land = LANDS[REALMS[gate.realm].land];
  return {
    x: pl.x + ((x - land.x) / land.w) * kind.w,
    y: pl.y + ((y - land.y) / land.h) * kind.h,
    k: (HERO_SCALE * kind.w) / land.w,
  };
}

// The themed gates standing on the door islands (see content's gateDoor), seen from the sky: put where each stands on
// its island's land, at the island's size, the same way `islandInWorld` puts people there. They assemble with it.
const ISLAND_GATES = GATES.flatMap((g) => {
  const gate = REALMS[g.realm].door?.gate;
  if (!gate) return [];
  const pl = PLATFORMS[g.platform];
  const kind = PLATFORM_KINDS[pl.kind];
  const land = LANDS[REALMS[g.realm].land];
  const fx = kind.w / land.w;
  const fy = kind.h / land.h;
  return [
    {
      id: g.realm,
      src: gate.src,
      platform: g.platform,
      x: pl.x + (gate.x - gate.w / 2 - land.x) * fx,
      y: pl.y + (gate.y - gate.h - land.y) * fy,
      w: gate.w * fx,
      h: gate.h * fy,
      foot: pl.y + (gate.y - land.y) * fy,
    },
  ];
});

export default function LivingMiniature() {
  const urls = useMemo(
    () => [
      ...Object.values(SPRITES)
        .filter((s) => s.id !== 'hero')
        .map((s) => s.src),
      ...STEPS.map((s) => s.src),
      ...OCCLUDERS.map((s) => s.src),
      ...Object.values(PLATFORM_KINDS).map((s) => s.src),
      WANDERER.src,
      WANDERER.sit.src,
      WANDERER_SCARF_SRC,
      COFFEE.src,
      COFFEE.scarf,
      TREE_MASK_SRC,
      SKY_CLEAR_SRC,
      ...ISLAND_GATES.map((g) => g.src),
    ],
    [],
  );
  const textures = useTexture(urls);
  const size = useThree((s) => s.size);
  const nav = useMemo(() => new NavGrid(), []);

  const { mats, alpha, looks } = useMemo(() => {
    const tex = (src: string) => textures[urls.indexOf(src)];
    // The sky's cloud sea and the near clouds drift sideways; their textures mirror at the edges.
    for (const src of [SKY_CLEAR_SRC, SPRITES.sky.src, SPRITES.clouds_front.src]) {
      tex(src).wrapS = THREE.MirroredRepeatWrapping;
      tex(src).needsUpdate = true;
    }
    const wanderer = spriteMaterial(tex(WANDERER.src), 'scarf');
    wanderer.uniforms.uMask.value = tex(WANDERER_SCARF_SRC);
    const tree = chunkMaterial(tex(SPRITES.tree.src), SPRITES.tree, 'sway', 4);
    tree.uniforms.uMask.value = tex(TREE_MASK_SRC);
    tree.uniforms.uUseMask.value = 1;
    tree.uniforms.uSpan.value = 1.1;
    tree.uniforms.uScatter.value.set(320, 360);
    const base = chunkMaterial(tex(SPRITES.island_base.src), SPRITES.island_base);
    base.uniforms.uGrass.value = 1;
    base.uniforms.uSpan.value = T.islandSpan;
    base.uniforms.uScatter.value.set(380, 460);
    const baseAlpha = readAlpha(tex(SPRITES.island_base.src));
    return {
      mats: {
        sky: sunlit(spriteMaterial(tex(SKY_CLEAR_SRC), 'sunlit'), SKY_DEF, 520, 0.85),
        halo: glowMaterial('#ffc861', 1),
        sun: (() => {
          const m = spriteMaterial(tex(SPRITES.sun.src), 'glow');
          m.uniforms.uMask.value = tex(SPRITES.sky.src);
          m.uniforms.uUseMask.value = 1;
          return m;
        })(),
        tree,
        base,
        platforms: PLATFORMS.map((p) => {
          const m = chunkMaterial(tex(PLATFORM_KINDS[p.kind].src), PLATFORM_KINDS[p.kind]);
          m.uniforms.uSpan.value = 0.6;
          m.uniforms.uScatter.value.set(220, 280);
          m.uniforms.uGrass.value = 1;
          // Mirror through the UVs: a negative scale would turn the quad's back to the camera.
          if (p.flip) {
            m.uniforms.uUvOffset.value.set(1, 0);
            m.uniforms.uUvScale.value.set(-1, 1);
          }
          return m;
        }),
        steps: STEPS.map((s) => spriteMaterial(tex(s.src))),
        gates: ISLAND_GATES.map((g) => chunkMaterial(tex(g.src), g)),
        occluders: OCCLUDERS.map((s) => {
          const m = chunkMaterial(tex(s.src), s);
          m.uniforms.uSpan.value = 0.5;
          m.uniforms.uScatter.value.set(120, 160);
          return m;
        }),
        wanderer,
        sit: spriteMaterial(tex(WANDERER.sit.src), 'sway', 0.6),
        marker: markerMaterial(),
        spirit: glowMaterial('#ffe28a', 0),
        aura: glowMaterial('#ffd36b', 0),
        lanterns: LANTERNS.map(() => glowMaterial('#ffb347', 0)),
        clouds: sunlit(spriteMaterial(tex(SPRITES.clouds_front.src), 'sunlit'), CLOUDS_DEF, 700, 0.7),
      },
      looks: {
        own: { cup: tex(WANDERER.src), mask: tex(WANDERER_SCARF_SRC) },
        coffee: { cup: tex(COFFEE.src), mask: tex(COFFEE.scarf) },
      },
      alpha: {
        sun: readAlpha(tex(SPRITES.sun.src)),
        tree: readAlpha(tex(SPRITES.tree.src)),
        sheet: readAlpha(tex(WANDERER.src)),
        base: baseAlpha,
        // For the opening's matter to land on: the sky's cloud sea, the near clouds, each platform.
        skyClear: readAlpha(tex(SKY_CLEAR_SRC)),
        clouds: readAlpha(tex(SPRITES.clouds_front.src)),
        platforms: (() => {
          const kinds = new Map<string, AlphaMap>();
          return PLATFORMS.map((p) => {
            const src = PLATFORM_KINDS[p.kind].src;
            if (!kinds.has(src)) kinds.set(src, readAlpha(tex(src)));
            return kinds.get(src)!;
          });
        })(),
        gates: GATES.map((g) => readAlpha(tex(PLATFORM_KINDS[PLATFORMS[g.platform].kind].src))),
      },
    };
  }, [textures, urls]);

  // Pieces for everything that assembles itself.
  const geo = useMemo(() => {
    const tex = (src: string) => textures[urls.indexOf(src)];
    const kinds = new Map<string, AlphaMap>();
    const kindAlpha = (src: string) => {
      if (!kinds.has(src)) kinds.set(src, readAlpha(tex(src)));
      return kinds.get(src)!;
    };
    return {
      base: chunkGeometry(alpha.base, CHUNK.island),
      tree: chunkGeometry(alpha.tree, CHUNK.tree),
      platforms: PLATFORMS.map((p) => chunkGeometry(kindAlpha(PLATFORM_KINDS[p.kind].src), CHUNK.platform, p.flip)),
      occluders: OCCLUDERS.map((d) => chunkGeometry(readAlpha(tex(d.src)), CHUNK.occluder)),
      gates: ISLAND_GATES.map((g) => chunkGeometry(readAlpha(tex(g.src)), CHUNK.gate)),
    };
  }, [textures, urls, alpha]);

  useEffect(
    () => () => {
      for (const m of Object.values(mats)) (Array.isArray(m) ? m : [m]).forEach((x) => x.dispose());
    },
    [mats],
  );
  useEffect(
    () => () => {
      for (const g of Object.values(geo)) (Array.isArray(g) ? g : [g]).forEach((x) => x.dispose());
    },
    [geo],
  );

  const root = useRef<THREE.Group>(null);
  const sky = useRef<THREE.Group>(null);
  const world = useRef<THREE.Group>(null);
  const scene = useRef<THREE.Group>(null);
  const front = useRef<THREE.Group>(null);
  const sun = useRef<THREE.Mesh>(null);
  const halo = useRef<THREE.Mesh>(null);
  const wanderer = useRef<THREE.Mesh>(null);
  const sit = useRef<THREE.Mesh>(null);
  const marker = useRef<THREE.Mesh>(null);
  const spirit = useRef<THREE.Mesh>(null);
  const aura = useRef<THREE.Mesh>(null);
  const steps = useRef<(THREE.Mesh | null)[]>([]);

  const walker = useRef(new Walker(START));
  // His shadow and the dust at his feet.
  const feetFx = useMemo(() => heroFx(), []);
  useEffect(() => () => feetFx.dispose(), [feetFx]);
  // The steam off his coffee, if he has one from the city's café.
  const steam = useMemo(() => coffeeSteam(), []);
  useEffect(() => () => steam.dispose(), [steam]);
  const keys = useRef(new Set<string>());
  const touch = useMemo(isTouch, []);
  const pointer = useRef({ x: 0, y: 0, nx: 0, ny: 0, sx: 0, sy: 0, inside: false, down: false, space: false, spaceHeld: false, shift: false });
  const creatures = useRef(new Map<number, Creature>());
  const live = useRef({
    start: -1,
    t: 0,
    touched: false,
    cursor: '',
    sun: 0,
    tree: 0,
    flash: 0,
    mode: 'walk' as Mode,
    modeAt: 0,
    orb: { x: 0, y: 0, vx: 0, vy: 0 },
    orbTarget: null as Point | null,
    autoDrop: false,
    dropTo: null as Point | null,
    pending: null as (() => void) | null,
    fallVy: 0,
    ground: null as Point | null,
    // The door island he is falling onto, if any: it takes him back as light before he lands.
    fallGate: null as Gate | null,
    landAt: -10,
    respawnAt: -10,
    // Which shape the light takes: -1 is the plain orb, otherwise an index into FORMS. `face` turns side views around.
    form: -1,
    face: 1,
    // The shape the light let go of when it gave itself to an island's pull (-1: none), taken again if it gets away.
    yielded: -1,
    spirit: { ...SPIRIT_HOME },
    spiritTarget: { ...SPIRIT_HOME } as Point,
    // Which realm the frame loop last saw.
    lastRealm: 'world' as RealmId,
    // The island drawing the light in and how far (0..1); seconds of Space boost left (a tap, or a click on the
    // island); the island just left, which doesn't pull until the light is out of its reach.
    pull: null as Gate | null,
    pullK: 0,
    // What the camera shows of the pull: follows pullK smoothly (its pace jumps as the light swirls and Space is held),
    // and the island it was diving at, kept until it has pulled all the way back.
    camK: 0,
    camGate: null as Gate | null,
    pullBoost: 0,
    immune: null as Gate | null,
    // Back from a realm: when the sky started pulling back out (-1: it isn't), and where the light came out of the
    // realm's frame (screen) and which way it was flying, to place it once the sky is lined up.
    unpullAt: -1,
    place: null as { from: Point; heading: Point } | null,
    // The sky's scale without any dive (what the light's orb is sized for).
    base: 1,
    // This visit opened with the genesis, and how far its choreography here has got.
    genesis: false,
    gen: 0,
  });
  // How far the opening has condensed the sky's small clouds (read by them every frame). Hidden until this realm's
  // frame first says otherwise: the clouds draw before it, and would flash in over the dark opening for a frame.
  const cloudReveal = useMemo(() => ({ value: 0 }), []);

  useEffect(() => {
    const p = pointer.current;
    const onUi =(e: Event) => e.target instanceof Element && !!e.target.closest('a, button, .dialog-box, .touch-ui');
    const move = (e: PointerEvent) => {
      p.x = e.clientX - window.innerWidth / 2;
      p.y = window.innerHeight / 2 - e.clientY;
      p.nx = (e.clientX / window.innerWidth) * 2 - 1;
      p.ny = (e.clientY / window.innerHeight) * 2 - 1;
      p.inside = true;
    };
    const down = (e: PointerEvent) => {
      move(e);
      if (!onUi(e)) p.down = true;
    };
    const leave = () => {
      p.inside = false;
    };
    const keydown = (e: KeyboardEvent) => {
      // Inside a realm the keys are the realm's; typing (a name, later chat) is nobody's.
      if (useRealm.getState().realm !== 'world') return;
      if (e.target instanceof Element && e.target.closest('input, textarea, [contenteditable]')) return;
      const k = e.key.toLowerCase();
      const { dialog, advance } = useDialog.getState();
      if (dialog) {
        if (k === 'escape') advance();
        return;
      }
      if (k === ' ') {
        if (!e.repeat) p.space = true;
        p.spaceHeld = true;
        e.preventDefault();
      }
      if (k === 'e' && !e.repeat) p.shift = true;
      if (MOVE_KEYS[k]) {
        keys.current.add(k);
        e.preventDefault();
      }
    };
    const keyup = (e: KeyboardEvent) => {
      keys.current.delete(e.key.toLowerCase());
      if (e.key === ' ') p.spaceHeld = false;
    };
    const blur = () => {
      keys.current.clear();
      p.spaceHeld = false;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerdown', down);
    window.addEventListener('keydown', keydown);
    window.addEventListener('keyup', keyup);
    window.addEventListener('blur', blur);
    document.documentElement.addEventListener('pointerleave', leave);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerdown', down);
      window.removeEventListener('keydown', keydown);
      window.removeEventListener('keyup', keyup);
      window.removeEventListener('blur', blur);
      document.documentElement.removeEventListener('pointerleave', leave);
      document.body.style.cursor = '';
    };
  }, []);

  // Become light: dissolve into his own particles where he stands. With a target, fly there and drop on arrival.
  const becomeLight = (target?: Point, then?: () => void) => {
    const s = live.current;
    const w = walker.current;
    const g = world.current;
    // On foot, or (drawn back into a door island) still falling through the air.
    if (!g || (s.mode !== 'walk' && s.mode !== 'fall')) return;
    w.path = [];
    w.sitting = false;
    const feet = toScreen(w.pos, g);
    shapeOffset.x = feet.x;
    shapeOffset.y = feet.y;
    morphPoints({ kind: 'points', points: silhouette(alpha.sheet, w.dir, w.frame(), g.scale.x), pointSize: 1.6, teleport: true, jitter: 0.4 });
    s.mode = 'dissolve';
    s.modeAt = s.t;
    s.form = -1;
    s.yielded = -1;
    s.orb = { x: w.pos.x, y: w.pos.y - BODY_CENTER, vx: 0, vy: -200 };
    s.orbTarget = target ? { x: target.x, y: target.y - BODY_CENTER - DROP_HEIGHT } : null;
    s.autoDrop = !!target;
    s.dropTo = target ?? null;
    s.pending = then ?? null;
  };

  // Leave light form: gather back into his body in mid-air, then fall to the ground below (if any).
  const drop = () => {
    const s = live.current;
    const w = walker.current;
    const g = world.current;
    if (!g || s.mode !== 'light') return;
    const onto = s.autoDrop ? s.dropTo : null;
    w.pos = { x: onto ? onto.x : s.orb.x, y: s.orb.y + BODY_CENTER };
    w.face('down');
    const feet = toScreen(w.pos, g);
    shapeOffset.x = feet.x;
    shapeOffset.y = feet.y;
    morphPoints({ kind: 'points', points: silhouette(alpha.sheet, 'down', 0, g.scale.x), pointSize: 1.6, jitter: 0.4 });
    // Flying to a spot: land right on it. Otherwise: whatever is below.
    s.ground = onto ?? nav.groundBelow(w.pos);
    // A door island never lets him land on it: he would only be drawn in (see the fall).
    s.fallGate = s.ground ? gateUnder(s.ground) : null;
    s.dropTo = null;
    s.form = -1;
    s.yielded = -1;
    s.mode = 'condense';
    s.modeAt = s.t;
    s.flash = 0.8;
  };

  // The door island whose land is at `q` (its own alpha, mirrored with the island), if any.
  const gateUnder = (q: Point) =>
    GATES.find((x, i) => {
      const pl = PLATFORMS[x.platform];
      const kind = PLATFORM_KINDS[pl.kind];
      const at = pl.flip ? { x: 2 * pl.x + kind.w - q.x, y: q.y } : q;
      return hits(alpha.gates[i], { ...kind, id: '', ...pl }, at);
    }) ?? null;

  // Go somewhere: walk when there is a path, otherwise fly there as light and drop onto it.
  const travel = (to: Point, then?: () => void) => {
    const s = live.current;
    if (s.mode === 'light') {
      s.orbTarget = { x: to.x, y: to.y - BODY_CENTER - DROP_HEIGHT };
      s.autoDrop = true;
      s.dropTo = to;
      s.pending = then ?? null;
      return;
    }
    if (s.mode !== 'walk') return;
    if (!walker.current.goTo(nav, to, then)) becomeLight(to, then);
  };

  // Light takes its next shape (or, given `to`, that one: -1 is the orb): from the orb through every form in FORMS and
  // back to the orb. Particles fly from the old shape into the new.
  const shapeshift = (to?: number) => {
    const s = live.current;
    const g = world.current;
    if (!g || s.mode !== 'light') return;
    s.form = to ?? (s.form + 1 < FORMS.length ? s.form + 1 : -1);
    s.flash = 0.7;
    sfx.shapeshift(s.form);
    if (s.form < 0) {
      morphPoints({ kind: 'points', points: orbPoints(s.base), pointSize: 1.8, jitter: 0 });
      return;
    }
    let c = creatures.current.get(s.form);
    if (!c) {
      c = createCreature(FORMS[s.form]);
      creatures.current.set(s.form, c);
    }
    c.update({ t: s.t, speed: 0, vx: s.orb.vx, vy: s.orb.vy, face: s.face }, g.scale.x * CREATURE_SCALE);
    morphPoints({ kind: 'points', points: c.points, pointSize: 1.6, jitter: 0.9, live: true });
  };

  // Go to a spot, then do its thing.
  const visit = (id: (typeof SPOTS)[number]['id']) => {
    const spot = SPOTS.find((s) => s.id === id)!;
    const w = walker.current;
    const s = live.current;
    travel(spot.approach, () => {
      w.face(spot.face);
      const { say } = useDialog.getState();
      if (id === 'tree') w.sitting = true;
      if (id === 'pavilion') say('Pavilion', PAVILION_LINES);
      if (id === 'spirit') {
        s.spiritTarget = { x: w.pos.x + 38, y: w.pos.y - 150 };
        say('The spirit', touch ? SPIRIT_LINES_TOUCH : SPIRIT_LINES, () => {
          s.spiritTarget = { ...SPIRIT_HOME };
        });
      }
    });
  };

  // Head for a door island: as light, straight at it, and let it draw you in (fast, since you chose it).
  const enterGate = (gate: Gate) => {
    const s = live.current;
    if (s.mode === 'walk') becomeLight();
    if (s.mode !== 'dissolve' && s.mode !== 'light') return;
    s.orbTarget = gateCenter(gate);
    s.autoDrop = false;
    s.dropTo = null;
    s.pending = null;
    s.immune = null;
    s.pullBoost = 30;
  };

  // Back from a realm: the sky starts dived into the island just left, lined up with the realm's last frame, and
  // pulls back out while the light flies on the way it was going (or he steps out of the moon gate).
  const arrive = (from: RealmId) => {
    const s = live.current;
    const w = walker.current;
    const g = world.current;
    const gate = GATES.find((x) => x.realm === from);
    if (!g) return;
    if (!gate) {
      // Lost in a world (not back through a gate): born again on the main island, dropping onto the stairway.
      w.pos = { ...START };
      w.face('up');
      w.sitting = false;
      w.path = [];
      s.pull = s.immune = null;
      s.pullK = 0;
      s.mode = 'walk';
      s.modeAt = s.respawnAt = s.t;
      s.pending = null;
      s.place = null;
      morphPoints({ kind: 'idle' });
      return;
    }
    const crossing = useRealm.getState().crossing;
    s.pull = gate;
    s.pullK = 1;
    s.pullBoost = 0;
    s.unpullAt = s.t + 0.1;
    s.immune = gate;
    s.touched = true;
    w.sitting = false;
    s.mode = 'light';
    s.modeAt = s.t;
    s.form = -1;
    s.yielded = -1;
    s.place = {
      from: crossing?.from ?? { x: 0, y: 0 },
      heading: crossing?.heading ?? { x: 0, y: 1 },
    };
  };

  useFrame((three, delta) => {
    const s = live.current;
    const p = pointer.current;
    const w = walker.current;
    if (s.start < 0) {
      s.start = three.clock.elapsedTime;
      s.genesis = genesis.mode !== 'off';
    }
    // With the opening, the world's own timeline waits at its start in the dark and runs from the bang (`lead` later
    // the island starts building); `gs` is the time since the bang (long past without the opening).
    const since = genesisSince();
    const gs = !s.genesis ? 1e4 : since === null ? -1 : since;
    const t = (s.t = !s.genesis ? three.clock.elapsedTime - s.start : since === null ? -GEN.lead : since - GEN.lead);
    const g = world.current;
    if (!sky.current || !g || !front.current || !scene.current || !root.current) return;
    const { dialog } = useDialog.getState();
    const { realm, crossing } = useRealm.getState();

    // Elsewhere: the sky world sleeps (hidden, deaf) until the visitor comes back.
    const active = realm === 'world';
    root.current.visible = active;
    if (!active) {
      // The prompts are the realm's now (cleared once, on the way out, so this never fights the realm over them).
      if (s.lastRealm === 'world') keyHint.visible = floatLabel.visible = nameTag.visible = false;
      s.lastRealm = realm;
      p.down = p.space = p.shift = false;
      s.pull = s.camGate = null;
      s.pullK = s.camK = 0;
      if (s.cursor) document.body.style.cursor = s.cursor = '';
      return;
    }
    if (s.lastRealm !== 'world') {
      arrive(s.lastRealm);
      s.lastRealm = 'world';
    }
    const dt = Math.min(delta, 0.05);
    soundState.light = s.mode === 'light' || s.mode === 'dissolve';
    soundState.pull = s.pull && s.unpullAt < 0 && s.mode === 'light' ? s.pullK : 0;

    // The whole world fits the viewport (cover), with a touch of pointer parallax; the island floats up at first.
    p.sx = approach(p.sx, p.nx, 0.05, delta);
    p.sy = approach(p.sy, p.ny, 0.05, delta);
    const scale = (s.base = Math.max(size.width / WORLD.width, size.height / WORLD.height) * BLEED);
    // Back from a realm, the sky pulls back out of the island it left.
    if (s.unpullAt >= 0 && s.pull) {
      const u = clamp01((t - s.unpullAt) / UNPULL);
      s.pullK = 1 - easeInOutCubic(u);
      if (u >= 1) {
        s.unpullAt = -1;
        s.pull = null;
        s.pullK = 0;
      }
    }
    // An island drawing the light in dives at it: the sky zooms (evenly, so the dive never slows) while the island
    // slides to where its realm's land will be; at the end they line up and the realm takes over.
    if (s.pull) s.camGate = s.pull;
    if (s.unpullAt >= 0) s.camK = s.pullK;
    else {
      s.camK = approach(s.camK, s.pull ? s.pullK : 0, 0.03, delta);
      if (s.pull && s.pullK >= 1 && s.camK > 0.985) s.camK = 1;
    }
    if (!s.pull && s.camK < 0.001) s.camGate = null;
    const pk = s.camGate ? s.camK : 0;
    const m = pk * pk * (3 - 2 * pk);
    const d = s.camGate ? dive(s.camGate, size, scale) : null;
    const zoom = d ? Math.pow(d.zoom, Math.pow(pk, 1.6)) : 1;
    const [focusX, focusY] = d ? local(d.focus.x, d.focus.y) : [0, 0];
    const aim = d?.aim ?? { x: 0, y: 0 };
    sky.current.position.set(-p.sx * PARALLAX.x * 0.3 * (1 - m), p.sy * PARALLAX.y * 0.3 * (1 - m), 0);
    sky.current.scale.setScalar(scale);
    g.scale.setScalar(scale * zoom);
    g.position.set(
      -p.sx * PARALLAX.x * (1 - m) + (aim.x - focusX * scale * zoom) * m,
      (p.sy * PARALLAX.y + Math.sin(t * 0.6) * 2) * (1 - m) + (aim.y - focusY * scale * zoom) * m,
      0,
    );
    scene.current.position.y = -(1 - easeOutCubic(progress(t, T.island, 1.8))) * 50;
    // The near clouds ride with the dive and thin away (the realm has its own).
    front.current.position.set(
      (-p.sx * PARALLAX.x * 1.5 + Math.sin(t * 0.07) * 8) * (1 - m) + (aim.x - focusX * scale * zoom) * m,
      p.sy * PARALLAX.y * 1.5 * (1 - m) + (aim.y - focusY * scale * zoom) * m,
      0,
    );
    front.current.scale.setScalar(scale * zoom);
    mats.clouds.uniforms.uOpacity.value = 1 - m;

    // Just back from a realm: the light comes out where it left the realm's frame, still flying the same way.
    if (s.place) {
      const { from, heading } = s.place;
      s.place = null;
      const o = toWorld(from.x, from.y, g);
      const len = Math.hypot(heading.x, heading.y) || 1;
      s.orb = { x: o.x, y: o.y, vx: (heading.x / len) * ORB_DRIFT, vy: (-heading.y / len) * ORB_DRIFT };
      shapeOffset.x = from.x;
      shapeOffset.y = from.y;
      morphPoints({ kind: 'points', points: orbPoints(scale), pointSize: 1.8, jitter: 0 });
      s.orbTarget = null;
      s.autoDrop = false;
      s.dropTo = null;
      s.pending = null;
    }
    markDrawn('world');

    const input = { x: stick.x, y: stick.y };
    keys.current.forEach((k) => {
      input.x += MOVE_KEYS[k]?.x ?? 0;
      input.y += MOVE_KEYS[k]?.y ?? 0;
    });

    // Pointer, in world space, tested against each sprite's own alpha.
    const at = p.inside ? toWorld(p.x, p.y, g) : null;
    const skyAt = p.inside ? toWorld(p.x, p.y, sky.current) : null;
    const spot = at ? spotAt(at) : undefined;
    const ground = at ? nav.nearest(at, 30) : null;
    const onSun = hits(alpha.sun, SUN, skyAt);
    const gate = spot
      ? undefined
      : GATES.find((x, i) => {
          // A mirrored island's alpha is read mirrored.
          const pl = PLATFORMS[x.platform];
          const kind = PLATFORM_KINDS[pl.kind];
          const q = at && pl.flip ? { x: 2 * pl.x + kind.w - at.x, y: at.y } : at;
          return hits(alpha.gates[i], { ...kind, id: '', ...pl }, q);
        });
    const ready = t >= HERO_AT + 0.6 && !dialog && !crossing;
    const steerable = ready && (s.mode === 'walk' || s.mode === 'light');

    // The spot he has come up to on foot, if any (the nearest).
    let near: (typeof SPOTS)[number] | undefined;
    if (steerable && s.mode === 'walk' && !w.sitting) {
      let best = INTERACT_REACH;
      for (const sp of SPOTS) {
        const d = Math.hypot(w.pos.x - sp.approach.x, w.pos.y - sp.approach.y);
        if (d < best) {
          best = d;
          near = sp;
        }
      }
    }

    const cursor = !steerable ? '' : s.mode === 'light' || spot || gate || ground || onSun ? 'pointer' : '';
    // The door island under the pointer names itself.
    floatLabel.visible = !!gate && steerable;
    if (gate && floatLabel.visible) {
      const pl = PLATFORMS[gate.platform];
      const top = toScreen({ x: pl.x + PLATFORM_KINDS[pl.kind].w / 2, y: pl.y + 6 }, g);
      floatLabel.x = top.x;
      floatLabel.y = top.y;
      floatLabel.title = gate.title;
      floatLabel.sub = gate.sub;
    }
    // While an island pulls, it says how to go with it or get away.
    if (s.pull && s.unpullAt < 0 && s.pullK > 0.03 && s.pullK < PULL.commit && !dialog && !crossing) {
      const pl = PLATFORMS[s.pull.platform];
      const top = toScreen({ x: pl.x + PLATFORM_KINDS[pl.kind].w / 2, y: pl.y + 6 }, g);
      floatLabel.visible = true;
      floatLabel.x = top.x;
      floatLabel.y = top.y;
      floatLabel.title = s.pull.title;
      floatLabel.sub = touch ? 'double tap to dive in · steer away to stay out' : 'Hold Space to dive in · steer away to stay out';
    }
    if (cursor !== s.cursor) document.body.style.cursor = s.cursor = cursor;

    if (p.down) {
      p.down = false;
      if (onSun) s.sun = 2.2;
      if (steerable && at) {
        s.touched = true;
        if (spot) visit(spot.id);
        else if (gate) enterGate(gate);
        // On a touch screen only the joystick moves him: a tap on bare ground or sky is nothing.
        else if (touch) {
          // (nothing)
        } else if (ground) travel(ground);
        else if (s.mode === 'light') {
          s.orbTarget = { x: at.x, y: at.y };
          s.autoDrop = false;
          s.pending = null;
        }
      }
    }
    // Space toggles light form; on foot with nothing else to do it simply lifts him into the air as light.
    // The Space prompt, clicked or tapped, is the same.
    if (p.space || controls.light) {
      p.space = false;
      controls.light = false;
      if (steerable) {
        s.touched = true;
        if (s.mode === 'light' && s.pull && s.pullK > 0.02) s.pullBoost = Math.max(s.pullBoost, 1.2);
        else if (s.mode === 'walk') {
          learned.light = true;
          becomeLight();
        } else drop();
      }
    }

    // E (or the hint button) changes the light's shape; on foot it uses the spot he has come up to.
    const eKey = p.shift;
    p.shift = false;
    if (eKey || controls.shift) {
      controls.shift = false;
      if (steerable && s.mode === 'light' && s.yielded < 0) {
        s.touched = true;
        shapeshift();
      }
    }
    if (eKey || controls.interact) {
      controls.interact = false;
      if (near) {
        s.touched = true;
        visit(near.id);
      }
    }

    // On foot.
    if (s.mode === 'walk' && !dialog) w.update(dt, nav, crossing ? { x: 0, y: 0 } : input);

    // Light form, stage by stage.
    if (s.mode === 'dissolve') {
      shapeOffset.x = toScreen(w.pos, g).x;
      shapeOffset.y = toScreen(w.pos, g).y;
      if (t - s.modeAt >= ORB.gather) {
        morphPoints({ kind: 'points', points: orbPoints(s.base), pointSize: 1.8, jitter: 0 });
        s.mode = 'light';
        s.modeAt = t;
      }
    }
    if (s.mode === 'light') {
      const o = s.orb;
      let ax = 0;
      let ay = 0;
      // Where the light may go: on screen (the world is wider than narrow windows) and inside the world.
      const lo = toWorld(-size.width / 2 + 50, size.height / 2 - 70, g);
      const hi = toWorld(size.width / 2 - 50, -size.height / 2 + 50, g);
      const minX = Math.max(0, lo.x) + 60;
      const maxX = Math.min(WORLD.width, hi.x) - 60;
      const minY = Math.max(0, lo.y) + 60;
      const maxY = Math.min(WORLD.height, hi.y) - 60;
      if ((input.x || input.y) && !dialog && !crossing) {
        s.orbTarget = null;
        s.autoDrop = false;
        const len = Math.hypot(input.x, input.y);
        ax = (input.x / len) * ORB.accel;
        ay = (input.y / len) * ORB.accel;
      } else if (s.orbTarget) {
        const dx = Math.min(maxX, Math.max(minX, s.orbTarget.x)) - o.x;
        const dy = Math.min(maxY, Math.max(minY, s.orbTarget.y)) - o.y;
        const d = Math.hypot(dx, dy);
        const want = Math.min(ORB.speed, d * 4);
        ax = ((dx / (d || 1)) * want - o.vx) * 8;
        ay = ((dy / (d || 1)) * want - o.vy) * 8;
        if (d < 14) {
          s.orbTarget = null;
          if (s.autoDrop) drop();
        }
      } else {
        // No input: drift to a hover with a gentle bob (slowly, while it is still coming out of a realm).
        const brake = s.unpullAt >= 0 ? 0.7 : 4;
        ax = -o.vx * brake;
        ay = -o.vy * brake + Math.sin(t * 3) * 40;
      }
      // Door islands draw the light in: toward the middle and around it, so it spirals; past `commit` it can't get out.
      if (s.mode === 'light' && !dialog && !crossing && s.unpullAt < 0) {
        let near: Gate | null = null;
        let nearD = Infinity;
        for (const gate of GATES) {
          const c = gateCenter(gate);
          const d = Math.hypot(c.x - o.x, c.y - o.y);
          if (s.immune === gate) {
            if (d > gateRadius(gate)) s.immune = null;
            continue;
          }
          if (d < gateRadius(gate) && d < nearD) {
            near = gate;
            nearD = d;
          }
        }
        if (near && near !== s.pull && s.pullK < 0.05) s.pull = near;
        const gate = s.pull;
        if (gate) {
          const c = gateCenter(gate);
          const dx = c.x - o.x;
          const dy = c.y - o.y;
          const d = Math.hypot(dx, dy) || 1;
          const R = gateRadius(gate);
          const close = clamp01(1 - d / R);
          const steering = (input.x !== 0 || input.y !== 0) && input.x * dx + input.y * dy < 0;
          const leaving = (o.vx * dx + o.vy * dy) / d < -80;
          s.pullBoost = Math.max(0, s.pullBoost - dt);
          const boost = p.spaceHeld || s.pullBoost > 0 ? PULL.boost : 1;
          if (d > R && s.pullK < PULL.commit) s.pullK = Math.max(0, s.pullK - PULL.release * dt);
          else if ((steering || leaving) && s.pullK < PULL.commit) s.pullK = Math.max(0, s.pullK - PULL.escape * dt);
          // Past the commit point it goes on at an even pace, so the last of the dive never stutters.
          else if (s.pullK >= PULL.commit) s.pullK = Math.min(1, s.pullK + PULL.finish * dt);
          else s.pullK = Math.min(1, s.pullK + PULL.rate * boost * (0.4 + 0.6 * close) * dt);
          const k = s.pullK;
          const strength = (520 + 2600 * k) * (0.5 + 0.5 * close) * (boost > 1 ? 1.5 : 1);
          const swirl = 0.5 * (1 - close);
          ax += (dx / d) * strength - (dy / d) * strength * swirl;
          ay += (dy / d) * strength + (dx / d) * strength * swirl;
          // Only pure light is drawn into an island: the moment a creature gives itself to the pull (it is drawn in
          // and not fighting it) it lets go of its shape; if it fights its way back out, it takes that shape again.
          const yielding = d <= R && !steering && !leaving && k >= PULL.yield;
          if (yielding && s.form >= 0) {
            s.yielded = s.form;
            shapeshift(-1);
          } else if (s.yielded >= 0 && k < PULL.yield) {
            const was = s.yielded;
            s.yielded = -1;
            shapeshift(was);
          }
          if (k >= PULL.commit) {
            s.orbTarget = null;
            ax -= o.vx * 3;
            ay -= o.vy * 3;
          }
          if (k >= 1 && s.camK >= 1) useRealm.getState().cross(gate.realm, toScreen(o, g), 'seamless');
          else if (k <= 0 && d > R) s.pull = null;
        }
      }
      if (s.mode === 'light') {
        o.vx += ax * dt;
        o.vy += ay * dt;
        const v = Math.hypot(o.vx, o.vy);
        if (v > ORB.speed) {
          o.vx *= ORB.speed / v;
          o.vy *= ORB.speed / v;
        }
        // The edges of the frame stop it; from outside them (just back from a realm, as the sky pulls back) it is
        // free until the sky is still, then drawn gently back in.
        let nx = o.x + o.vx * dt;
        let ny = o.y + o.vy * dt;
        if (s.unpullAt < 0) {
          const cx = Math.min(maxX, Math.max(minX, o.x));
          const cy = Math.min(maxY, Math.max(minY, o.y));
          if (cx === o.x && (nx < minX || nx > maxX)) (nx = Math.min(maxX, Math.max(minX, nx))), (o.vx = 0);
          else if (cx !== o.x) o.vx += (cx - o.x) * 8 * dt;
          if (cy === o.y && (ny < minY || ny > maxY)) (ny = Math.min(maxY, Math.max(minY, ny))), (o.vy = 0);
          else if (cy !== o.y) o.vy += (cy - o.y) * 8 * dt;
        }
        o.x = nx;
        o.y = ny;
        const c = toScreen(o, g);
        shapeOffset.x = c.x;
        shapeOffset.y = c.y;
        // A creature form moves its limbs with the flight: faster beats and strides the faster it goes, and it
        // turns to face where it is heading.
        const creature = s.form >= 0 ? creatures.current.get(s.form) : undefined;
        if (creature) {
          if (Math.abs(o.vx) > 40) s.face = approach(s.face, Math.sign(o.vx), 0.0004, delta);
          const speed = clamp01(Math.hypot(o.vx, o.vy) / ORB.speed);
          creature.update({ t, speed, vx: o.vx, vy: o.vy, face: s.face }, g.scale.x * CREATURE_SCALE);
          liveShape.dirty = true;
        }
      }
    }
    // The E prompt floats over the light form once it has formed; until he has first become light by the visitor's
    // own hand, the Space prompt floats over him on foot (over the "click around" arrow while that still shows).
    const creatureTop = s.form >= 0 ? (creatures.current.get(s.form)?.top ?? 0) * CREATURE_SCALE : ORB.radius;
    const shiftHint = s.mode === 'light' && t - s.modeAt > 0.35 && !dialog && !crossing && s.pullK < 0.05;
    const lightHint = !learned.light && s.mode === 'walk' && !w.sitting && t >= HERO_AT + 1.4 && !dialog && !crossing;
    const useHint = !!near && t >= HERO_AT + 0.6;
    keyHint.visible = shiftHint || useHint || lightHint;
    if (near && useHint) {
      keyHint.kind = 'interact';
      keyHint.label = SPOT_VERB[near.id];
      const h = near.hit;
      const at = toScreen(h.kind === 'rect' ? { x: (h.x0 + h.x1) / 2, y: h.y0 - 8 } : { x: h.x, y: h.y - h.r - 8 }, g);
      keyHint.x = at.x;
      keyHint.y = at.y;
    } else if (shiftHint) {
      keyHint.kind = 'shift';
      const at = toScreen({ x: s.orb.x, y: s.orb.y - creatureTop - 26 }, g);
      keyHint.x = at.x;
      keyHint.y = at.y;
    } else if (lightHint) {
      keyHint.kind = 'light';
      const at = toScreen({ x: w.pos.x, y: w.pos.y - WANDERER.cellH - (s.touched ? 14 : 52) }, g);
      keyHint.x = at.x;
      keyHint.y = at.y;
    }
    // The visitor's name over his head (over the light, while he is light); prompts over him clear it.
    const lit = s.mode === 'light' || s.mode === 'dissolve';
    const head = lit
      ? toScreen({ x: s.orb.x, y: s.orb.y - creatureTop - 4 }, g)
      : toScreen({ x: w.pos.x, y: w.pos.y - WANDERER.cellH + 2 }, g);
    nameTag.visible = t >= HERO_AT && !crossing && !(s.mode === 'fall' && !s.ground);
    nameTag.x = head.x;
    nameTag.y = head.y;
    if (keyHint.visible && keyHint.kind !== 'interact') keyHint.y += NAME_ROOM;
    // What the other travelers see of him: where he stands (or sits), or the light while he flies.
    if (!nameTag.visible) setPresence('world', 'away', w.pos.x, w.pos.y, w.dir);
    else if (lit) setPresence('world', 'light', s.orb.x, s.orb.y, w.dir, s.form);
    else setPresence('world', w.sitting ? 'sit' : 'walk', w.pos.x, w.pos.y, w.dir);
    if (s.mode === 'condense') {
      const feet = toScreen(w.pos, g);
      shapeOffset.x = feet.x;
      shapeOffset.y = feet.y;
      if (t - s.modeAt >= ORB.condense) {
        // Whole again, in mid-air: the sprite takes over, the particles let go, and gravity does the rest.
        morphPoints({ kind: 'idle' });
        s.mode = 'fall';
        s.modeAt = t;
        s.fallVy = 0;
      }
    }
    // Falling toward a door island: before he gets there, it takes him back into light and draws him in.
    if (s.mode === 'fall' && s.fallGate && t - s.modeAt > 0.16) {
      const gate = s.fallGate;
      s.fallGate = null;
      s.ground = null;
      becomeLight();
      enterGate(gate);
    }
    if (s.mode === 'fall') {
      s.fallVy += GRAVITY * dt;
      w.pos = { x: w.pos.x, y: w.pos.y + s.fallVy * dt };
      if (s.ground && w.pos.y >= s.ground.y) {
        w.pos = { ...s.ground };
        s.mode = 'walk';
        s.landAt = t;
        feetFx.puff(...local(w.pos.x, w.pos.y), 12, 1, 1.4);
        s.flash = Math.max(s.flash, 0.35);
        const then = s.pending;
        s.pending = null;
        then?.();
      } else if (!s.ground && w.pos.y > WORLD.height + 200) {
        // Fell through the clouds: come back down onto the stairway.
        w.pos = { ...START };
        w.face('up');
        s.mode = 'walk';
        s.respawnAt = t;
        s.pending = null;
      }
    }

    s.sun = approach(s.sun, onSun ? 1 : 0, 0.05, delta);
    s.tree = approach(s.tree, hits(alpha.tree, S.tree, at) || w.sitting ? 1 : 0, 0.2, delta);

    // Sun: climbs out of the cloud sea, breathes, and its rays turn; hovering or clicking flares it. The sky's own
    // clouds hide whatever part of it is behind them, and the light it throws on the clouds swells with it.
    // With the opening it doesn't rise: it lights where the matter gathered.
    const sunIn = s.genesis ? easeOutCubic(progress(gs, GEN.sunLit, GEN.sunFor)) : easeOutCubic(progress(t, T.sun, 2.2));
    const sunDrop = s.genesis ? 0 : (1 - sunIn) * SUN_RISE;
    mats.sun.uniforms.uOpacity.value = s.genesis ? sunIn : 1;
    // The opening: the sun's light spreads over the dark, then the clouds condense out of it.
    const cloudRise = s.genesis ? progress(gs, GEN.cloudsIn, GEN.cloudsFor) : 1;
    mats.sky.uniforms.uRise.value.set(s.genesis ? progress(gs, GEN.sky, GEN.skyFor) : 1, cloudRise, 0);
    mats.clouds.uniforms.uRise.value.set(1, s.genesis ? progress(gs, GEN.cloudsIn + 0.2, GEN.cloudsFor) : 1, 1);
    cloudReveal.value = cloudRise;
    if (s.genesis && gs < GENESIS.skip * 0.5) {
      // The bang's matter makes the world, one thing after another (screen points: the field's offset stays 0).
      const heroAt = GEN.lead + HERO_AT;
      const go = (pts: Float32Array, size = 1.6, jitter = 0.4) => {
        shapeOffset.x = 0;
        shapeOffset.y = 0;
        morphPoints({ kind: 'points', points: pts, pointSize: size, jitter });
      };
      // Where the sun will be, for the opening's gathering (genesis.tsx).
      const sc = toScreen(SUN_AT, sky.current);
      genesis.sunAt.x = sc.x;
      genesis.sunAt.y = sc.y;
      genesis.sunR = (SUN_SIZE * scale) / 2;
      // It ignites: the sun keeps a hot ball of it, and the blast throws the rest out to the left and right edges.
      if (s.gen === 0 && gs >= GEN.sunLit) {
        s.gen = 1;
        const c = toScreen(SUN_AT, sky.current);
        const sunPts = orbPoints((SUN_SIZE * scale) / 52);
        for (let i = 0; i < sunPts.length; i += 6) {
          sunPts[i] += c.x;
          sunPts[i + 1] += c.y;
        }
        go(joinPoints([sunPts.slice(0, 700 * 6), sideBanks(1700, size)]), 1.6, 0.3);
      }
      // From the sides (and off the sun, now lit) it streams into the clouds.
      if (s.gen === 1 && gs >= GEN.clouds) {
        s.gen = 2;
        sfx.cloudsForm();
        const skyAt = (d: SpriteDef, grp: THREE.Group) => (u: number, v: number) => toScreen({ x: d.x + u * d.w, y: d.y + v * d.h }, grp);
        go(
          joinPoints([
            spritePoints(alpha.skyClear, 1700, skyAt(SKY_DEF, sky.current), (r, _g, b, a, v) => a > 100 && v > 0.5 && b / Math.max(r, 1) > 0.42),
            spritePoints(alpha.clouds, 1100, skyAt(CLOUDS_DEF, front.current)),
          ]),
          1.5,
          0.6,
        );
      }
      // On into the islands, as they build.
      if (s.gen === 2 && gs >= GEN.lead + T.island - 0.3) {
        s.gen = 3;
        sfx.islandsForm(T.steps - T.island + 0.3);
        const lift = scene.current.position.y * g.scale.x;
        const onIsland = (d: SpriteDef, flip = false) => (u: number, v: number) => {
          const q = toScreen({ x: d.x + (flip ? 1 - u : u) * d.w, y: d.y + v * d.h }, g);
          return { x: q.x, y: q.y + lift };
        };
        go(
          joinPoints([
            spritePoints(alpha.base, 1300, onIsland(S.base)),
            spritePoints(alpha.tree, 600, onIsland(S.tree)),
            ...PLATFORMS.map((pl, i) =>
              spritePoints(alpha.platforms[i], 160, (u, v) => {
                const kind = PLATFORM_KINDS[pl.kind];
                return toScreen({ x: pl.x + (pl.flip ? 1 - u : u) * kind.w, y: pl.y + v * kind.h }, g);
              }),
            ),
          ]),
          1.5,
          0.5,
        );
      }
      // The last of it comes down onto his spot and becomes him.
      if (s.gen === 3 && gs >= heroAt - GEN.heroLight) {
        s.gen = 4;
        morphPoints({ kind: 'points', points: orbPoints(scale), pointSize: 1.8, jitter: 0 });
      }
      const at = (q: Point) => {
        const c = toScreen(q, g);
        shapeOffset.x = c.x;
        shapeOffset.y = c.y;
      };
      if (s.gen === 4) {
        const k = easeOutCubic(progress(gs, heroAt - GEN.heroLight, GEN.heroLight - GEN.heroBody));
        at({ x: w.pos.x, y: w.pos.y - BODY_CENTER - (1 - k) * 220 });
        if (gs >= heroAt - GEN.heroBody) {
          s.gen = 5;
          at(w.pos);
          morphPoints({ kind: 'points', points: silhouette(alpha.sheet, w.dir, w.frame(), g.scale.x), pointSize: 1.6, jitter: 0.4 });
        }
      }
      if (s.gen === 5) at(w.pos);
      if (s.gen === 5 && gs >= heroAt) {
        s.gen = 6;
        genesis.done = true;
        sfx.motif();
        morphPoints({ kind: 'idle' });
        s.flash = Math.max(s.flash, 0.6);
        feetFx.puff(...local(w.pos.x, w.pos.y), 12, 1, 1.4);
      }
    }
    const [sunX, sunY] = center(SUN);
    sun.current?.position.set(sunX, sunY - sunDrop, 0);
    mats.sun.uniforms.uTime.value = t;
    mats.sun.uniforms.uDrift.value = CLOUD_DRIFT.sea;
    mats.sun.uniforms.uBillowBelow.value = SEA_TOP;
    mats.sun.uniforms.uHover.value = s.sun;
    mats.sun.uniforms.uMaskRect.value.set(
      SUN.x / WORLD.width,
      (WORLD.height - SUN.y - SUN.h - sunDrop) / WORLD.height,
      SUN.w / WORLD.width,
      SUN.h / WORLD.height,
    );
    if (halo.current) {
      halo.current.position.set(sunX, sunY - sunDrop, 0);
      const r = 760 + 30 * Math.sin(t * 0.9) + s.sun * 160;
      halo.current.scale.set(r, r * 0.8, 1);
    }
    mats.halo.uniforms.uTime.value = t;
    mats.halo.uniforms.uIntensity.value = sunIn * (0.62 + 0.1 * Math.sin(t * 1.3) + s.sun * 0.35);
    for (const m of [mats.sky, mats.clouds]) {
      m.uniforms.uTime.value = t;
      m.uniforms.uBillow.value = m === mats.clouds ? 10 : 6;
      m.uniforms.uDrift.value = m === mats.clouds ? CLOUD_DRIFT.near : CLOUD_DRIFT.sea;
      // The sky's cloud sea starts at the horizon, about a quarter of the way up.
      m.uniforms.uBillowBelow.value = m === mats.clouds ? 2 : SEA_TOP;
      m.uniforms.uHover.value = sunIn * (1 + s.sun * 0.5);
    }

    // The island, its platforms and the tree fly together piece by piece.
    const islandIn = easeOutCubic(progress(t, T.island, 0.9));
    mats.base.uniforms.uAssemble.value = t - T.island;
    mats.platforms.forEach((m, i) => (m.uniforms.uAssemble.value = t - PLATFORM_START[i]));
    mats.gates.forEach((m, i) => (m.uniforms.uAssemble.value = t - PLATFORM_START[ISLAND_GATES[i].platform] - 0.4));
    mats.tree.uniforms.uAssemble.value = t - T.tree;
    mats.tree.uniforms.uTime.value = t;
    mats.tree.uniforms.uHover.value = s.tree;
    mats.occluders.forEach((m) => (m.uniforms.uAssemble.value = t - T.island - 0.75));

    const lanternsIn = progress(t, T.lanterns, 0.8);
    mats.lanterns.forEach((m, i) => {
      m.uniforms.uIntensity.value = lanternsIn * (0.55 + 0.2 * Math.sin(t * 6.1 + i * 2.3) + 0.12 * Math.sin(t * 13.7 + i));
    });

    // Steps assemble one by one, rising from below and easing to rest.
    STEPS.forEach((d, i) => {
      const mesh = steps.current[i];
      if (!mesh) return;
      const start = T.steps + i * T.stepGap;
      const [x, y] = center(inWorld(d));
      mesh.position.set(x, y - (1 - easeOutCubic(progress(t, start, 0.5))) * 70, 0);
      mats.steps[i].uniforms.uOpacity.value = progress(t, start, 0.18) * islandIn;
    });

    // Aura: rides with the orb; flashes when he condenses and when he lands.
    s.flash = approach(s.flash, 0, 0.02, delta);
    const glowing = s.mode === 'light' || s.mode === 'dissolve';
    if (aura.current) {
      const c = s.mode === 'light' ? s.orb : { x: w.pos.x, y: w.pos.y - BODY_CENTER };
      aura.current.position.set(...local(c.x, c.y), 0);
      const r = glowing ? 230 + Math.sin(t * 20) * 14 : 260 + (1 - s.flash) * 200;
      aura.current.scale.set(r, r, 1);
    }
    const auraLight = s.form >= 0 ? 0.42 : 0.95;
    mats.aura.uniforms.uIntensity.value =
      s.mode === 'light' ? Math.max(auraLight + Math.sin(t * 17) * 0.08, s.flash * 1.2) : s.flash * 1.2;

    // The wanderer: walks with a four-frame cycle, y-sorted against occluders by his feet; hidden while he is
    // light; squashes a little on landing; drops in (intro, respawn) and eases down.
    // (With the opening he forms in place instead of dropping in.)
    const dropIn = Math.max(
      s.genesis ? 0 : 1 - easeOutCubic(progress(t, HERO_AT, 0.6)),
      1 - easeOutCubic(progress(t, s.respawnAt, 0.6)),
    );
    const squash = s.mode === 'walk' ? Math.sin(Math.PI * progress(t, s.landAt, 0.22)) * 0.18 : 0;
    const [fx, fy] = local(w.pos.x, w.pos.y);
    const onFoot = s.mode === 'walk' || s.mode === 'fall';
    // Standing about, he looks at whatever the pointer is on.
    if (s.mode === 'walk') w.idle(steerable && (gate || spot || onSun) ? at : null);
    if (wanderer.current) {
      wanderer.current.visible = onFoot && !w.sitting;
      const tall = WANDERER.cellH * (1 - squash);
      wanderer.current.scale.set(WANDERER.cellW * (1 + squash * 0.6), tall, 1);
      wanderer.current.position.set(fx, fy + 2 + tall / 2 + dropIn * 90, 0);
      wanderer.current.renderOrder = SORTED_BASE + w.pos.y / 10000;
      mats.wanderer.uniforms.uOpacity.value = progress(t, HERO_AT, 0.15);
      // His body moves in the frame; walking, the scarf streams harder.
      poseHero(mats.wanderer, w);
      const cupAt = holdCoffee(mats.wanderer, w, looks.own, looks.coffee);
      steam.update(
        cupAt && wanderer.current.visible ? { ...cupAt, x: fx + cupAt.x * (1 + squash * 0.6), y: fy + 2 + dropIn * 90 + cupAt.y * (1 - squash) } : null,
        1,
        SORTED_BASE + w.pos.y / 10000,
        g.scale.x * (renderScale.value || three.viewport.dpr),
        dt,
      );
    }
    const fallen = s.mode === 'fall' && s.ground ? Math.max(0, s.ground.y - w.pos.y) : s.mode === 'fall' ? 400 : 0;
    feetFx.update({
      feet: s.mode === 'fall' && s.ground ? { x: fx, y: local(w.pos.x, s.ground.y)[1] } : { x: fx, y: fy },
      lift: fallen + dropIn * 90,
      scale: 1,
      width: WANDERER.cellW,
      visible: onFoot && !w.sitting && t >= HERO_AT && !(s.mode === 'fall' && !s.ground),
      walking: s.mode === 'walk' && w.walking(),
      frame: w.frame(),
      order: SORTED_BASE + w.pos.y / 10000,
      px: g.scale.x * (renderScale.value || three.viewport.dpr),
      dt,
    });
    if (sit.current) {
      sit.current.visible = onFoot && w.sitting;
      sit.current.position.set(fx, fy + WANDERER.sit.h / 2 - 4, 0);
      sit.current.renderOrder = SORTED_BASE + w.pos.y / 10000;
    }
    mats.sit.uniforms.uTime.value = t;

    // A bobbing arrow over the wanderer says "click around" until the first interaction.
    if (marker.current) {
      marker.current.position.set(fx, fy + WANDERER.cellH + 26 + NAME_ROOM / g.scale.x + Math.round(Math.sin(t * 4) * 3) * 2, 0);
      mats.marker.uniforms.uOpacity.value = s.touched || !onFoot ? 0 : progress(t, HERO_AT + 1, 0.4);
    }

    // The spirit glows on its branch; when visited it floats down beside the wanderer.
    s.spirit.x = approach(s.spirit.x, s.spiritTarget.x, 0.15, delta);
    s.spirit.y = approach(s.spirit.y, s.spiritTarget.y, 0.15, delta);
    const away = clamp01(Math.hypot(s.spirit.x - SPIRIT_HOME.x, s.spirit.y - SPIRIT_HOME.y) / 200);
    if (spirit.current) {
      spirit.current.position.set(...local(s.spirit.x, s.spirit.y + Math.sin(t * 2.2) * 6), 0);
      const r = (70 + Math.sin(t * 3.1) * 6) * (1 + away * 0.7);
      spirit.current.scale.set(r, r, 1);
    }
    mats.spirit.uniforms.uIntensity.value =
      easeOutCubic(progress(t, T.tree + 1.5, 0.8)) * (0.75 + 0.2 * Math.sin(t * 2.7) + away * 0.4);
  });

  const sprite = (d: SpriteDef) => {
    const [x, y] = center(d);
    return { position: [x, y, 0] as [number, number, number], scale: [d.w, d.h, 1] as [number, number, number] };
  };

  return (
    <group ref={root}>
      <group ref={sky}>
        <mesh material={mats.sky} renderOrder={0} {...sprite(SKY_DEF)}>
          <planeGeometry />
        </mesh>
        <DriftingClouds width={WORLD.width} height={WORLD.height} reveal={cloudReveal} />
        <mesh ref={halo} material={mats.halo} renderOrder={1}>
          <planeGeometry />
        </mesh>
        <mesh ref={sun} material={mats.sun} renderOrder={2} {...sprite(SUN)}>
          <planeGeometry />
        </mesh>
      </group>

      <group ref={world}>
        {PLATFORMS.map((p, i) => (
          <mesh
            key={i}
            geometry={geo.platforms[i]}
            material={mats.platforms[i]}
            renderOrder={4}
            frustumCulled={false}
            {...sprite({ ...PLATFORM_KINDS[p.kind], id: p.kind, x: p.x, y: p.y })}
          />
        ))}
        {ISLAND_GATES.map((g, i) => (
          <mesh
            key={g.id}
            geometry={geo.gates[i]}
            material={mats.gates[i]}
            renderOrder={SORTED_BASE + g.foot / 10000}
            frustumCulled={false}
            {...sprite(g)}
          />
        ))}

        {/* The painted island scene. The tree sits behind the island so the pavilion stays in front of its trunk. */}
        <group ref={scene}>
          <mesh geometry={geo.tree} material={mats.tree} renderOrder={3} frustumCulled={false} {...sprite(S.tree)} />
          <mesh geometry={geo.base} material={mats.base} renderOrder={4} frustumCulled={false} {...sprite(S.base)} />
          {STEPS.map((d, i) => (
            <mesh
              key={d.id}
              ref={(m) => {
                steps.current[i] = m;
              }}
              material={mats.steps[i]}
              renderOrder={6}
              {...sprite(inWorld(d))}
            >
              <planeGeometry />
            </mesh>
          ))}
          {OCCLUDERS.map((d, i) => (
            <mesh
              key={d.id}
              geometry={geo.occluders[i]}
              material={mats.occluders[i]}
              renderOrder={SORTED_BASE + (d.foot + ISLAND_ORIGIN.y) / 10000}
              frustumCulled={false}
              {...sprite(inWorld(d))}
            />
          ))}
          {LANTERNS.map(([x, y, r], i) => (
            <mesh
              key={i}
              material={mats.lanterns[i]}
              renderOrder={150}
              position={[...local(x + ISLAND_ORIGIN.x, y + ISLAND_ORIGIN.y), 0]}
              scale={[r, r, 1]}
            >
              <planeGeometry />
            </mesh>
          ))}
          <mesh ref={spirit} material={mats.spirit} renderOrder={160}>
            <planeGeometry />
          </mesh>
        </group>

        <primitive object={feetFx.shadow} />
        <primitive object={feetFx.dust} />
        <primitive object={steam.points} />
        <PeersView
          realm="world"
          body={mats.wanderer}
          sit={{ material: mats.sit, w: WANDERER.sit.w, h: WANDERER.sit.h }}
          local={local}
          order={(y) => SORTED_BASE + y / 10000}
          elsewhere={islandInWorld}
        />
        <mesh ref={wanderer} material={mats.wanderer}>
          <planeGeometry />
        </mesh>
        <mesh ref={sit} material={mats.sit} scale={[WANDERER.sit.w, WANDERER.sit.h, 1]} visible={false}>
          <planeGeometry />
        </mesh>
        <mesh ref={marker} material={mats.marker} renderOrder={170} scale={[30, 26, 1]}>
          <planeGeometry />
        </mesh>
        <mesh ref={aura} material={mats.aura} renderOrder={205}>
          <planeGeometry />
        </mesh>
      </group>

      {/* Particles render at order 200 (set by the page): the wanderer's body while he is light. */}
      <group ref={front}>
        <mesh material={mats.clouds} renderOrder={210} {...sprite(CLOUDS_DEF)}>
          <planeGeometry />
        </mesh>
      </group>
    </group>
  );
}
