import * as sfx from '../../audio/sfx';
import { makeLayer, sampleImage, type Motes } from '../particle-world';
import { actor, at, cast, dotted, frameAt, frames, paint, rows, seeded, smooth, weather } from './kit';
import { PALETTES } from './palettes.generated';
import type { WorldDef } from './types';

// The fountain's gate: a beach in the sun, no one on it. Ships sail along the horizon, gulls wheel over the water,
// the sea glitters, and the waves run up the sand one after another, big and small, and draw back, each as loud as
// it is big.

const SEA = { horizon: 92, shore: 320 };
// The surf line painted along the sand (realm y), and what is in front of it there and stays put: the palm's trunk,
// and the two parasols' canopies (half ellipses over their rims) and poles.
const FOAM = { top: 318, bottom: 372, height: 46 };
// The ball in the sand's painting (realm px, its middle and radius), how near he kicks it, how hard it goes, how soon
// the sand stops it, and where it can roll.
const BALL = { x: 1182, y: 870, r: 58, reach: 70, kick: 340, drag: 1.3, box: { x0: 120, x1: 1560, y0: 470, y1: 900 } };
const PARASOLS = [
  { x: 175, rim: 484, rx: 168, ry: 182, pole: 18 },
  { x: 1590, rim: 444, rx: 182, ry: 196, pole: 18 },
];
const inFront = (x: number, y: number) =>
  x < 48 || PARASOLS.some((p) => (y <= p.rim && ((x - p.x) / p.rx) ** 2 + ((y - p.rim) / p.ry) ** 2 < 1) || Math.abs(x - p.x) < p.pole);
// The waves on the sand: how far up the biggest runs (realm px), how long one takes, the wait between them.
const SURF = { reach: 74, for: [3.2, 4.6], gap: [0.6, 2.4], dry: 3.5 };
// The ships: which of the sheet's four, how tall at the horizon, how far out (realm y), how fast.
const SHIPS = [
  { i: 0, height: 74, y: 128, v: 7 },
  { i: 2, height: 52, y: 112, v: -10 },
  { i: 1, height: 34, y: 150, v: 14 },
  { i: 3, height: 26, y: 104, v: -9 },
];
const SHIP_H = 74;
const GULLS = { count: 3, height: 42, fps: 9 };

