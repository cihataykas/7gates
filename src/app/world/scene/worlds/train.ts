import * as sfx from '../../audio/sfx';
import { actor, at, clamp01, dotted, frameAt, frames, paint, rows, seeded, strip, weather } from './kit';
import { PALETTES } from './palettes.generated';
import type { WorldDef } from './types';

// The meadow's gate: inside a steam train's carriage at sunset. Through its wide windows, nothing in the way: the
// coast (the sun going down into the open sea, its light trembling on the water, the beach close by sliding past),
// or the country (far mountains slowly, hills faster, trackside trees in a rush). Between the two the line runs
// through a mountain: the tunnel's carved portal comes along the windows, the dark closes over them (a lamp in the
// wall flicking past now and then), and the far portal lets the light back in on the other landscape. On the sofas a
// few passengers ride along: two asleep, one reading, two with music in their ears, one with his tea; he can sit
// down with them.

const LOOP = 96;
// The view: the sea's horizon (realm y), and how many times the shore comes round in a loop.
const VIEW = { horizon: 370, shore: 13 };

// Who sits where (their feet, realm px), from which sheet and row, and how they move: frames in order, per second.
const PASSENGERS = [
  { sheet: 'passengers_a', row: 0, x: 250, seq: [0, 1, 2, 2, 1, 0, 3, 0], fps: 0.7, snore: true },
  { sheet: 'passengers_a', row: 2, x: 410, seq: [0, 0, 0, 0, 1, 0, 0, 0, 2, 2, 0, 0, 3], fps: 1, page: 1 },
  { sheet: 'passengers_a', row: 1, x: 735, seq: [0, 1, 2, 3], fps: 2.3, music: true },
  { sheet: 'passengers_b', row: 2, x: 935, seq: [0, 0, 1, 1, 2, 2, 0, 0, 0, 3], fps: 0.8, cup: 3 },
  { sheet: 'passengers_b', row: 0, x: 1290, seq: [0, 1, 2, 3], fps: 2, music: true },
  { sheet: 'passengers_b', row: 1, x: 1485, seq: [0, 1, 0, 2, 0, 3], fps: 0.5, snore: true },
];
// Seated on the sofas: feet on the floor in front of them, hips on the cushion, heads at the backrest's top.
const SEAT = { feet: 768, height: 290 };
// The free places on the sofas he can sit in (realm px, where he stands to; he sits on the sofa behind).
const FREE = [
  { x: 110, y: 792 },
  { x: 1590, y: 792 },
];
// Him sitting down (hero_sit: standing, halfway down, seated, seated at ease), as tall as the passengers make him:
// how long each step of sitting down takes, and how he rests once down (seated, at ease, in turn).
const SIT = { height: 372, down: [0.16, 0.36], rest: [5, 3] };
// The tunnel: when the first comes (s) and how long between them; how fast its walls pass (realm px/s, the shore's
// pace); where its portal painting is (y, width; its left 40% is open air) and how long the dark between the
// portals is (realm px).
const TUNNEL = { first: 22, every: [40, 55], speed: 370, y: 30, w: 800, dark: 2400 };
// The windows (realm px), for how much of them the tunnel covers.
const WINDOWS = { x0: 66, x1: 1605, y0: 150, y1: 460 };
// How near (realm px) a passenger notices him, and how long he must linger by a sleeper to wake them.
const NOTICE = { near: 150, wake: 1.4, awake: 5 };

