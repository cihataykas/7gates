import type * as THREE from 'three';
import * as sfx from '../../audio/sfx';
import * as events from '../../net/events';
import { doorVortex } from '../door-vortex';
import { buzz } from '../haptics';
import { actor, at, clamp01, darkSpots, dotted, frameAt, frames, paint, rows, seeded, smooth, spikes, weather } from './kit';
import { PALETTES } from './palettes.generated';
import type { WorldDef } from './types';

// The terraces' gate: a cavern under the world. A river of lava runs across it, embers rise off it, and out of the
// dark at the back red eyes open and watch him: each pair a few seconds, then gone, and open somewhere else. Walk
// toward them and they shut sooner. Bats flit about under the roof. Now and then the earth shakes: the whole cavern
// trembles, dust and stones come down, the lava surges, the eyes shut and the bats scatter.
// Go too far to the right and something wakes: a demon comes striding in from the cavern's edge, stops, roars, and
// casts: its hand thrown out, black magic curling round it, and wherever he is it starts to draw him in. From then on
// flakes of him lift away toward it all the while; the nearer he is to its hand the more of him it truly tears away,
// mote by mote, into ash on its wind. He can run (it pulls a little less hard than he walks) or get to the ring and
// go. If he holds out, it does not give up: it roars at him in fury, the air shaking out of its mouth in waves, then
// casts again, harder, a warp tearing open at its hand; now it pulls harder than he can run, the ring will not take
// him, and it does not stop until there is nothing left of him. Then it turns and stalks back off the way it came,
// the whole cavern crumbles, its pixels pouring down off the screen, and he wakes on the main island.
// There is one demon for everyone in the cavern: whoever wakes it wakes it for all (see net/events.ts), each plays it
// from that same moment, and it draws in everyone there. Those it has caught everyone sees running from it and coming
// apart, as he does (`others`).

const EYES = { pairs: 5, open: 0.35, shut: 0.12, near: 260 };
const QUAKE = { every: [14, 26], for: [2.4, 3.6], shake: 9 };
const BATS = { count: 5, height: 46, fps: 13 };
const LAVA = { x: -60, y: 330, w: 1792, h: 260 };
// The demon (realm px, s): it wakes when he comes past `near`, walks in from `from` to stand at `stand` (its feet)
// at `speed`, roars for `roar` s, casts and draws him in for `pull` s; if he is still there it roars in fury for
// `fury` s and casts again until he is gone.
const DEMON = { near: 1180, from: 1960, stand: { x: 1440, y: 830 }, speed: 190, roar: 2.2, pull: 7.5, fury: 2.8 };
// When it has him: how long before it turns to go, how slowly it goes (realm px/s), how far into its going the cavern
// starts to crumble (s), how long the crumbling takes.
const AFTER = { turn: 1, speed: 120, crumble: 1.2, fall: 1.8 };
// Its three sheets: how tall it stands in each (realm px), each frame's width over its height, where its feet are
// across the frame (a fraction from the left); in the casting frames, its open hand (fractions from the left and top).
const SHEETS = {
  walk: { name: 'demon_walk', n: 6, h: 466, aspect: 317 / 403, base: 0.545, fps: 7 },
  roar: { name: 'demon_roar', n: 6, h: 505, aspect: 264 / 497, base: 0.506, fps: 7 },
  cast: { name: 'demon_cast', n: 4, h: 545, aspect: 389 / 583, base: 0.593, fps: 2.5 },
} as const;
const HAND = { x: 0.02, y: 0.35 };
// Its mouth in the roaring frames (fractions from the left and top).
const MOUTH = { x: 0.12, y: 0.25 };
// Its pull: how fast at full strength (realm px/s, less than he walks), how far its hand reaches to tear at him, how
// fast at most it tears him (of all of him, per s), how fast he comes back together out of its reach, how long the
// last of his ash takes to blow away.
const PULL = { speed: 88, reach: 380, tear: 0.32, mend: 0.12, after: 1.4 };
// Its fury: how fast it pulls now (far more than he walks), how fast at most it tears him; how long the warp takes to
// lift him off his feet into its hand, from how near it takes him (realm px); flakes of him lifting away (how much at a time, how fast), first and in its fury.
const RAGE = { speed: 270, tear: 0.55, lift: 1.8, takes: 150 };
const SHED = { cast: [0.16, 0.7], rage: [0.4, 1.3] } as const;
// The waves of its roar: how many, how far apart (s), how long each takes to spread and fade, how wide at the end,
// how fast its front bends the air (realm px/s) and how hard.
const WAVES = { n: 5, every: 0.42, life: 1.3, reach: 1.6, speed: 900, bend: 34 };
// Him, caught: how tall he is running, how fast his legs go.
const FLEE = { height: 100, fps: 9 };
// How many of the others it can be seen to have at once.
const PREY = 8;
// When each of its acts begins, from its waking (s): it walks in, roars, casts (its hand out after HAND_AT, then it
// draws for `pull`), roars in fury, and rages until he is gone.
const HAND_AT = 0.65;
const WALK_FOR = (DEMON.from - DEMON.stand.x) / DEMON.speed;
const ACTS = [
  ['walk', 0],
  ['roar', WALK_FOR],
  ['cast', WALK_FOR + DEMON.roar],
  ['fury', WALK_FOR + DEMON.roar + HAND_AT + DEMON.pull],
  ['rage', WALK_FOR + DEMON.roar + HAND_AT + DEMON.pull + DEMON.fury],
] as const;