export const beach: WorldDef = {
  id: 'beach',
  name: 'The Beach',
  home: 'fountain',
  gate: { title: 'The Beach', sub: 'Sun, sand and the sea' },
  backdrop: [
    [0, '#5aa7e0'],
    [1, '#f2c46a'],
  ],
  palette: PALETTES.beach,
  ring: { x: 840, y: 480, rx: 60, ry: 90 },
  arrive: { x: 840, y: 670 },
  rooms: {
    sand: {
      walk: [
        { x: 150, y: 400 },
        { x: 1350, y: 385 },
        { x: 1560, y: 430 },
        { x: 1610, y: 905 },
        { x: 60, y: 905 },
        { x: 70, y: 450 },
      ],
      obstacles: [
        { x: 245, y: 625, rx: 175, ry: 48 },
        { x: 1495, y: 575, rx: 200, ry: 45 },
        { x: 1365, y: 770, rx: 120, ry: 45 },
        { x: 290, y: 905, rx: 230, ry: 40 },
        { x: 185, y: 505, rx: 22, ry: 12 },
        { x: 1595, y: 490, rx: 22, ry: 12 },
      ],
    },
  },
  surface: 'sand',
  build: async (ctx) => {
    const [, sandImg, ships, gullFrames] = await Promise.all([
      paint(ctx, 'sea', at(-60, -40, 1792, rows(0, 0.7)), {
        pitch: 3,
        order: 1,
        crop: rows(0, 0.7),
        motion: { kind: 'sea', amp: 2.2, len: 60, speed: 0.9, top: SEA.horizon, foam: 0.3 },
      }),
      ctx.image('sand'),
      cast(ctx, 'ships', 4, SHIPS.length, SHIP_H, 2, undefined, (i) => SHIPS[i].i),
      frames(ctx, 'gulls', 0, 6, GULLS.height, 2, true),
    ]);
    weather(ctx, { kind: 'bubble', count: 180, area: { x: 0, y: SEA.horizon + 10, w: 1672, h: SEA.shore - SEA.horizon - 10 }, colors: ['#fffbe0', '#ffffff'], order: 2, pitch: 2.5, glow: true });
    // The sand, and its painted surf line apart from it (the white of it, outside what stands in front), so the line
    // itself can run up the beach and back while the sand it leaves bare is the sea's.
    const sandRect = at(-60, -200, 1792);
    const all = sampleImage(sandImg, sandRect, 3);
    const foamy = (i: number) => {
      const x = all.pos[i * 3];
      const y = all.pos[i * 3 + 1];
      if (y < FOAM.top || y > FOAM.bottom) return false;
      if (inFront(x, y)) return false;
      const [r, g, b] = [all.col[i * 3], all.col[i * 3 + 1], all.col[i * 3 + 2]];
      return b > 0.55 && (r + g + b) / 3 > 0.6;
    };
    // The beach ball, lifted out of the painting to be kicked about: its own figure, and the sand under it filled in
    // with the sand around it.
    const inBall = (i: number) => Math.hypot(all.pos[i * 3] - BALL.x, all.pos[i * 3 + 1] - BALL.y) < BALL.r;
    const ballDots: [number, number, string][] = [];
    const around = [0, 0, 0, 0];
    for (let i = 0; i < all.seed.length; i++) {
      const d = Math.hypot(all.pos[i * 3] - BALL.x, all.pos[i * 3 + 1] - BALL.y);
      if (d < BALL.r) {
        const hex = '#' + [0, 1, 2].map((c) => Math.round(Math.min(1, all.col[i * 3 + c]) * 255).toString(16).padStart(2, '0')).join('');
        ballDots.push([all.pos[i * 3] - BALL.x, all.pos[i * 3 + 1] - BALL.y, hex]);
      } else if (d < BALL.r * 1.4 && all.pos[i * 3 + 1] < BALL.y - BALL.r * 0.3) {
        for (let c = 0; c < 3; c++) around[c] += all.col[i * 3 + c];
        around[3]++;
      }
    }
    for (let i = 0; i < all.seed.length; i++)
      if (inBall(i) && around[3]) for (let c = 0; c < 3; c++) all.col[i * 3 + c] = (around[c] / around[3]) * (0.97 + Math.random() * 0.06);
    const ball = dotted(ctx, ballDots, 3);
    const roll = { x: BALL.x, y: BALL.y, vx: 0, vy: 0, spin: 0, hop: 0, hv: 0, last: { x: 0, y: 0 } };
    const split = (keep: (i: number) => boolean): Motes => {
      const idx = Array.from({ length: all.seed.length }, (_, i) => i).filter(keep);
      return {
        pos: Float32Array.from(idx.flatMap((i) => [all.pos[i * 3], all.pos[i * 3 + 1], all.pos[i * 3 + 2]])),
        col: Float32Array.from(idx.flatMap((i) => [all.col[i * 3], all.col[i * 3 + 1], all.col[i * 3 + 2]])),
        seed: Float32Array.from(idx.map((i) => all.seed[i])),
      };
    };
    // What stands in front (the parasols, the palm, all of it above the surf line) stays as it is, over the surf.
    const front = (i: number) => all.pos[i * 3 + 1] < FOAM.top - 6 || (all.pos[i * 3 + 1] < 560 && inFront(all.pos[i * 3], all.pos[i * 3 + 1]));
    ctx.add(makeLayer(ctx.shared, split(front), { rect: sandRect, pitch: 3, order: 3.3 }));
    const shore = [false, true].map((foam) => {
      // (Above the surf line the sand's cut-out edge leaves stray dark specks over the sea: not those.)
      const l = makeLayer(ctx.shared, split((i) => !front(i) && foamy(i) === foam && (foam || all.pos[i * 3 + 1] >= FOAM.top + 8)), { rect: sandRect, pitch: 3, order: foam ? 3.2 : 3, motion: { kind: 'shore', top: FOAM.top, height: FOAM.height, foam } });
      ctx.add(l);
      return l.material.uniforms.uShore.value as { set: (x: number, y: number, z: number, w: number) => void };
    });
    const rand = seeded(61);
    const fleet = ships.map((fig, k) => ({ fig, s: SHIPS[k], x: 100 + rand() * 1500, ph: rand() * 6 }));
    fleet.forEach((f) => (f.fig.order = 1.5 + f.s.y / 10000));
    const gulls = Array.from({ length: GULLS.count }, (_, i) => ({
      fig: actor(ctx, gullFrames, 2, GULLS.height),
      cx: 300 + i * 520 + rand() * 200,
      cy: 60 + rand() * 120,
      r: 140 + rand() * 160,
      w: (rand() < 0.5 ? -1 : 1) * (0.18 + rand() * 0.12),
      ph: rand() * 6.3,
      size: 0.6 + rand() * 0.4,
      // Startled: off up and away from him a while, then back.
      scare: 0,
      away: 0,
      cried: -10,
    }));
    gulls.forEach((g) => (g.fig.order = 140));
    const wave = { start: 0.5, len: 4, size: 0.8, shape: 0, ran: 0, peak: -10 };
    let cried = 4;
    // Now and then one of the ships far out sounds its horn.
    let horned = 20 + rand() * 20;
    return {
      update: (f) => {
        const { t, dt, hero, present } = f;
        // The ball: he runs into it and it goes, the way he was going, hopping and rolling until the sand stops it.
        const mx = hero.x - roll.last.x;
        const my = hero.y - roll.last.y;
        roll.last = { x: hero.x, y: hero.y };
        const gap = Math.hypot(roll.x - hero.x, (roll.y - hero.y) * 1.4);
        // Asked to (E, a tap on it): kicked away from him, whichever way he stands.
        if (f.use) {
          const len = Math.hypot(roll.x - hero.x, roll.y - hero.y) || 1;
          roll.vx = ((roll.x - hero.x) / len) * BALL.kick * 1.2;
          roll.vy = ((roll.y - hero.y) / len) * BALL.kick * 0.7;
          roll.hv = 200;
          sfx.kick(((roll.x / 1672) * 2 - 1) * 0.8, 1.2);
        } else if (present && gap < BALL.reach && Math.hypot(mx, my) > 0.2 && Math.hypot(roll.vx, roll.vy) < 120) {
          const len = Math.hypot(mx, my);
          const power = 0.8 + Math.random() * 0.4;
          roll.vx = (mx / len) * BALL.kick * power;
          roll.vy = (my / len) * BALL.kick * power * 0.6;
          roll.hv = 160 * power;
          sfx.kick(((roll.x / 1672) * 2 - 1) * 0.8, power);
        }
        const fric = Math.exp(-dt * BALL.drag);
        roll.vx *= fric;
        roll.vy *= fric;
        roll.x += roll.vx * dt;
        roll.y += roll.vy * dt;
        if (roll.x < BALL.box.x0 || roll.x > BALL.box.x1) {
          roll.x = Math.max(BALL.box.x0, Math.min(BALL.box.x1, roll.x));
          roll.vx *= -0.5;
        }
        if (roll.y < BALL.box.y0 || roll.y > BALL.box.y1) {
          roll.y = Math.max(BALL.box.y0, Math.min(BALL.box.y1, roll.y));
          roll.vy *= -0.5;
        }
        roll.hv -= 600 * dt;
        roll.hop = Math.max(0, roll.hop + roll.hv * dt);
        if (roll.hop === 0) roll.hv = Math.abs(roll.hv) > 60 ? -roll.hv * 0.4 : 0;
        roll.spin += (roll.vx * dt) / BALL.r;
        ball.order = 100 + roll.y / 10000;
        ball.turn(roll.spin);
        ball.set(roll.x, roll.y - roll.hop, 1, 1);
        // The ships: along the horizon, rising and dipping on the swell, leaning a little.
        for (const f of fleet) {
          f.x += f.s.v * dt;
          if (f.x > 1800) f.x = -130;
          if (f.x < -130) f.x = 1800;
          f.fig.turn(Math.sin(t * 0.8 + f.ph) * 0.03);
          f.fig.set(f.x, f.s.y + Math.sin(t * 1.1 + f.ph) * 1.5, (f.s.height / SHIP_H) * Math.sign(f.s.v), 1);
        }
        // The gulls: wheeling in wide loops, flapping, now and then gliding.
        for (const g of gulls) {
          const a = t * g.w + g.ph;
          // He walks in under one's loop (or runs at the shore under it): it climbs and wheels off, crying.
          const under = present && Math.abs(hero.x - (g.cx + g.away)) < g.r + 60;
          if (under && g.scare < 0.2 && t - g.cried > 6) {
            g.cried = t;
            sfx.takeoff((((g.cx + g.away) / 1672) * 2 - 1) * 0.8);
          }
          g.scare += ((under ? 1 : 0) - g.scare) * Math.min(1, dt * (under ? 1.6 : 0.25));
          g.away += ((under ? Math.sign(g.cx + g.away - hero.x || 1) * 420 : 0) - g.away) * Math.min(1, dt * (under ? 0.9 : 0.12));
          const x = g.cx + g.away + Math.cos(a) * g.r;
          const y = g.cy - g.scare * 70 + Math.sin(a) * g.r * 0.28;
          const dir = -Math.sin(a) * Math.sign(g.w) >= 0 ? 1 : -1;
          const gliding = Math.sin(t * 0.5 + g.ph * 3) > 0.35 && g.scare < 0.3;
          g.fig.show(gullFrames[gliding ? 2 : frameAt(t + g.ph, gullFrames.length, GULLS.fps)]);
          g.fig.set(x, y, g.size * dir, 1);
        }
        if (t > horned) {
          horned = t + 50 + rand() * 40;
          const f = fleet[Math.floor(rand() * fleet.length)];
          sfx.horn(((f.x / 1672) * 2 - 1) * 0.8, 0.8);
        }
        if (t > cried) {
          cried = t + 4 + rand() * 7;
          const g = gulls[Math.floor(rand() * gulls.length)];
          sfx.gull(((g.cx / 1672) * 2 - 1) * 0.8);
        }
        // The waves on the sand: one runs up and draws back, a breath, the next; the sound with its size. The run:
        // quick up the slope, slowing, then sliding back; the sand it covered stays dark a while after.
        let u = (t - wave.start) / wave.len;
        if (u >= 1) {
          wave.start = t + SURF.gap[0] + rand() * (SURF.gap[1] - SURF.gap[0]);
          wave.len = SURF.for[0] + rand() * (SURF.for[1] - SURF.for[0]);
          wave.size = 0.35 + rand() * 0.65;
          wave.shape = rand() * 6.3;
          u = (t - wave.start) / wave.len;
          setTimeout(() => sfx.surf(wave.size, rand() * 0.6 - 0.3), Math.max(0, (wave.start - t) * 1000));
        }
        const k = u <= 0 ? 0 : u < 0.38 ? 1 - Math.pow(1 - u / 0.38, 2.4) : 1 - smooth((u - 0.38) / 0.62);
        const run = wave.size * SURF.reach * k;
        if (u >= 0.38 && wave.peak < wave.start) {
          wave.peak = t;
          wave.ran = wave.size * SURF.reach;
        }
        const wet = Math.max(0, 1 - (t - wave.peak) / SURF.dry);
        shore.forEach((v) => v.set(run, Math.max(run, wave.ran * (wet > 0 ? 1 : 0)), wet, wave.shape));
        // In the sun, the sand throwing its warmth up at him.
        const resting = Math.hypot(roll.vx, roll.vy) < 30;
        return {
          lit: { tint: [1.06, 1.01, 0.94], under: [1, 0.85, 0.5, 0.12] },
          offer: resting ? { at: { x: roll.x, y: roll.y + 30 }, reach: 95, label: 'kick the ball', hint: { x: roll.x, y: roll.y - BALL.r - 14 } } : undefined,
        };
      },
      dispose: () => {},
    };
  },
};