export const train: WorldDef = {
  id: 'train',
  name: 'The Train',
  home: 'meadow',
  gate: { title: 'The Train', sub: 'Through the country at sunset' },
  backdrop: [
    [0, '#e85d3a'],
    [0.35, '#f2a25c'],
    [0.6, '#f6d08a'],
    [1, '#2a1a14'],
  ],
  palette: PALETTES.train,
  // He is as big as the passengers on the sofas.
  heroScale: 3.1,
  ring: { x: 545, y: 790, rx: 78, ry: 122 },
  // In the carriage, in front of its painting.
  ringOrder: 11,
  arrive: { x: 700, y: 885 },
  loop: LOOP,
  rooms: {
    carriage: {
      walk: [
        { x: 40, y: 785 },
        { x: 1632, y: 785 },
        { x: 1632, y: 930 },
        { x: 40, y: 930 },
      ],
      obstacles: [],
    },
  },
  surface: 'carpet',
  build: async (ctx) => {
    const [coast, shore, far, mid, near] = await Promise.all([
      // Far off, the sky and the sea stand still (the sun with them); only the water moves, slowly, as open sea does.
      paint(ctx, 'coast', at(-317, VIEW.horizon - 313, 1960, rows(0.38, 0.72)), {
        pitch: 3,
        order: 1,
        crop: rows(0.38, 0.72),
        motion: { kind: 'sea', amp: 0.9, len: 70, speed: 0.15, top: VIEW.horizon, foam: 0.12 },
      }),
      // Close by, the beach rushes past (several copies of the strip make a view longer than the windows).
      strip(ctx, 'shore', -300, VIEW.horizon - 90, 456, 6, { pitch: 3, order: 2, crop: rows(0.45, 1), motion: { kind: 'scroll', tiles: VIEW.shore } }),
      // The country: several copies of each strip side by side make a view longer than the windows; `tiles` is how
      // many such views slide past in a loop (whole numbers, so the loop closes).
      strip(ctx, 'far', -300, -20, 853, 3, { pitch: 4, order: 1, crop: rows(0.05, 0.8), motion: { kind: 'scroll', tiles: 1 } }),
      strip(ctx, 'mid', -300, 250, 513, 5, { pitch: 3, order: 2, crop: rows(0.4, 1), motion: { kind: 'scroll', tiles: 3 } }),
      strip(ctx, 'near', -300, 100, 517, 5, { pitch: 3, order: 4, motion: { kind: 'scroll', tiles: 10 } }),
    ]);
    // The sun's path on the water, glittering.
    const glitter = weather(ctx, { kind: 'bubble', count: 160, area: { x: 60, y: VIEW.horizon + 4, w: 1550, h: 70 }, colors: ['#fff1b8', '#ffd27a'], order: 1.5, pitch: 2.5, glow: true });
    const lands = [
      [coast, shore, glitter],
      [far, mid, near],
    ];
    let land = 0;
    lands[1].forEach((l) => (l.vis.value = 0));
    await paint(ctx, 'carriage', at(-30, -130, 1732), { pitch: 3, order: 10 });
    const sheets = await Promise.all(PASSENGERS.map((p) => frames(ctx, p.sheet, p.row, 4, SEAT.height, 2.5)));
    const people = PASSENGERS.map((p, i) => {
      const fig = actor(ctx, sheets[i], 2.5, SEAT.height);
      fig.order = 10.5 + i * 1e-4;
      return { p, fig, frames: sheets[i], last: -1, next: 4 + i * 3.1, linger: 0, woke: -100 };
    });
    // The tunnel, passing the windows as one long thing (the carriage is drawn over it, so only the glass shows it):
    // the portal coming in, the dark inside the mountain (its rough wall, a lamp in it now and then), the far portal.
    const portalH = (TUNNEL.w * 683) / 1024;
    const [entry, exit] = await Promise.all([
      paint(ctx, 'tunnel', { x: 0, y: TUNNEL.y, w: TUNNEL.w, h: portalH }, { pitch: 3, order: 5 }),
      paint(ctx, 'tunnel', { x: 0, y: TUNNEL.y, w: TUNNEL.w, h: portalH }, { pitch: 3, order: 5, flip: true }),
    ]);
    const wall: [number, number, string][] = [];
    const stone = seeded(7);
    for (let y = 0; y < portalH; y += 6)
      for (let x = -12; x < TUNNEL.dark + 12; x += 6) {
        const v = stone();
        wall.push([x, y, v < 0.08 ? '#2a1a12' : v < 0.22 ? '#140c08' : '#0a0605']);
      }
    const dark = dotted(ctx, wall, 6);
    dark.order = 5;
    // The lamps in the wall: a warm glow each, every so far along.
    const glow: [number, number, string][] = [];
    for (let x = 500; x < TUNNEL.dark - 200; x += 700)
      for (let dy = -30; dy <= 30; dy += 6)
        for (let dx = -30; dx <= 30; dx += 6) {
          const r = Math.hypot(dx, dy);
          if (r <= 30) glow.push([x + dx, 170 + dy, r < 9 ? '#ffe6a8' : r < 18 ? '#ffb347' : '#7a4318']);
        }
    const lamps = dotted(ctx, glow, 6, undefined, { glow: true });
    lamps.order = 5.1;
    const tun = { next: TUNNEL.first, at: -100, swapped: true, roared: true };
    const tunnelLen = (TUNNEL.w * 2 + TUNNEL.dark + WINDOWS.x1) / TUNNEL.speed;
    const seat = { on: -1, at: -100 };
    const sit = await frames(ctx, 'hero_sit', 0, 4, SIT.height, 2.5);
    const sitter = actor(ctx, sit, 2.5, SIT.height);
    sitter.order = 10.5 - 1e-4;
    // The others who sit down: one figure per seat, and since when each is taken (-1: free).
    const guests = FREE.map(() => {
      const fig = actor(ctx, sit, 2.5, SIT.height);
      fig.order = 10.5 - 2e-4;
      fig.set(-999, SEAT.feet, 1, 0);
      return { fig, at: -1, id: '' };
    });
    const seatOf = (x: number, y: number) => FREE.findIndex((s) => Math.hypot(x - s.x, y - s.y) < 12);
    // Down in a few steps, then at rest, now and then easing back with eyes shut.
    const pose = (u: number) => {
      const rest = (u - SIT.down[1]) % (SIT.rest[0] + SIT.rest[1]);
      return u < SIT.down[0] ? 0 : u < SIT.down[1] ? 1 : rest < SIT.rest[0] ? 2 : 3;
    };
    // A ship somewhere out on the sunset sea, its horn faint over the rails.
    let horned = 35 + Math.random() * 30;
    return {
      update: ({ t, dt, hero, present, use, others }) => {
        // Now and then the line runs into a tunnel: its portal comes along the windows, the dark closes over them and
        // the roar shuts in; in the dark the landscape changes, and the far portal opens on the other one.
        if (t >= tun.next) {
          tun.at = t;
          tun.swapped = tun.roared = false;
          tun.next = t + tunnelLen + TUNNEL.every[0] + Math.random() * (TUNNEL.every[1] - TUNNEL.every[0]);
        }
        // Where the entry portal's painting starts (realm x); the dark after it, the far portal after that.
        const px = WINDOWS.x1 + 120 - (t - tun.at) * TUNNEL.speed;
        const darkFrom = px + TUNNEL.w;
        const darkTo = darkFrom + TUNNEL.dark;
        const running = t - tun.at < tunnelLen;
        entry.points.position.x = running ? px : -9999;
        exit.points.position.x = running ? darkTo : -9999;
        dark.set(darkFrom, TUNNEL.y, 1, running ? 1 : 0);
        lamps.set(darkFrom, TUNNEL.y, 1, running ? 1 : 0);
        // How much of the windows the tunnel has closed over (from the entry portal's stone to the far one's).
        const shut0 = px + TUNNEL.w * 0.4;
        const shut1 = darkTo + TUNNEL.w * 0.6;
        const cover = running ? clamp01((Math.min(WINDOWS.x1, shut1) - Math.max(WINDOWS.x0, shut0)) / (WINDOWS.x1 - WINDOWS.x0)) : 0;
        // Its roar from the moment the portal reaches the glass until the far one has passed.
        if (running && !tun.roared && px + TUNNEL.w * 0.4 < WINDOWS.x1) {
          tun.roared = true;
          sfx.tunnel((TUNNEL.dark + TUNNEL.w) / TUNNEL.speed);
        }
        // In the dark, the other landscape.
        if (running && !tun.swapped && darkFrom < WINDOWS.x0 && darkTo > WINDOWS.x1) {
          tun.swapped = true;
          lands[land].forEach((l) => (l.vis.value = 0));
          land = 1 - land;
          lands[land].forEach((l) => (l.vis.value = 1));
        }
        const inTunnel = cover;
        if (t > horned) {
          horned = t + 70 + Math.random() * 50;
          sfx.horn(-0.4, 0.45);
        }
        // His seat: he sits when he asks to; walking off gets him up.
        // (A seat someone else is sitting in is not his to take.)
        const taken = new Set(others.filter((o) => o.m === 'sit').map((o) => seatOf(o.x, o.y)));
        const free = FREE.findIndex((s, i) => !taken.has(i) && Math.hypot(hero.x - s.x, hero.y - s.y) < 110);
        let face: 'down' | undefined;
        if (use && free >= 0 && seat.on < 0) {
          seat.on = free;
          seat.at = t;
          hero.x = FREE[free].x;
          hero.y = FREE[free].y;
          face = 'down';
          window.setTimeout(() => sfx.sofa(true), SIT.down[1] * 1000);
        } else if (seat.on >= 0 && Math.hypot(hero.x - FREE[seat.on].x, hero.y - FREE[seat.on].y) > 4) {
          seat.on = -1;
          sfx.sofa(false);
        }
        // Seated he is drawn as the passengers are, on the sofa behind where he stood: down in a few steps, then at
        // rest, now and then easing back with his eyes shut.
        if (seat.on >= 0) {
          sitter.show(sit[pose(t - seat.at)]);
          sitter.set(FREE[seat.on].x, SEAT.feet, 1, 1);
        } else sitter.set(-999, SEAT.feet, 1, 0);
        // The passengers, and the little sounds they make. They look up at him when he comes close; a sleeper he
        // stands over too long wakes with a start, looks about, and drifts off again.
        for (const h of people) {
          const near = present && Math.abs(hero.x - h.p.x) < NOTICE.near;
          h.linger = near ? h.linger + dt : 0;
          if (h.p.snore && h.linger > NOTICE.wake && t - h.woke > NOTICE.awake + 6) {
            h.woke = t;
            sfx.wake(((h.p.x / 1672) * 2 - 1) * 0.8);
          }
          const awake = t - h.woke < NOTICE.awake;
          const k = frameAt(t + h.p.x * 0.01, h.p.seq.length, h.p.fps);
          const frame = awake ? h.p.seq[h.p.seq.length - 1] : h.p.seq[k];
          h.fig.show(h.frames[frame]);
          const look = (near && !h.p.snore) || awake ? (hero.x < h.p.x ? -1 : 1) : 1;
          h.fig.set(h.p.x, SEAT.feet, look, 1);
          const pan = ((h.p.x / 1672) * 2 - 1) * 0.8;
          if (frame !== h.last) {
            if (h.p.page !== undefined && frame === h.p.page) sfx.leaf(pan);
            if (h.p.cup !== undefined && frame === h.p.cup) sfx.cup(pan);
            h.last = frame;
          }
          if (t > h.next) {
            if (h.p.snore && !awake) sfx.snore(pan);
            if (h.p.music) sfx.headphones(pan, 8);
            h.next = t + (h.p.snore ? 4.5 : 7) + (h.p.x % 5);
          }
        }
        // The carriage: a knock at each rail joint, a slow sway.
        const joint = t % 1.15;
        const knock = Math.exp(-joint * 14) + Math.exp(-Math.abs(joint - 0.58) * 14) * 0.7;
        // On him: the low sun through the windows, gone dark in a tunnel; the poles outside flicking their shadows.
        const pole = 1 - 0.12 * Math.max(0, Math.sin(t * 9.5)) ** 8;
        const sun = (1 - inTunnel * 0.55) * pole;
        const sitting = seat.on >= 0;
        return {
          roll: 0.0025 * Math.sin(t * 1.7),
          lift: -knock * 1.6 + Math.sin(t * 2.3) * 0.6,
          lit: { tint: [1.1 * sun, 0.9 * sun, 0.76 * sun + inTunnel * 0.08] },
          sit: sitting,
          hidden: sitting,
          seen: sitting ? { m: 'sit', x: FREE[seat.on].x, y: FREE[seat.on].y } : undefined,
          face,
          offer: !sitting && free >= 0 ? { at: FREE[free], reach: 110, label: 'sit down', hint: { x: FREE[free].x, y: FREE[free].y - 200 } } : undefined,
        };
      },
      // The others sitting down: each on the sofa behind where they stood, as he sits; their names over their heads.
      others: (list, t) => {
        const tags = new Map<string, { x: number; y: number } | null>();
        const on = new Map<number, string>();
        for (const o of list) {
          const i = o.m === 'sit' ? seatOf(o.x, o.y) : -1;
          if (i >= 0 && !on.has(i)) on.set(i, o.id);
          tags.set(o.id, i >= 0 ? { x: FREE[i].x, y: SEAT.feet - SIT.height + 80 } : null);
        }
        guests.forEach((g, i) => {
          const id = on.get(i);
          if (!id) {
            g.at = -1;
            g.fig.set(-999, SEAT.feet, 1, 0);
            return;
          }
          if (g.id !== id || g.at < 0) {
            g.id = id;
            g.at = t;
          }
          g.fig.show(sit[pose(t - g.at)]);
          g.fig.set(FREE[i].x, SEAT.feet, 1, 1);
        });
        return tags;
      },
      dispose: () => {},
    };
  },
};