export const underworld: WorldDef = {
  id: 'underworld',
  name: 'The Underworld',
  home: 'terrace',
  gate: { title: 'The Underworld', sub: 'Fire under the earth' },
  backdrop: [
    [0, '#040101'],
    [0.6, '#1a0503'],
    [1, '#2a0a04'],
  ],
  palette: PALETTES.underworld,
  ring: { x: 840, y: 650, rx: 62, ry: 92 },
  // Blood red, like its door.
  ringHue: [0.95, 0.05, 0.04],
  arrive: { x: 840, y: 830 },
  rooms: {
    cavern: {
      walk: [
        { x: 40, y: 610 },
        { x: 1630, y: 610 },
        { x: 1630, y: 930 },
        { x: 40, y: 930 },
      ],
      obstacles: [
        { x: 80, y: 860, rx: 120, ry: 60 },
        { x: 1580, y: 890, rx: 140, ry: 60 },
      ],
    },
  },
  surface: 'stone',
  build: async (ctx) => {
    const cave = at(-40, -110, 1752);
    const [img, , lava, batFrames, demonFrames, fleeFrames] = await Promise.all([
      ctx.image('cavern'),
      paint(ctx, 'cavern', cave, { pitch: 3, order: 1 }),
      paint(ctx, 'lava', LAVA, { pitch: 3, order: 2, crop: rows(0.62, 0.98), motion: { kind: 'lava', speed: 1.2 } }),
      frames(ctx, 'bats', 0, 6, BATS.height, 2, true),
      Promise.all([SHEETS.walk, SHEETS.roar, SHEETS.cast].map((k) => frames(ctx, k.name, 0, k.n, k.h, 3))),
      frames(ctx, 'flee', 0, 4, FLEE.height, 2.5),
    ]);
    const [walkFrames, roarFrames, castFrames] = demonFrames;
    const demon = actor(ctx, walkFrames, 3, SHEETS.cast.h);
    demon.set(0, 0, 1, 0);
    // Shows a frame of one of its sheets with its feet at (x, y), facing left (dir 1) or right (-1).
    const pose = (k: (typeof SHEETS)[keyof typeof SHEETS], g: THREE.BufferGeometry, x: number, y: number, dir: number, a = 1) => {
      demon.show(g);
      demon.set(x + (0.5 - k.base) * k.h * k.aspect * dir, y, dir, a);
    };
    const runner = actor(ctx, fleeFrames, 2.5, FLEE.height);
    runner.set(0, 0, 1, 0);
    const ash = runner.material.uniforms.uDust.value as THREE.Vector4;
    // The others it has: each running from it, coming apart toward its hand, as he does.
    const prey = Array.from({ length: PREY }, () => {
      const fig = actor(ctx, fleeFrames, 2.5, FLEE.height);
      fig.set(0, 0, 1, 0);
      return { fig, ash: fig.material.uniforms.uDust.value as THREE.Vector4, shed: fig.material.uniforms.uShed.value as THREE.Vector2 };
    });
    // The black magic about its hand: rings of violet sparks turning, and a glow of it.
    const spark = (r: number, n: number, c: string): [number, number, string][] =>
      Array.from({ length: n }, (_, i) => [Math.round(Math.cos((i / n) * 6.283) * r), Math.round(Math.sin((i / n) * 6.283) * r * 0.8), c]);
    const hex = dotted(
      ctx,
      [...spark(12, 8, '#ffffff'), ...spark(22, 14, '#f0d8ff'), ...spark(34, 20, '#c98bff'), ...spark(48, 16, '#9a5cff'), ...spark(58, 12, '#ff6ad5')],
      4,
      undefined,
      { glow: true },
    );
    hex.order = 131;
    hex.set(0, 0, 1, 0);
    const rand1 = seeded(13);
    const aura = dotted(
      ctx,
      Array.from({ length: 700 }, () => {
        const r = Math.pow(rand1(), 0.8) * 50;
        const a = rand1() * 6.283;
        return [Math.cos(a) * r, Math.sin(a) * r * 0.85, r < 12 ? '#ffffff' : r < 24 ? '#e2b8ff' : rand1() < 0.5 ? '#9b45ff' : '#c25cff'] as [number, number, string];
      }),
      3,
    );
    aura.order = 130.8;
    aura.set(0, 0, 1, 0);
    const shed = runner.material.uniforms.uShed.value as THREE.Vector2;
    // The waves out of its mouth: arcs of shaken air opening toward him, each spreading and fading.
    const arc = (r: number): [number, number, string][] => {
      const out: [number, number, string][] = [];
      for (let i = 0; i < 150; i++) {
        const a = Math.PI + (i / 149 - 0.5) * 2.6;
        for (const [dr, c] of [
          [-6, '#ffffff'],
          [-3, '#ffe2c4'],
          [0, '#ffb07a'],
          [3, '#3a0606'],
          [6, '#120202'],
        ] as const)
          out.push([Math.cos(a) * (r + dr), Math.sin(a) * (r + dr) * 0.9, c]);
      }
      return out;
    };
    const waves = Array.from({ length: WAVES.n }, () => {
      const w = dotted(ctx, arc(170), 3);
      w.order = 132;
      w.set(0, 0, 1, 0);
      return w;
    });
    // The warp at its hand, like a gate's pull: the air itself streaming in, spiralling into its palm.
    const castW = SHEETS.cast.h * SHEETS.cast.aspect;
    const palm = { x: DEMON.stand.x - SHEETS.cast.base * castW + HAND.x * castW, y: DEMON.stand.y - (1 - HAND.y) * SHEETS.cast.h };
    const warp = doorVortex({ x: palm.x, y: palm.y, h: 360, to: 'hex' }, 2600);
    warp.points.renderOrder = 130;
    warp.material.uniforms.uSize.value.copy(ctx.shared.uSize.value);
    ctx.add({ points: warp.points, dispose: warp.dispose });
    const rim = dotted(ctx, [...spark(64, 70, '#c77dff'), ...spark(69, 60, '#ff4fa0'), ...spark(74, 44, '#7a3cff'), ...spark(60, 50, '#ffffff')], 3, undefined, { glow: true });
    rim.order = 130.5;
    rim.set(0, 0, 1, 0);
    const embers = weather(ctx, { kind: 'ember', count: 520, area: { x: -60, y: 120, w: 1792, h: 380 }, colors: ['#ffb347', '#ff5a1f'], order: 3, pitch: 3, speed: 0.16, glow: true });
    weather(ctx, { kind: 'ember', count: 140, area: { x: -60, y: 380, w: 1792, h: 600 }, colors: ['#ffcf6b', '#ff7a2a'], order: 150, pitch: 3.5, speed: 0.08, glow: true });
    // What the quake brings down: fine dust everywhere, and stones.
    const dust = weather(ctx, { kind: 'snow', count: 900, area: { x: -80, y: -80, w: 1832, h: 1100 }, colors: ['#5a4136', '#8a6a55'], order: 145, pitch: 2.2, speed: 0.5, drift: 0.5, alpha: 0 });
    const stones = weather(ctx, { kind: 'rain', count: 160, area: { x: -80, y: -80, w: 1832, h: 1100 }, colors: ['#2a1a14', '#4a3226'], order: 146, pitch: 4, speed: 1.1, alpha: 0, streak: false });
    // Rock hanging from the roof close to the eye, dark against the glow.
    const rockRand = seeded(13);
    // (u: where across the view it hangs, 0..1.)
    const rocks = [
      [0.02, 120, 190],
      [0.16, 60, 110],
      [0.44, 80, 80],
      [0.7, 70, 130],
      [0.86, 140, 210],
      [0.99, 90, 150],
    ].map(([u, w, len]) => {
      const fig = dotted(ctx, spikes(rockRand, { width: w, length: len, colors: ['#140806', '#26110b', '#5a2410'], pitch: 4 }), 4);
      fig.order = 190;
      return { u, fig };
    });
    const rand0 = seeded(71);
    const bats = Array.from({ length: BATS.count }, (_, i) => ({
      fig: actor(ctx, batFrames, 2, BATS.height),
      x: rand0() * 1672,
      y: 60 + rand0() * 260,
      v: (rand0() < 0.5 ? -1 : 1) * (90 + rand0() * 80),
      ph: rand0() * 10,
      size: 0.55 + rand0() * 0.45 + (i === 0 ? 0.2 : 0),
    }));

    // Where the eyes may open: the darkest places at the back.
    const spots = darkSpots(img, cave, { x: 120, y: 20, w: 1430, h: 280 }, 0.05, 40);
    const eye = (dx: number): [number, number, string][] => [
      [dx - 3, -3, '#ff3a22'],
      [dx, -3, '#ffd0a0'],
      [dx + 3, -3, '#ff3a22'],
      [dx - 3, 0, '#9a0f08'],
      [dx, 0, '#ff2a14'],
      [dx + 3, 0, '#9a0f08'],
    ];
    const rand = seeded(29);
    const pairs = Array.from({ length: EYES.pairs }, (_, i) => ({
      fig: dotted(ctx, [...eye(-9), ...eye(9)], 3),
      at: spots[i % Math.max(1, spots.length)] ?? { x: 400 + i * 200, y: 150 },
      // When it opens, how long it stays, and when it blinks (seconds of the world's clock).
      from: 1.5 + rand() * 6,
      stay: 2 + rand() * 3,
      blink: 0.8 + rand() * 1.2,
      scale: 0.8 + rand() * 0.5,
    }));
    const place = (p: (typeof pairs)[number], t: number) => {
      const taken = pairs.filter((q) => q !== p).map((q) => q.at);
      const free = spots.filter((s) => taken.every((q) => Math.hypot(q.x - s.x, q.y - s.y) > 160));
      p.at = free[Math.floor(rand() * free.length)] ?? p.at;
      p.from = t + 0.6 + rand() * 3.5;
      p.stay = 2 + rand() * 3.5;
      p.blink = 0.6 + rand() * (p.stay - 1);
      p.scale = 0.75 + rand() * 0.55;
    };
    ctx.shared.uTint.value.setRGB(1, 0.93, 0.88);
    const q = { at: QUAKE.every[0] * 0.6 + rand() * 6, len: 3, fell: false };
    // Its roar shakes the earth: a quake now, for as long as it roars.
    const quakeNow = (t: number, len: number) => {
      // The phone shakes with the ground (where it can).
      buzz([120, 60, 180, 60, 260, 80, Math.round(len * 120)]);
      q.at = t;
      q.len = len;
      q.fell = false;
    };
    let squeaked = 0;
    // The demon: what it is doing and since when; where it stands; when it started pulling; how much of him is torn
    // away (0..1); when he was gone; when it last stamped and crumbled.
    type Act = 'none' | 'walk' | 'roar' | 'cast' | 'fury' | 'rage' | 'leave';
    // `woke`: when it woke (realm s), and `began`, that moment in the page's clock as the room told it.
    const d = { act: 'none' as Act, since: 0, x: DEMON.from, pulled: -1, torn: 0, gone: -1, stamp: -1, crumbled: 0, roared: false, rage: -1, warp: 0, lift: 0, liftAt: -1, waved: 0, stomped: -9, crumbling: false, woke: -1, began: -1 };
    // Where its hand is (realm px), for drawing the others it has.
    const handNow = { x: 0, y: 0 };
    const to = (act: Act, t: number) => {
      d.act = act;
      d.since = t;
    };
    return {
      update: ({ t, dt, hero, present, room, view, now }) => {
        // The rock close to the eye, hanging in at the top of the view, sliding by faster than the cave.
        const panX = (view.x0 + view.x1) / 2 - 836;
        for (const r of rocks) r.fig.set(view.x0 + (view.x1 - view.x0) * r.u - panX * 0.5, view.y0 - 30, 1, 1);
        // Too far to the right: it wakes, and comes, for everyone here. Or someone else has woken it: it comes from
        // when they did (one who comes in late finds it where it has got to).
        if (d.act === 'none' && present && room === 'cavern' && hero.x > DEMON.near && events.since('demon') === null) events.wake('demon');
        const began = events.since('demon');
        if (began !== null && d.act !== 'leave' && d.gone < 0 && began !== d.began) {
          d.began = began;
          d.woke = t - (now - began);
          if (d.act === 'none') {
            d.x = DEMON.from;
            d.pulled = -1;
          }
        }
        // Its act now, from when it woke (all but its going, which is his own).
        if (d.woke >= 0 && d.act !== 'leave' && d.gone < 0) {
          const u = t - d.woke;
          let i = ACTS.length - 1;
          while (i > 0 && u < ACTS[i][1]) i--;
          const [act, at] = ACTS[i];
          if (act !== d.act) {
            to(act, d.woke + at);
            d.roared = false;
            if (act === 'walk') d.x = DEMON.from;
            if (act !== 'walk') d.x = DEMON.stand.x;
            d.pulled = act === 'cast' || act === 'fury' || act === 'rage' ? d.woke + ACTS[2][1] + HAND_AT : -1;
          }
          if (act === 'walk') d.x = Math.max(DEMON.stand.x, DEMON.from - DEMON.speed * u);
        }
        const e = t - d.since;
        let fright = 0;
        let caught = false;
        if (d.act === 'walk' || d.act === 'leave') {
          // Striding in (or, done with him, back off the way it came), huge: each footfall a blow through the
          // ground, a jolt of the whole cavern, grit coming down.
          const dir = d.act === 'walk' ? 1 : -1;
          if (d.act === 'leave') d.x += AFTER.speed * dt;
          const step = frameAt(e, SHEETS.walk.n, SHEETS.walk.fps * (d.act === 'walk' ? 1 : 0.7));
          pose(SHEETS.walk, walkFrames[step], d.x, DEMON.stand.y, dir);
          const pan = clamp01(d.x / 1672) * 1.6 - 0.8;
          const nearby = clamp01(1 - (d.x - DEMON.stand.x) / (DEMON.from - DEMON.stand.x));
          if ((step === 0 || step === 3) && step !== d.stamp) {
            sfx.stomp(pan, 0.5 + nearby * 0.5);
            buzz(Math.round(25 + nearby * 55));
            d.stomped = t;
          }
          d.stamp = step;
          fright = (0.45 + nearby * 0.6) * Math.exp(-(t - d.stomped) * 7);
        } else if (d.act === 'roar') {
          // It draws breath, throws its head forward and roars, shaking it; the cavern shakes with it.
          const k = e * SHEETS.roar.fps;
          const f = k < 2 ? Math.floor(k) : 2 + (Math.floor(k - 2) % 4);
          pose(SHEETS.roar, roarFrames[f], d.x, DEMON.stand.y, 1);
          if (f >= 2 && !d.roared) {
            d.roared = true;
            sfx.roar(0.7);
            quakeNow(t, 2.6);
          }
          fright = f >= 2 ? 1 - smooth((e - DEMON.roar + 0.6) / 0.6) * 0.5 : 0.2;
        } else if (d.act === 'cast') {
          // It throws out its hand, and draws.
          const f = e < 0.35 ? 0 : e < HAND_AT ? 1 : 2 + (Math.floor((e - HAND_AT) * SHEETS.cast.fps) % 2);
          pose(SHEETS.cast, castFrames[f], d.x, DEMON.stand.y, 1);
          caught = f >= 2;
          fright = 0.12;
          // (If it has not got him when it has drawn long enough, it roars at him in fury: see ACTS.)
        } else if (d.act === 'fury') {
          // Its fury: the roar again, faster and harder, the air shaking out of its mouth in waves; the spell holds him.
          const k = e * SHEETS.roar.fps * 1.4;
          const f = k < 2 ? Math.floor(k) : 2 + (Math.floor(k - 2) % 4);
          pose(SHEETS.roar, roarFrames[f], d.x + Math.sin(t * 40) * 2, DEMON.stand.y, 1);
          if (f >= 2 && !d.roared) {
            d.roared = true;
            d.rage = t;
            sfx.roar(0.7, 2);
            quakeNow(t, 3.6);
          }
          caught = true;
          fright = 0.35;
        } else if (d.act === 'rage') {
          // And casts again, violently, until he is gone.
          const f = e < 0.15 ? 0 : e < 0.3 ? 1 : 2 + (Math.floor((e - 0.3) * SHEETS.cast.fps * 2.6) % 2);
          pose(SHEETS.cast, castFrames[f], d.x + Math.sin(t * 33) * 2.5, DEMON.stand.y, 1);
          caught = true;
          fright = 0.55 + 0.25 * Math.sin(t * 7);
        }
        // The waves out of its mouth while it roars in fury.
        const mw = SHEETS.roar.h * SHEETS.roar.aspect;
        const mouth = { x: d.x - SHEETS.roar.base * mw + MOUTH.x * mw, y: DEMON.stand.y - (1 - MOUTH.y) * SHEETS.roar.h };
        // Each one a blow: the air bends as its front goes through the cavern, everything shakes, and it booms.
        const shocks = ctx.shared.uShock.value;
        waves.forEach((w, i) => {
          const age = d.rage >= 0 ? t - d.rage - i * WAVES.every : -1;
          if (age >= 0 && d.waved <= i) {
            d.waved = i + 1;
            sfx.shockwave(0.6, 1 - i * 0.1);
            buzz(Math.round(90 - i * 12));
          }
          const s = shocks[i % shocks.length];
          const front = age * WAVES.speed;
          if (age >= 0 && front < 2400) s.set(mouth.x, mouth.y, front, WAVES.bend * (1 - front / 2400) * (1 - i * 0.08));
          else if (s.x === mouth.x) s.set(0, 0, 0, 0);
          if (age >= 0 && age < 1.2) fright = Math.max(fright, 2.2 * Math.exp(-age * 3.2) * (1 - i * 0.1));
          if (age < 0 || age > WAVES.life) return w.set(0, 0, 1, 0);
          const k = age / WAVES.life;
          w.set(mouth.x - 10 - k * 30, mouth.y, 0.12 + Math.pow(k, 0.7) * WAVES.reach, Math.pow(1 - k, 1.6) * 0.75);
        });
        // Its hand (in the casting frames), and the place under it he is drawn to.
        const cw = SHEETS.cast.h * SHEETS.cast.aspect;
        const hand = { x: d.x - SHEETS.cast.base * cw + HAND.x * cw, y: DEMON.stand.y - (1 - HAND.y) * SHEETS.cast.h };
        const into = { x: hand.x - 10, y: DEMON.stand.y + 6 };
        handNow.x = hand.x;
        handNow.y = hand.y;
        const raging = d.act === 'fury' || d.act === 'rage';
        if (caught && d.gone < 0) {
          // Wherever he is, it draws him in: a little less hard than he can walk away; in its fury, harder.
          const g = raging ? PULL.speed + smooth((t - d.since) / (d.act === 'rage' ? 1 : 3)) * (RAGE.speed - PULL.speed) * (d.act === 'rage' ? 1 : 0.4) : smooth((t - d.pulled) / 1.2) * PULL.speed;
          const dx = into.x - hero.x;
          const dy = into.y - hero.y;
          const len = Math.hypot(dx, dy) || 1;
          const k = Math.min(1, (g * dt) / len);
          hero.x += dx * k;
          hero.y = Math.min(930, Math.max(610, hero.y + dy * k));
        }
        // The nearer its hand, the more of him it tears away; out of its reach he slowly comes back together.
        const dist = Math.hypot(into.x - hero.x, (into.y - hero.y) * 1.5);
        const near = caught ? Math.pow(clamp01(1 - (dist - 40) / (PULL.reach - 40)), 1.1) : 0;
        // In its fury, once it has him near, the warp lifts him off his feet into its hand, and he is torn away as he goes.
        if (d.act === 'rage' && d.gone < 0 && (d.lift > 0 || dist < RAGE.takes)) {
          if (d.liftAt < 0) d.liftAt = t;
          d.lift = Math.min(1, d.lift + dt / RAGE.lift);
        }
        // (In its fury it holds back from tearing him on the ground: it wants him whole in its hand.)
        const want = Math.max(d.act === 'rage' ? near * 0.45 : near, d.lift);
        const tear = d.act === 'rage' ? RAGE.tear : PULL.tear;
        if (d.gone < 0) d.torn = want > d.torn ? Math.min(want, d.torn + dt * tear) : Math.max(want, d.torn - dt * PULL.mend);
        if (d.torn >= 0.999 && d.gone < 0) d.gone = t;
        // It has him: a beat, then it turns its back and goes.
        if (d.gone >= 0 && d.act !== 'leave' && t - d.gone > AFTER.turn) {
          to('leave', t);
          caught = false;
        }
        const torn = d.gone >= 0 ? 1 : d.torn;
        const struggling = caught || torn > 0.01 || d.gone >= 0;
        let drawnAt = { x: hero.x, y: hero.y };
        if (struggling) {
          // Him, running from it, his legs going, coming apart toward its hand.
          const away = hero.x <= hand.x ? 1 : -1;
          const tx = hand.x - hero.x;
          const ty = hand.y - (hero.y - FLEE.height * 0.5);
          const tl = Math.hypot(tx, ty) || 1;
          ash.set(torn, tx / tl, ty / tl, Math.min(tl, 300));
          const shiver = Math.sin(t * 31) * (1 + torn * 2);
          runner.show(fleeFrames[frameAt(t, fleeFrames.length, FLEE.fps * (caught ? 1.3 : 0.8) * (1 + d.lift))]);
          // Lifted by the warp: drawn up into its palm, turning round it ever tighter, shrinking into it.
          const up = smooth(d.lift);
          const spin = d.liftAt < 0 ? 0 : (t - d.liftAt) * (5 + up * 8);
          const orbit = up * (1 - up) * 140;
          const lx = hero.x + (hand.x - hero.x) * up + Math.cos(spin) * orbit;
          const ly = hero.y + (hand.y + FLEE.height * 0.4 - hero.y) * up + Math.sin(spin) * orbit * 0.6;
          runner.turn(up * spin * 0.6);
          runner.set(lx + shiver * (1 - up), ly, away * (1 - up * 0.65), 1);
          drawnAt = { x: lx, y: ly };
          const sh = raging ? SHED.rage : SHED.cast;
          shed.set(caught && d.gone < 0 ? sh[0] : 0, sh[1]);
          if (torn > 0.02 && torn < 1 && t - d.crumbled > 0.22 && want > d.torn - 0.01) {
            d.crumbled = t;
            sfx.crumble(torn, 0.3);
          }
        } else runner.set(0, 0, 1, 0);
        // Its magic burns about the hand while it draws.
        const lit = caught && d.act === 'cast' ? smooth((t - d.pulled) / 0.5) * (0.85 + 0.15 * Math.sin(t * 9)) : d.act === 'rage' ? 1 : 0;
        const big = d.act === 'rage' ? 1.7 : 1.15;
        hex.turn(t * (d.act === 'rage' ? 4.5 : 1.8));
        hex.set(hand.x, hand.y, big + 0.15 * Math.sin(t * 5), lit);
        aura.turn(-t * 1.2);
        aura.set(hand.x, hand.y, big * (1 + 0.1 * Math.sin(t * 7)), lit * (0.75 + 0.2 * Math.sin(t * 11)));
        // The warp at its hand: a gate's pull while it draws him, growing the nearer he is; in its fury, a torrent.
        const pullWant = d.gone >= 0 ? 0 : d.act === 'rage' ? 1.2 + near * 0.3 : caught && d.act === 'cast' ? 0.25 + near * 0.9 : d.act === 'fury' ? 0.5 : 0;
        d.warp += (pullWant - d.warp) * Math.min(1, dt * 1.5);
        const wu = warp.material.uniforms;
        wu.uTime.value = t;
        wu.uPx.value = ctx.shared.uPx.value;
        wu.uStrength.value = d.warp * (0.9 + 0.1 * Math.sin(t * 6));
        const open = d.act === 'rage' ? smooth(d.warp / 1.2) : 0;
        rim.turn(t * 3.1);
        rim.set(palm.x, palm.y, 0.1 + open * (1.1 + 0.08 * Math.sin(t * 9)), open * (0.8 + 0.2 * Math.sin(t * 13)));
        const held = d.gone >= 0;
        // Then the cavern crumbles away under him, and he is gone from it.
        const crumble = d.act === 'leave' ? clamp01((t - d.since - AFTER.crumble) / AFTER.fall) : 0;
        ctx.shared.uCrumble.value = crumble;
        if (crumble > 0 && !d.crumbling) {
          d.crumbling = true;
          sfx.collapse(AFTER.fall);
        }
        const gone = crumble >= 1;
        // The quake: rises fast, holds, dies away; the stones and dust keep falling a little after.
        if (t >= q.at + q.len + 4) {
          q.at = t + QUAKE.every[0] + rand() * (QUAKE.every[1] - QUAKE.every[0]);
          q.len = QUAKE.for[0] + rand() * (QUAKE.for[1] - QUAKE.for[0]);
          q.fell = false;
        }
        const u = t - q.at;
        if (u >= 0 && !q.fell) {
          q.fell = true;
          sfx.quake(q.len);
          setTimeout(() => sfx.rubble(rand() - 0.5), 600);
        }
        const shaking = Math.max(fright, u < 0 ? 0 : smooth(u / 0.35) * (1 - smooth((u - q.len * 0.6) / (q.len * 0.4))));
        const falling = u < 0 ? 0 : smooth(u / 0.5) * (1 - smooth((u - q.len) / 3));
        dust.material.uniforms.uAlpha.value = falling * 0.85;
        stones.material.uniforms.uAlpha.value = falling;
        lava.material.uniforms.uM.value.x = 1.2 + shaking * 4;
        embers.material.uniforms.uAlpha.value = 1 + shaking * 0.8;
        // The bats: flitting about under the roof, scattering fast when the ground shakes.
        for (const b of bats) {
          const fast = 1 + shaking * 2.2;
          b.x += b.v * fast * dt;
          if (b.x > 1800) b.v = -Math.abs(b.v);
          if (b.x < -130) b.v = Math.abs(b.v);
          const y = b.y + Math.sin(t * 1.3 + b.ph) * 40 + Math.sin(t * 3.7 + b.ph * 2) * 12;
          b.fig.show(batFrames[frameAt(t * fast + b.ph, batFrames.length, BATS.fps)]);
          b.fig.set(b.x, y, b.size * Math.sign(b.v), 1);
          b.fig.order = 140;
        }
        if (shaking > 0.5 && t - squeaked > 0.4) {
          squeaked = t;
          sfx.squeak(rand() * 1.6 - 0.8);
        }
        for (const p of pairs) {
          let u = t - p.from;
          // He comes toward them: they shut now.
          if (present && u > EYES.open && Math.abs(hero.x - p.at.x) < EYES.near && u < p.stay) {
            p.stay = u + EYES.shut;
          }
          if (u > p.stay + EYES.shut) {
            place(p, t);
            u = t - p.from;
          }
          let a = u < 0 ? 0 : u < EYES.open ? u / EYES.open : u < p.stay ? 1 : 1 - (u - p.stay) / EYES.shut;
          // A blink.
          if (Math.abs(u - p.blink) < 0.07) a = 0;
          // They glow and dim a little as they watch; when the ground shakes they shut.
          a *= (0.8 + 0.2 * Math.sin(t * 3 + p.at.x)) * (1 - shaking);
          p.fig.set(p.at.x, p.at.y, p.scale, clamp01(a));
        }
        const k = shaking * QUAKE.shake;
        // On him: the lava's red from below, stronger at its edge and flaring as it surges; the air wavering with
        // its heat; the demon's violet as its spell takes hold.
        const fire = clamp01(1 - (hero.y - 610) / 320);
        const flare = 0.85 + 0.15 * Math.sin(t * 2.3) * Math.sin(t * 3.7 + 1) + shaking * 0.5;
        const spell = d.act === 'cast' || d.act === 'rage' ? clamp01(1 - Math.abs(hero.x - (d.x - 300)) / 700) : 0;
        return {
          shake: { x: k * (Math.sin(t * 47) + 0.5 * Math.sin(t * 83)), y: k * 0.6 * Math.sin(t * 59 + 1) },
          held,
          hidden: struggling,
          seen: struggling ? { m: 'caught', x: drawnAt.x, y: drawnAt.y, v: torn } : undefined,
          bound: d.act !== 'none',
          trapped: raging,
          gone,
          lit: {
            tint: [1 - spell * 0.1, 0.84 - spell * 0.1, 0.8 + spell * 0.25],
            under: spell > 0.3 ? [0.75, 0.35, 1, spell * 0.6] : [1, 0.32, 0.08, (0.3 + fire * 0.45) * flare],
            haze: 0.4 + fire * 1.1,
          },
        };
      },
      // The others it has, as they tell it: running from it, coming apart toward its hand; no names over them.
      others: (list, t) => {
        const tags = new Map<string, { x: number; y: number } | null>();
        const caughtNow = list.filter((o) => o.m === 'caught').slice(0, PREY);
        prey.forEach((p, i) => {
          const o = caughtNow[i];
          if (!o) return p.fig.set(0, 0, 1, 0);
          const tx = handNow.x - o.x;
          const ty = handNow.y - (o.y - FLEE.height * 0.5);
          const tl = Math.hypot(tx, ty) || 1;
          p.ash.set(o.v, tx / tl, ty / tl, Math.min(tl, 300));
          const raging = d.act === 'fury' || d.act === 'rage';
          const sh = raging ? SHED.rage : SHED.cast;
          p.shed.set(o.v < 1 ? sh[0] : 0, sh[1]);
          p.fig.show(fleeFrames[frameAt(t + i * 0.37, fleeFrames.length, FLEE.fps * 1.3)]);
          const away = o.x <= handNow.x ? 1 : -1;
          p.fig.set(o.x + Math.sin(t * 31 + i) * (1 + o.v * 2), o.y, away, 1);
        });
        list.forEach((o) => tags.set(o.id, null));
        return tags;
      },
      // The shock waves are the realm's, shared with the next world: leave none of them behind.
      // (Whatever it was doing is over for him: coming back, he finds it as the room tells it then.)
      dispose: () => {
        events.end('demon');
        ctx.shared.uShock.value.forEach((v) => v.set(0, 0, 0, 0));
        ctx.shared.uCrumble.value = 0;
      },
    };
  },
};
