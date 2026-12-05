'use client';

import { soundState } from '../audio/engine';
import * as sfx from '../audio/sfx';
import { useTexture } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { shapeOffset } from '../../particles/engine/shape-offset';
import { chunkGeometry } from './chunks';
import DriftingClouds, { CLOUD_DRIFT, SEA_TOP, SKY_CLEAR_SRC } from './sky-clouds';
import { doorVortex } from './door-vortex';
import { liveShape } from '../../particles/engine/live-shape';
import { controls, floatLabel, keyHint, learned, NAME_ROOM, nameTag } from './controls';
import { createCreature, CREATURE_SCALE, FORMS, type Creature } from './creatures';
import { REALMS, type Exhibit, type Sculpture } from './content';
import { useDialog } from './dialog-store';
import { BODY_CENTER, burstPoints, canvasPoints, imageCanvas, morphPoints, ORB, orbPoints, silhouette } from './light';
import { chunkMaterial, glowMaterial, markerMaterial, pedestalMaterial, readAlpha, spriteMaterial } from './materials';
import { NavGrid } from './nav';
import { renderScale } from '../../particles/engine/render-scale';
import { coffeeSteam, holdCoffee } from './coffee';
import { COFFEE } from './coffee.generated';
import { heroFx, poseHero, WANDERER_SCARF_SRC } from './hero-fx';
import { fitScale, HERO_SCALE, realmLocal, realmToScreen, screenToRealm, takeLeave, useRealmInput } from './realm-common';
import { markDrawn, useRealm, type IslandRealmId } from './realm-store';
import PeersView from '../net/peers-view';
import { setPresence } from '../net/presence';
import { LANDS, REALM } from './realms.generated';
import { SPRITES, WANDERER, type SpriteDef } from './sprites.generated';
import { Walker } from './walker';
import type { Point } from './world-map';

const SKY: SpriteDef = { ...SPRITES.sky, x: 0, y: 0, w: REALM.width, h: REALM.height };
const CLOUDS: SpriteDef = { ...SPRITES.clouds_front, x: 0, y: REALM.height - 190, w: REALM.width, h: SPRITES.clouds_front.h };
const SUN_AT: Point = { x: 170, y: 820 };

// Arrival: the light dived in from the sky (the land is already whole, lined up with the island it was) glides to
// the spawn point and becomes the wanderer. Without a seamless crossing the land builds itself and the light comes
// down from above instead.
const T = { land: 0.05, landSpan: 1.15, descend: 0.35, descendFor: 1.25, glide: 0.45, glideFor: 1.2 };
// Light form here: speed and acceleration (realm px), how high over a clicked spot it stops before dropping, and how
// close to the frame's edge (CSS px) it has to come to leave for the sky.
const FLY = { speed: 560, accel: 3000, drop: 70, edge: 10 };
// A door into another realm (the moon gate's, into the quantum plane) draws the wanderer in within `reach` of its
// foot, harder the closer he is (`pull`, realm px/s at the foot); he can still walk away until he is `commit` from
// it. Going through, the view dives into its dark over `dive` seconds; coming back out, it pulls back over `back`.
// In the dark his light breaks up; the crossing waits until its motes (`burst` seconds) have all gone out, so the
// frame handed over holds nothing still moving.
// The pull is a gentle current: at its strongest (by the threshold) still well under his walking pace, so he can
// stroll past or turn away; only stepping onto the threshold itself (commit) takes him in.
const DOOR = { reach: 190, pull: 70, commit: 26, dive: 1.5, back: 1.9, burst: 1.05 };
const EXHIBIT_REACH = 70; // realm px around an exhibit that count as clicking it
const WALK_AWAY = 80; // walking this far from an exhibit lets its sculpture go
const INTERACT_REACH = 110; // on foot this close to an exhibit's approach point, E shows it
const PEDESTAL = { w: 100, h: 76 }; // the drum's quad; its top face is centered on the exhibit's `at`
const SCULPTURE_LIFT = 22; // realm px a sculpture floats above its pedestal
const SCULPTURE_SCALE = 1.25;

type Mode = 'arrive' | 'condense' | 'walk' | 'dissolve' | 'light' | 'gone' | 'door';

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const easeInOut = (v: number) => (v < 0.5 ? 2 * v * v : 1 - Math.pow(-2 * v + 2, 2) / 2);
const easeInOutCubic = (v: number) => (v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2);
const approach = (current: number, target: number, rate: number, delta: number) =>
  current + (target - current) * (1 - Math.pow(rate, delta));

function sunlit(m: THREE.ShaderMaterial, d: SpriteDef, reach: number, power: number) {
  m.uniforms.uSunUv.value.set((SUN_AT.x - d.x) / d.w, 1 - (SUN_AT.y - d.y) / d.h);
  m.uniforms.uSize.value.set(d.w, d.h);
  m.uniforms.uSunReach.value = reach;
  m.uniforms.uSunPower.value = power;
  return m;
}

async function sculpturePoints(s: Sculpture, scale: number) {
  // Images are read near their own size (the field thins out extra points evenly); trimming happens after.
  if (s.kind === 'image') return canvasPoints(await imageCanvas(s.src, 360), s.height * scale, s.key);
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  ctx.canvas.width = s.w;
  ctx.canvas.height = s.h;
  s.draw(ctx, s.w, s.h);
  return canvasPoints(ctx, s.height * scale);
}

