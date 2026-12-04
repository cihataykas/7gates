import * as sfx from '../../audio/sfx';
import { actor, at, dotted, frameAt, frames, paint, rows, strip, weather } from './kit';
import { PALETTES } from './palettes.generated';
import type { WorldDef } from './types';

// The meadow's gate: inside a steam train's carriage, running along the coast at sunset. Through its wide windows,
// nothing in the way: the sun going down into the open sea, its light trembling on the water, and the beach close
// by sliding past (wet sand, surf, dunes, now and then a palm). On the sofas a few passengers ride along: two asleep,
// one reading, two with music in their ears, one with his tea.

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
// The free places on the sofas he can sit in (realm px, where he sits), and the tunnels: how often, how long.
const FREE = [
  { x: 105, y: 792 },
  { x: 1590, y: 792 },
];
const TUNNEL = { every: [45, 80], len: 4.2 };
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
  ring: { x: 545, y: 836, rx: 50, ry: 76 },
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
    await Promise.all([
      // Far off, the sky and the sea stand still (the sun with them); only the water moves, slowly, as open sea does.
      paint(ctx, 'coast', at(-317, VIEW.horizon - 313, 1960, rows(0.38, 0.72)), {
        pitch: 3,
        order: 1,
        crop: rows(0.38, 0.72),
        motion: { kind: 'sea', amp: 0.9, len: 70, speed: 0.15, top: VIEW.horizon, foam: 0.12 },
      }),
      // Close by, the beach rushes past (several copies of the strip make a view longer than the windows).
      strip(ctx, 'shore', -300, VIEW.horizon - 90, 456, 6, { pitch: 3, order: 2, crop: rows(0.45, 1), motion: { kind: 'scroll', tiles: VIEW.shore } }),
    ]);
    // The sun's path on the water, glittering.
    weather(ctx, { kind: 'bubble', count: 160, area: { x: 60, y: VIEW.horizon + 4, w: 1550, h: 70 }, colors: ['#fff1b8', '#ffd27a'], order: 1.5, pitch: 2.5, glow: true });
    await paint(ctx, 'carriage', at(-30, -130, 1732), { pitch: 3, order: 10 });
    const sheets = await Promise.all(PASSENGERS.map((p) => frames(ctx, p.sheet, p.row, 4, SEAT.height, 2.5)));
    const people = PASSENGERS.map((p, i) => {
      const fig = actor(ctx, sheets[i], 2.5, SEAT.height);
      fig.order = 10.5 + i * 1e-4;
      return { p, fig, frames: sheets[i], last: -1, next: 4 + i * 3.1, linger: 0, woke: -100 };
    });
    // The dark of a tunnel over the windows (the carriage is drawn over it, so only the glass goes black).
    const dark: [number, number, string][] = [];
    for (let y = 0; y < 520; y += 6) for (let x = 0; x < 1740; x += 6) dark.push([x, y, (x / 6 + y / 6) % 7 === 0 ? '#2a1a12' : '#0b0706']);
    const tunnel = dotted(ctx, dark, 6);
    tunnel.order = 5;
    const tun = { next: TUNNEL.every[0] * 0.5, at: -100 };
    const seat = { on: -1, at: -100 };
    // A ship somewhere out on the sunset sea, its horn faint over the rails.
    let horned = 35 + Math.random() * 30;
    return {
      update: ({ t, dt, hero, present, use }) => {
        // Now and then the line runs into a tunnel: the windows go black (lamps flicking past), the roar shuts in.
        if (t >= tun.next) {
          tun.at = t;
          tun.next = t + TUNNEL.every[0] + Math.random() * (TUNNEL.every[1] - TUNNEL.every[0]);
          sfx.tunnel(TUNNEL.len);
        }
        if (t > horned) {
          horned = t + 70 + Math.random() * 50;
          sfx.horn(-0.4, 0.45);
        }
        const tu = t - tun.at;
        const inTunnel = tu < TUNNEL.len ? Math.min(1, tu / 0.25, (TUNNEL.len - tu) / 0.35) : 0;
        const lamp = inTunnel > 0.9 && Math.floor(tu * 3.2) % 3 === 0 ? 0.75 : 1;
        tunnel.set(-40, VIEW.horizon - 330, 1, inTunnel * lamp);
        // His seat: he sits when he asks to; walking off gets him up.
        const free = FREE.findIndex((s) => Math.hypot(hero.x - s.x, hero.y - s.y) < 110);
        let face: 'down' | undefined;
        if (use && free >= 0 && seat.on < 0) {
          seat.on = free;
          seat.at = t;
          hero.x = FREE[free].x;
          hero.y = FREE[free].y;
          face = 'down';
          sfx.sofa(true);
        } else if (seat.on >= 0 && Math.hypot(hero.x - FREE[seat.on].x, hero.y - FREE[seat.on].y) > 4) {
          seat.on = -1;
          sfx.sofa(false);
        }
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
          face,
          offer: !sitting && free >= 0 ? { at: FREE[free], reach: 110, label: 'sit down', hint: { x: FREE[free].x, y: FREE[free].y - 200 } } : undefined,
        };
      },
      dispose: () => {},
    };
  },
};