// A small swirl of gold where a sculpture is about to rise from.
function seedPoints(scale: number) {
  const n = 400;
  const out = new Float32Array(n * 6);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * 14 * scale;
    out.set([Math.cos(a) * r, Math.sin(a) * r * 0.4, 1, 0.85, 0.45, 1], i * 6);
  }
  return out;
}

export default function IslandRealm({ id }: { id: IslandRealmId }) {
  const content = REALMS[id];
  const land = LANDS[content.land];
  const door = content.door;
  const urls = useMemo(
    () => [land.src, SKY_CLEAR_SRC, SPRITES.clouds_front.src, WANDERER.src, WANDERER_SCARF_SRC, COFFEE.src, COFFEE.scarf, ...(door?.gate ? [door.gate.src] : [])],
    [land.src, door],
  );
  const textures = useTexture(urls);
  const size = useThree((s) => s.size);
  const nav = useMemo(
    () => new NavGrid({ ...REALM, areas: [content.walk], obstacles: content.obstacles, corridors: [] }),
    [content],
  );
  const bookOpen = () => !useRealm.getState().book.open;
  const input = useRealmInput(bookOpen);

  const { mats, geo, sheet, looks } = useMemo(() => {
    const [landTex, skyTex, cloudTex, heroTex, scarfTex, cupTex, cupScarfTex, gateTex] = textures;
    for (const t of [skyTex, cloudTex]) {
      t.wrapS = THREE.MirroredRepeatWrapping;
      t.needsUpdate = true;
    }
    const ground = chunkMaterial(landTex, land);
    ground.uniforms.uGrass.value = 1;
    ground.uniforms.uSpan.value = T.landSpan;
    ground.uniforms.uScatter.value.set(560, 680);
    // A mirrored island in the sky is a mirrored land here (through the UVs, like the platforms).
    if (content.flip) {
      ground.uniforms.uUvOffset.value.set(1, 0);
      ground.uniforms.uUvScale.value.set(-1, 1);
    }
    const hero = spriteMaterial(heroTex, 'scarf');
    hero.uniforms.uMask.value = scarfTex;
    return {
      looks: { own: { cup: heroTex, mask: scarfTex }, coffee: { cup: cupTex, mask: cupScarfTex } },
      mats: {
        sky: sunlit(spriteMaterial(skyTex, 'sunlit'), SKY, 520, 0.85),
        clouds: sunlit(spriteMaterial(cloudTex, 'sunlit'), CLOUDS, 700, 0.7),
        ground,
        hero,
        aura: glowMaterial('#ffd36b', 0),
        gate: gateTex ? spriteMaterial(gateTex) : null,
        glows: content.exhibits.map(() => glowMaterial('#ffcf6b', 0)),
        // The pier's exhibits are its lanterns; the other lands get a tiled pedestal for each.
        pedestals: id === 'pier' ? [] : content.exhibits.map(() => pedestalMaterial()),
        markers: content.exhibits.map(() => markerMaterial()),
      },
      geo: chunkGeometry(readAlpha(landTex), 12, content.flip),
      sheet: readAlpha(heroTex),
    };
  }, [textures, land, content, id]);

  const vortex = useMemo(() => (door ? doorVortex(door) : null), [door]);
  // Deep in the door the frame goes dark (the quantum plane's void) before the crossing, so the frame handed over is
  // already dark and nothing in it seems to stop; coming back out, it clears as the view pulls back.
  const dark = useMemo(
    () => new THREE.MeshBasicMaterial({ color: '#020106', transparent: true, opacity: 0, depthTest: false, depthWrite: false }),
    [],
  );
  useEffect(() => () => dark.dispose(), [dark]);
  // His shadow and the dust at his feet.
  const feetFx = useMemo(() => heroFx(), []);
  useEffect(() => () => feetFx.dispose(), [feetFx]);
  // The steam off his coffee, if he has one from the city's café.
  const steam = useMemo(() => coffeeSteam(), []);
  useEffect(() => () => steam.dispose(), [steam]);
  useEffect(() => () => vortex?.dispose(), [vortex]);

  useEffect(
    () => () => {
      for (const m of Object.values(mats)) (Array.isArray(m) ? m : [m]).forEach((x) => x?.dispose());
      geo.dispose();
    },
    [mats, geo],
  );

  const view = useRef<THREE.Group>(null);
  const back = useRef<THREE.Group>(null);
  const front = useRef<THREE.Group>(null);
  const hero = useRef<THREE.Mesh>(null);
  const aura = useRef<THREE.Mesh>(null);
  const shade = useRef<THREE.Mesh>(null);
  const markers = useRef<(THREE.Mesh | null)[]>([]);
  const creatures = useRef(new Map<number, Creature>());
  // The prompts are this realm's while it is here; leaving, it takes them down.
  useEffect(
    () => () => {
      keyHint.visible = false;
      nameTag.visible = false;
      controls.shift = controls.light = controls.interact = false;
    },
    [],
  );

  const walker = useRef(new Walker(content.spawn));
  const live = useRef({
    start: -1,
    t: 0,
    mode: 'arrive' as Mode,
    modeAt: 0,
    orb: { x: content.spawn.x, y: -80, vx: 0, vy: 0 },
    // Where the light came in (screen, from the sky's last frame) and the realm point its glide starts from.
    from: null as Point | null,
    glideFrom: { x: 0, y: 0 },
    // Light form: a point to fly to, the ground to drop onto when there, and whether it is on its way out.
    target: null as Point | null,
    dropTo: null as Point | null,
    leaving: false,
    // Which shape the light takes (-1: the orb, otherwise an index into FORMS) and which way side views face.
    form: -1,
    face: 1,
    flash: 0,
    cursor: '',
    // The exhibit whose sculpture stands, and a build in flight (so a stale one can be dropped).
    shown: null as Exhibit | null,
    building: 0,
    seeded: false,
    // The dive through the door: 0 (none) to 1 (its dark fills the frame); when the dive or the pull-back began
    // (-1: neither); and, just back through it, the door lets him be until he has walked a little away.
    doorZoom: 0,
    doorAt: -1,
    backAt: -1,
    doorCalm: false,
    // The light has broken up in the door's dark (it forms again on the other side).
    burst: false,
    burstAt: 0,
  });

  const g = () => view.current!;
  const feetScreen = (p: Point) => realmToScreen(p, g());

  const letSculptureGo = () => {
    const s = live.current;
    if (!s.shown) return;
    s.shown = null;
    s.building++;
    morphPoints({ kind: 'idle' });
    if (useRealm.getState().exhibit) useRealm.getState().showExhibit(null);
  };

  // Stand at an exhibit: gold gathers on its pedestal, then rises into the sculpture, and its card opens.
  const showExhibit = (e: Exhibit) => {
    const s = live.current;
    s.shown = e;
    const build = ++s.building;
    const base = feetScreen({ x: e.at.x, y: e.at.y - SCULPTURE_LIFT });
    shapeOffset.x = base.x;
    shapeOffset.y = base.y;
    const scale = g().scale.x * SCULPTURE_SCALE;
    morphPoints({ kind: 'points', points: seedPoints(scale), pointSize: 1.6, teleport: true, jitter: 0.5 });
    useRealm.getState().showExhibit(e.id);
    sculpturePoints(e.sculpture, scale).then((points) => {
      if (live.current.building !== build) return;
      morphPoints({ kind: 'points', points, pointSize: 1.6, jitter: 0.5 });
    });
  };

  useFrame((three, delta) => {
    const s = live.current;
    const v = view.current;
    if (!v || !back.current || !front.current) return;
    if (s.start < 0) s.start = three.clock.elapsedTime;
    const t = (s.t = three.clock.elapsedTime - s.start);
    const dt = Math.min(delta, 0.05);
    soundState.light = s.mode === 'light' || s.mode === 'dissolve' || s.mode === 'arrive';
    const w = walker.current;
    const p = input.current;
    const { dialog } = useDialog.getState();
    const { crossing, exhibit, book } = useRealm.getState();

    // Fit the realm to the viewport; the land floats with a slow bob. Through a door, the view dives into its dark.
    const scale = fitScale(size);
    if (door && s.doorAt >= 0) s.doorZoom = Math.pow(clamp01((t - s.doorAt) / DOOR.dive), 2.2);
    if (door && s.backAt >= 0) {
      const u = clamp01((t - s.backAt) / DOOR.back);
      s.doorZoom = 1 - easeInOutCubic(u);
      if (u >= 1) s.backAt = -1;
    }
    const dz = s.doorZoom;
    const m = dz * dz * (3 - 2 * dz);
    const gloom = THREE.MathUtils.smoothstep(dz, 0.35, 0.92);
    dark.opacity = gloom;
    if (shade.current) {
      shade.current.visible = gloom > 0.001;
      shade.current.scale.set(size.width * 1.2, size.height * 1.2, 1);
    }
    const zoom = door ? Math.pow((1.3 * REALM.height) / door.h, dz) : 1;
    const [doorX, doorY] = door ? realmLocal(door.x, door.y) : [0, 0];
    back.current.scale.setScalar(scale);
    v.scale.setScalar(scale * zoom);
    v.position.set(-doorX * scale * zoom * m, Math.sin(t * 0.6) * 2 * (1 - m) - doorY * scale * zoom * m, 0);
    front.current.scale.setScalar(scale);
    front.current.position.set(Math.sin(t * 0.07) * 8, 0, 0);
    mats.clouds.uniforms.uOpacity.value = 1 - m;
    markDrawn(id);

    // The first frame: did the light dive in from the sky (then the land is already whole)?
    if (!s.seeded) {
      s.seeded = true;
      if (crossing?.tone === 'seamless') s.from = { ...crossing.from };
      if (door && useRealm.getState().previous === door.to) {
        // Back out of the door: the view starts in its dark and pulls back while he steps out onto the grass.
        s.mode = 'walk';
        s.doorZoom = 1;
        s.backAt = t + 0.1;
        s.doorCalm = true;
        w.pos = { x: door.foot.x, y: door.foot.y - 4 };
        w.walkRoute([door.out ?? { x: door.foot.x, y: door.foot.y + 90 }], () => w.face('down'));
        morphPoints({ kind: 'idle' });
      } else if (s.from) {
        const o = screenToRealm(s.from.x, s.from.y, v);
        s.orb = { x: o.x, y: o.y, vx: 0, vy: 0 };
        s.glideFrom = o;
      }
      if (s.mode === 'arrive') {
        shapeOffset.x = s.from ? s.from.x : realmToScreen(s.orb, v).x;
        shapeOffset.y = s.from ? s.from.y : realmToScreen(s.orb, v).y;
        morphPoints({ kind: 'points', points: orbPoints(scale), pointSize: 1.8, teleport: !s.from, jitter: 0 });
      }
    }

    mats.ground.uniforms.uAssemble.value = s.from ? 1e4 : t - T.land;
    for (const m of [mats.sky, mats.clouds]) {
      m.uniforms.uTime.value = t;
      m.uniforms.uBillow.value = m === mats.clouds ? 10 : 6;
      m.uniforms.uDrift.value = m === mats.clouds ? CLOUD_DRIFT.near * 2 : CLOUD_DRIFT.sea * 2;
      m.uniforms.uBillowBelow.value = m === mats.clouds ? 2 : SEA_TOP;
      m.uniforms.uHover.value = 1;
    }

    const calm = !dialog && !crossing && !book.open;
    const free = s.mode === 'walk' && calm;
    const flying = s.mode === 'light' && calm && !s.leaving;
    const at = p.inside ? screenToRealm(p.x, p.y, v) : null;
    const hover = at && free
      ? content.exhibits.find((e) => Math.hypot(at.x - e.at.x, at.y - (e.at.y - 30)) < EXHIBIT_REACH)
      : undefined;
    const ground = at ? nav.nearest(at, 40) : null;
    // Name what the pointer is on, over its marker, unless its card is already open.
    floatLabel.visible = free && !!hover && s.shown !== hover;
    if (hover && floatLabel.visible) {
      const a = realmToScreen({ x: hover.at.x, y: hover.at.y - 100 }, v);
      floatLabel.x = a.x;
      floatLabel.y = a.y;
      floatLabel.title = hover.title || 'Empty';
      floatLabel.sub = hover.tag;
    }
    const cursor = flying || (free && (hover || ground)) ? 'pointer' : '';
    if (cursor !== s.cursor) document.body.style.cursor = s.cursor = cursor;

    const hoverAt = (q: Point) => ({ x: q.x, y: q.y - BODY_CENTER * HERO_SCALE - FLY.drop });
    if (p.down) {
      p.down = false;
      if (free && at) {
        if (hover) {
          if (s.shown !== hover) letSculptureGo();
          w.goTo(nav, hover.approach, () => {
            w.face('up');
            showExhibit(hover);
          });
        } else if (ground) w.goTo(nav, ground);
      } else if (flying && at) {
        // As light: fly to the ground clicked and drop onto it, or just fly to the point.
        s.target = ground ? hoverAt(ground) : at;
        s.dropTo = ground;
      }
    }

    // Become light where he stands: his body breaks into its own particles, which gather into the orb.
    const becomeLight = () => {
      letSculptureGo();
      const feet = feetScreen(w.pos);
      shapeOffset.x = feet.x;
      shapeOffset.y = feet.y;
      morphPoints({
        kind: 'points',
        points: silhouette(sheet, w.dir, w.frame(), scale * HERO_SCALE),
        pointSize: 1.6,
        teleport: true,
        jitter: 0.4,
      });
      w.path = [];
      s.form = -1;
      s.mode = 'dissolve';
      s.modeAt = t;
      s.orb = { x: w.pos.x, y: w.pos.y - BODY_CENTER * HERO_SCALE, vx: 0, vy: -150 };
      s.target = null;
      s.dropTo = null;
    };
    // Back to himself: the orb pours onto the ground below it (or the nearest there is) and he stands up.
    const drop = () => {
      const below = { x: s.orb.x, y: s.orb.y + BODY_CENTER * HERO_SCALE };
      w.pos = s.dropTo ?? nav.nearest(below, 120) ?? nav.nearest(below, 900) ?? { ...content.spawn };
      w.face('down');
      const feet = feetScreen(w.pos);
      shapeOffset.x = feet.x;
      shapeOffset.y = feet.y;
      morphPoints({ kind: 'points', points: silhouette(sheet, 'down', 0, scale * HERO_SCALE), pointSize: 1.6, jitter: 0.4 });
      s.form = -1;
      s.mode = 'condense';
      s.modeAt = t;
      s.flash = 0.8;
      s.target = null;
      s.dropTo = null;
    };

    // Light takes its next shape: orb → bird → dog → horse → robot → orb, its particles flying from one into the next.
    const shapeshift = () => {
      s.form = s.form + 1 < FORMS.length ? s.form + 1 : -1;
      s.flash = 0.7;
      sfx.shapeshift(s.form);
      if (s.form < 0) {
        morphPoints({ kind: 'points', points: orbPoints(scale), pointSize: 1.8, jitter: 0 });
        return;
      }
      let c = creatures.current.get(s.form);
      if (!c) {
        c = createCreature(FORMS[s.form]);
        creatures.current.set(s.form, c);
      }
      c.update({ t, speed: 0, vx: s.orb.vx, vy: s.orb.vy, face: s.face }, scale * HERO_SCALE * CREATURE_SCALE);
      morphPoints({ kind: 'points', points: c.points, pointSize: 1.6, jitter: 0.9, live: true });
    };

    // Space: become light, or come back down. Escape closes an open card first; otherwise it (like the Return
    // button) sends the light up and out of the frame, back to the sky.
    // The Space prompt, clicked or tapped, is the same as the key; E (or its prompt) changes the light's shape.
    const space = p.space || controls.light;
    p.space = controls.light = false;
    // E is the light's (shapeshift) in light form and his (use what he stands by) on foot.
    const eKey = p.shift;
    const shift = eKey || controls.shift;
    const interact = eKey || controls.interact;
    p.shift = controls.shift = controls.interact = false;
    const escape = p.escape;
    p.escape = false;
    let leave = takeLeave(p);
    if (escape) {
      if (s.shown || exhibit) letSculptureGo();
      else leave = true;
    }
    if (space && free) {
      learned.light = true;
      becomeLight();
    } else if (space && flying) drop();
    if (shift && flying) shapeshift();
    // The exhibit he has come up to on foot (the nearest), unless its sculpture already stands.
    let near: Exhibit | undefined;
    if (free && s.backAt < 0) {
      let best = INTERACT_REACH;
      for (const e of content.exhibits) {
        const d = Math.hypot(w.pos.x - e.approach.x, w.pos.y - e.approach.y);
        if (d < best) {
          best = d;
          near = e;
        }
      }
      if (near && s.shown === near) near = undefined;
    }
    // Its prompt names it already; the pointer's label would sit on top of it.
    if (near && hover === near) floatLabel.visible = false;
    if (interact && near) {
      const e = near;
      letSculptureGo();
      w.goTo(nav, e.approach, () => {
        w.face('up');
        showExhibit(e);
      });
    }
    if (leave && (free || flying)) {
      if (free) becomeLight();
      // It leaves as the orb (the sky takes it from there).
      if (s.form >= 0) {
        s.form = -1;
        morphPoints({ kind: 'points', points: orbPoints(scale), pointSize: 1.8, jitter: 0 });
      }
      s.leaving = true;
    }

    // Coming back out of the door he walks himself out onto the grass.
    if (s.mode === 'walk' && s.backAt >= 0 && !dialog) w.update(dt, nav, { x: 0, y: 0 });
    if (free && s.backAt < 0) {
      w.update(dt, nav, p.dir());
      // Walking away from an exhibit lets its sculpture sink back.
      if (s.shown && Math.hypot(w.pos.x - s.shown.approach.x, w.pos.y - s.shown.approach.y) > WALK_AWAY) letSculptureGo();
    }
    // The card was closed from the page.
    if (s.shown && !useRealm.getState().exhibit && s.mode === 'walk') letSculptureGo();

    // The door draws him in; close enough, it has him: his body pours into its dark and the view dives after it.
    let pullK = 0;
    if (door && s.mode === 'walk' && s.backAt < 0) {
      const reach = door.reach ?? DOOR.reach;
      const dx = door.foot.x - w.pos.x;
      const dy = door.foot.y - w.pos.y;
      const d = Math.hypot(dx, dy) || 1;
      if (s.doorCalm && d > reach * 0.55) s.doorCalm = false;
      if (!s.doorCalm && d < reach) {
        pullK = Math.pow(1 - d / reach, 2);
        if (!dialog && !book.open) {
          const step = Math.min(d, DOOR.pull * pullK * (1 - d / reach) * dt);
          w.pos = nav.slide(w.pos, (dx / d) * step, (dy / d) * step);
        }
        if (d < DOOR.commit && !crossing) {
          letSculptureGo();
          w.path = [];
          const feet = feetScreen(w.pos);
          shapeOffset.x = feet.x;
          shapeOffset.y = feet.y;
          morphPoints({
            kind: 'points',
            points: silhouette(sheet, w.dir, w.frame(), scale * HERO_SCALE),
            pointSize: 1.6,
            teleport: true,
            jitter: 0.4,
          });
          s.mode = 'door';
          s.modeAt = t;
          s.doorAt = t;
        }
      }
    }
    if (s.mode === 'door' && door) {
      // His particles stream into the middle of the dark.
      if (t - s.modeAt >= ORB.gather && t - s.modeAt - dt < ORB.gather)
        morphPoints({ kind: 'points', points: orbPoints(scale * 0.35), pointSize: 1.4, jitter: 0 });
      // As the dark comes down the light breaks into small motes that scatter and go out with it.
      if (!s.burst && s.doorZoom > 0.15) {
        s.burst = true;
        s.burstAt = t;
        morphPoints({ kind: 'points', points: burstPoints(scale * 0.35), pointSize: 1, jitter: 0.6 });
        sfx.quantumBurst();
      }
      const k = easeInOut(clamp01((t - s.modeAt) / (DOOR.dive * 0.6)));
      const c = realmToScreen({ x: w.pos.x + (door.x - w.pos.x) * k, y: w.pos.y - BODY_CENTER * HERO_SCALE * 0.5 + (door.y - w.pos.y) * k }, v);
      shapeOffset.x = c.x;
      shapeOffset.y = c.y;
      if (s.doorZoom >= 1 && s.burst && t - s.burstAt >= DOOR.burst && !crossing)
        useRealm.getState().cross(door.to, { x: 0, y: 0 }, 'seamless');
    }
    if (vortex) {
      const u = vortex.material.uniforms;
      u.uTime.value = t;
      // Its motes shrink and fade as the dark comes down, instead of swelling with the zoom.
      u.uPx.value = scale * Math.pow(zoom, 1 - gloom) * (1 - gloom * 0.7) * (renderScale.value || three.viewport.dpr);
      const want = (s.mode === 'door' ? 1.4 : 0.22 + pullK * 1.1) * (1 - gloom);
      u.uStrength.value = approach(u.uStrength.value, want, 0.1, delta);
    }

    if (s.mode === 'arrive') {
      const spot = { x: content.spawn.x, y: content.spawn.y - BODY_CENTER * HERO_SCALE };
      let k: number;
      if (s.from) {
        // From where the dive left it, a gentle arc down to the spawn point.
        k = easeInOut(clamp01((t - T.glide) / T.glideFor));
        s.orb.x = s.glideFrom.x + (spot.x - s.glideFrom.x) * k;
        s.orb.y = s.glideFrom.y + (spot.y - s.glideFrom.y) * k - Math.sin(Math.PI * k) * 60;
      } else {
        k = easeInOut(clamp01((t - T.descend) / T.descendFor));
        s.orb.x = spot.x;
        s.orb.y = -80 + (spot.y + 80) * k;
      }
      const c = realmToScreen(s.orb, v);
      shapeOffset.x = c.x;
      shapeOffset.y = c.y;
      if (k >= 1) {
        s.dropTo = { ...content.spawn };
        drop();
      }
    }
    if (s.mode === 'condense' && t - s.modeAt >= ORB.condense) {
      morphPoints({ kind: 'idle' });
      s.mode = 'walk';
      feetFx.puff(...realmLocal(w.pos.x, w.pos.y), 12, HERO_SCALE, 1.4);
      s.flash = Math.max(s.flash, 0.4);
      // Being here writes this island's chapter in the sage's book.
      useRealm.getState().visit(id);
    }
    if (s.mode === 'dissolve' && t - s.modeAt >= ORB.gather) {
      morphPoints({ kind: 'points', points: orbPoints(scale), pointSize: 1.8, jitter: 0 });
      s.mode = 'light';
      s.modeAt = t;
    }

    // Light form: fly with the keys or by clicking; reach any edge of the frame and the light leaves for the sky.
    if (s.mode === 'light' || s.mode === 'gone') {
      const o = s.orb;
      let ax = 0;
      let ay = 0;
      const dir = calm ? p.dir() : { x: 0, y: 0 };
      if (s.mode === 'gone') {
        // Already handed to the sky: it just keeps going.
      } else if (s.leaving) {
        // On its way out: up and off the top of the frame.
        ax = -o.vx * 2;
        ay = -FLY.accel;
      } else if (dir.x || dir.y) {
        s.target = null;
        s.dropTo = null;
        const len = Math.hypot(dir.x, dir.y);
        ax = (dir.x / len) * FLY.accel;
        ay = (dir.y / len) * FLY.accel;
      } else if (s.target) {
        const dx = s.target.x - o.x;
        const dy = s.target.y - o.y;
        const d = Math.hypot(dx, dy);
        const want = Math.min(FLY.speed, d * 4);
        ax = ((dx / (d || 1)) * want - o.vx) * 8;
        ay = ((dy / (d || 1)) * want - o.vy) * 8;
        if (d < 12) {
          s.target = null;
          if (s.dropTo) drop();
        }
      } else {
        ax = -o.vx * 4;
        ay = -o.vy * 4 + Math.sin(t * 3) * 40;
      }
      if (s.mode === 'light' || s.mode === 'gone') {
        o.vx += ax * dt;
        o.vy += ay * dt;
        const sp = Math.hypot(o.vx, o.vy);
        if (sp > FLY.speed) {
          o.vx *= FLY.speed / sp;
          o.vy *= FLY.speed / sp;
        }
        o.x += o.vx * dt;
        o.y += o.vy * dt;
        const c = realmToScreen(o, v);
        shapeOffset.x = c.x;
        shapeOffset.y = c.y;
        // A creature moves its limbs with the flight (faster the faster it goes) and turns to face its way.
        const creature = s.form >= 0 ? creatures.current.get(s.form) : undefined;
        if (creature) {
          if (Math.abs(o.vx) > 40) s.face = approach(s.face, Math.sign(o.vx), 0.0004, delta);
          const speed = clamp01(Math.hypot(o.vx, o.vy) / FLY.speed);
          creature.update({ t, speed, vx: o.vx, vy: o.vy, face: s.face }, scale * HERO_SCALE * CREATURE_SCALE);
          liveShape.dirty = true;
        }
        const hx = size.width / 2 - FLY.edge;
        const hy = size.height / 2 - FLY.edge;
        const out = (c.x < -hx && o.vx < 0) || (c.x > hx && o.vx > 0) || (c.y < -hy && o.vy > 0) || (c.y > hy && o.vy < 0);
        if (s.mode === 'light' && out && !crossing) {
          // Only pure light crosses: a creature lets go of its shape on the way out.
          if (s.form >= 0) {
            s.form = -1;
            morphPoints({ kind: 'points', points: orbPoints(scale), pointSize: 1.8, jitter: 0 });
          }
          useRealm.getState().cross('world', c, 'seamless', { x: o.vx, y: -o.vy });
          s.mode = 'gone';
        }
      }
    }

    // The prompts: E over the light once it has formed; until he has first become light by the visitor's own hand,
    // Space over him on foot.
    const shiftHint = flying && t - s.modeAt > 0.35;
    const lightHint = !learned.light && free && s.backAt < 0 && !exhibit;
    keyHint.visible = shiftHint || !!near || lightHint;
    if (near) {
      keyHint.kind = 'interact';
      keyHint.label = 'inspect';
      const a = realmToScreen({ x: near.at.x, y: near.at.y - 112 }, v);
      keyHint.x = a.x;
      keyHint.y = a.y;
    } else if (shiftHint) {
      keyHint.kind = 'shift';
      const top = s.form >= 0 ? (creatures.current.get(s.form)?.top ?? 0) * CREATURE_SCALE * HERO_SCALE : ORB.radius;
      const a = realmToScreen({ x: s.orb.x, y: s.orb.y - top - 26 }, v);
      keyHint.x = a.x;
      keyHint.y = a.y;
    } else if (lightHint) {
      keyHint.kind = 'light';
      const a = realmToScreen({ x: w.pos.x, y: w.pos.y - WANDERER.cellH * HERO_SCALE - 14 }, v);
      keyHint.x = a.x;
      keyHint.y = a.y;
    }
    // The visitor's name over his head (over the light, while he is light); prompts over him clear it.
    const lit = s.mode === 'light' || s.mode === 'dissolve' || s.mode === 'arrive';
    const top = s.form >= 0 ? (creatures.current.get(s.form)?.top ?? 0) * CREATURE_SCALE * HERO_SCALE : ORB.radius;
    const head = lit
      ? realmToScreen({ x: s.orb.x, y: s.orb.y - top - 4 }, v)
      : realmToScreen({ x: w.pos.x, y: w.pos.y - WANDERER.cellH * HERO_SCALE + 2 }, v);
    nameTag.visible = s.mode !== 'gone' && s.mode !== 'door' && !crossing;
    nameTag.x = head.x;
    nameTag.y = head.y;
    // What the other travelers see of him.
    if (!nameTag.visible) setPresence(id, 'away', w.pos.x, w.pos.y, w.dir);
    else if (s.mode === 'walk') setPresence(id, 'walk', w.pos.x, w.pos.y, w.dir);
    else setPresence(id, 'light', s.orb.x, s.orb.y, w.dir, s.form);
    if (keyHint.visible && keyHint.kind !== 'interact') keyHint.y += NAME_ROOM;

    // A standing sculpture hovers over its pedestal.
    if (s.shown && s.mode === 'walk') {
      const c = realmToScreen({ x: s.shown.at.x, y: s.shown.at.y - SCULPTURE_LIFT - 4 - Math.sin(t * 1.8) * 4 }, v);
      shapeOffset.x = c.x;
      shapeOffset.y = c.y;
    }

    // The wanderer, the light around him, and the exhibits.
    const onFoot = s.mode === 'walk';
    // Standing about, he looks at the exhibit the pointer is on.
    if (s.mode === 'walk' && s.backAt < 0) w.idle(hover ? hover.at : null);
    const [fx, fy] = realmLocal(w.pos.x, w.pos.y);
    feetFx.update({
      feet: { x: fx, y: fy },
      lift: 0,
      scale: HERO_SCALE,
      width: WANDERER.cellW * HERO_SCALE,
      visible: onFoot,
      walking: w.walking(),
      frame: w.frame(),
      order: 100 + w.pos.y / 10000,
      px: scale * zoom * (renderScale.value || three.viewport.dpr),
      dt,
    });
    let cupAt: ReturnType<typeof holdCoffee> = null;
    if (hero.current) {
      hero.current.visible = onFoot;
      poseHero(mats.hero, w);
      cupAt = holdCoffee(mats.hero, w, looks.own, looks.coffee);
      const tall = WANDERER.cellH * HERO_SCALE;
      hero.current.scale.set(WANDERER.cellW * HERO_SCALE, tall, 1);
      hero.current.position.set(fx, fy + 2 + tall / 2, 0);
      hero.current.renderOrder = 100 + w.pos.y / 10000;
    }
    steam.update(
      cupAt && onFoot ? { ...cupAt, x: fx + cupAt.x * HERO_SCALE, y: fy + 2 + cupAt.y * HERO_SCALE } : null,
      HERO_SCALE,
      100 + w.pos.y / 10000,
      scale * zoom * (renderScale.value || three.viewport.dpr),
      dt,
    );
    s.flash = approach(s.flash, 0, 0.02, delta);
    const glowing = s.mode !== 'walk';
    if (aura.current) {
      const c = glowing ? s.orb : { x: w.pos.x, y: w.pos.y - BODY_CENTER * HERO_SCALE };
      aura.current.position.set(...realmLocal(c.x, c.y), 0);
      const r = glowing ? 230 + Math.sin(t * 20) * 14 : 260 + (1 - s.flash) * 200;
      aura.current.scale.set(r, r, 1);
    }
    // As a creature the light dims its halo, so the shape reads.
    const auraLight = s.form >= 0 ? 0.42 : 0.95;
    mats.aura.uniforms.uIntensity.value =
      glowing && s.mode !== 'gone' && s.mode !== 'door' ? Math.max(auraLight + Math.sin(t * 17) * 0.08, s.flash * 1.2) : s.flash * 1.2;

    content.exhibits.forEach((e, i) => {
      const lit = s.shown === e;
      const appear = clamp01((t - 1.2 - i * 0.12) / 0.6);
      const gm = mats.glows[i];
      gm.uniforms.uTime.value = t;
      gm.uniforms.uIntensity.value = appear * ((lit ? 0.95 : hover === e ? 0.7 : 0.4) + 0.08 * Math.sin(t * 2.3 + i * 1.7));
      const pm = mats.pedestals[i];
      if (pm) {
        pm.uniforms.uTime.value = t;
        pm.uniforms.uOpacity.value = appear;
        pm.uniforms.uLit.value = approach(pm.uniforms.uLit.value, lit ? 1 : hover === e ? 0.5 : 0, 0.05, delta);
      }
      const mk = markers.current[i];
      if (mk) {
        const [x, y] = realmLocal(e.at.x, e.at.y - 78);
        mk.position.set(x, y + Math.round(Math.sin(t * 3 + i) * 3) * 2, 0);
        mats.markers[i].uniforms.uOpacity.value = lit || !onFoot ? 0 : clamp01((t - 1.6 - i * 0.12) / 0.4);
      }
    });
  });

  const sprite = (d: SpriteDef) => {
    const [x, y] = realmLocal(d.x + d.w / 2, d.y + d.h / 2);
    return { position: [x, y, 0] as [number, number, number], scale: [d.w, d.h, 1] as [number, number, number] };
  };

  return (
    <group>
      <group ref={back}>
        <mesh material={mats.sky} renderOrder={0} {...sprite(SKY)}>
          <planeGeometry />
        </mesh>
        <DriftingClouds width={REALM.width} height={REALM.height} />
      </group>
      <group ref={view}>
        <mesh geometry={geo} material={mats.ground} renderOrder={4} frustumCulled={false} {...sprite(land)} />
        {mats.pedestals.map((m, i) => (
          <mesh key={i} material={m} renderOrder={5} position={[...realmLocal(content.exhibits[i].at.x, content.exhibits[i].at.y + PEDESTAL.h * 0.15), 0]} scale={[PEDESTAL.w, PEDESTAL.h, 1]}>
            <planeGeometry />
          </mesh>
        ))}
        {content.exhibits.map((e, i) => (
          <mesh
            key={e.id}
            material={mats.glows[i]}
            renderOrder={6}
            position={[...realmLocal(e.at.x, e.at.y - (id === 'pier' ? 0 : 20)), 0]}
            scale={[id === 'pier' ? 120 : 130, id === 'pier' ? 120 : 110, 1]}
          >
            <planeGeometry />
          </mesh>
        ))}
        {/* A gate stands on the land among the walkers (he can pass in front of it); its pull swirls in its opening. */}
        {door?.gate && mats.gate && (
          <mesh
            material={mats.gate}
            renderOrder={100 + door.gate.y / 10000}
            position={[...realmLocal(door.gate.x, door.gate.y - door.gate.h / 2), 0]}
            scale={[door.gate.w, door.gate.h, 1]}
          >
            <planeGeometry />
          </mesh>
        )}
        {vortex && <primitive object={vortex.points} renderOrder={door?.gate ? 100 + door.gate.y / 10000 + 1e-6 : 5.5} />}
        <primitive object={feetFx.shadow} />
        <primitive object={feetFx.dust} />
        <primitive object={steam.points} />
        <PeersView realm={id} body={mats.hero} local={realmLocal} scale={HERO_SCALE} order={(y) => 100 + y / 10000} />
        <mesh ref={hero} material={mats.hero} visible={false}>
          <planeGeometry />
        </mesh>
        {content.exhibits.map((e, i) => (
          <mesh
            key={e.id}
            ref={(m) => {
              markers.current[i] = m;
            }}
            material={mats.markers[i]}
            renderOrder={170}
            scale={[22, 20, 1]}
          >
            <planeGeometry />
          </mesh>
        ))}
        <mesh ref={aura} material={mats.aura} renderOrder={205}>
          <planeGeometry />
        </mesh>
      </group>
      {/* Under the light's own particles (200), over everything else here. */}
      <mesh ref={shade} material={dark} renderOrder={199} visible={false} frustumCulled={false}>
        <planeGeometry />
      </mesh>
      <group ref={front}>
        <mesh material={mats.clouds} renderOrder={210} {...sprite(CLOUDS)}>
          <planeGeometry />
        </mesh>
      </group>
    </group>
  );
}
