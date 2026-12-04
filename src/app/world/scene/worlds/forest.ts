import * as sfx from '../../audio/sfx';
import { actor, at, clamp01, frameAt, frames, paint, seeded, smooth, weather } from './kit';
import { PALETTES } from './palettes.generated';
import type { WorldDef } from './types';

// The glade's gate: a quiet old forest. Up in the trees monkeys sit and watch him; come near one and it bolts off
// through the branches, walk away and after a while it comes back to its place and watches again.

// `faces`: which way the sitting drawing looks (1 right, -1 left).
const MONKEY = { faces: 1, height: 66, leapHeight: 60, flee: 270, back: 430, wait: 2.2, leap: 0.95, crouch: 0.16, land: 0.22, arc: 90 };
// Sitting: which of the six idle frames shows, a few a second (mostly just watching).
const IDLE = [0, 0, 0, 0, 2, 2, 0, 0, 1, 1, 1, 0, 0, 5, 0, 0, 3, 3, 3, 0, 0, 4, 4, 0];
// Where they sit (their feet, realm px), and which way each goes when it runs (off through the canopy).
const PERCHES = [
  { x: 420, y: 80, out: { x: 120, y: -80 } },
  { x: 1180, y: 118, out: { x: 1450, y: -90 } },
  { x: 1440, y: 152, out: { x: 1800, y: 40 } },
  { x: 330, y: 472, out: { x: 60, y: 180 } },
  { x: 1532, y: 372, out: { x: 1820, y: 200 } },
];

type MonkeyState = 'sit' | 'flee' | 'gone' | 'back';

export const forest: WorldDef = {
  id: 'forest',
  name: 'The Forest',
  home: 'glade',
  gate: { title: 'The Forest', sub: 'Tall trees, and watchers' },
  backdrop: [
    [0, '#2c4a2a'],
    [1, '#1a2a14'],
  ],
  palette: PALETTES.forest,
  ring: { x: 840, y: 520, rx: 60, ry: 90 },
  arrive: { x: 840, y: 720 },
  rooms: {
    clearing: {
      walk: [
        { x: 80, y: 680 },
        { x: 500, y: 640 },
        { x: 700, y: 600 },
        { x: 1000, y: 600 },
        { x: 1250, y: 650 },
        { x: 1600, y: 690 },
        { x: 1620, y: 905 },
        { x: 60, y: 905 },
      ],
      obstacles: [
        { x: 200, y: 850, rx: 90, ry: 30 },
        { x: 1570, y: 655, rx: 60, ry: 25 },
      ],
    },
  },
  surface: 'grass',
  build: async (ctx) => {
    // Each monkey: sitting and watching (six frames), and a leap to the right (six frames: crouch, push off, flying,
    // tucked, reaching, landing), turned the way it goes.
    const [, sitFrames, leapFrames] = await Promise.all([
      paint(ctx, 'scene', at(-30, -90, 1732), { pitch: 3, order: 1, motion: { kind: 'sway', amp: 2.4, speed: 0.8, root: 640 } }),
      frames(ctx, 'monkey_b', 0, 6, MONKEY.height, 2.2),
      frames(ctx, 'monkey_b', 1, 6, MONKEY.leapHeight, 2.2),
    ]);
    const sitters = PERCHES.map(() => actor(ctx, sitFrames, 2.2, MONKEY.height));
    const leapers = PERCHES.map(() => actor(ctx, leapFrames, 2.2, MONKEY.leapHeight));
    weather(ctx, { kind: 'leaf', count: 110, area: { x: -100, y: -60, w: 1870, h: 1000 }, colors: ['#d9a441', '#c4502c'], order: 140, pitch: 3, speed: 0.05 });
    weather(ctx, { kind: 'firefly', count: 50, area: { x: 0, y: 320, w: 1672, h: 360 }, colors: ['#fff2a8', '#d8ff9a'], order: 4, pitch: 3, glow: true });
    const rand = seeded(53);
    const monkeys = PERCHES.map((p, i) => ({ p, sit: sitters[i], leap: leapers[i], state: 'sit' as MonkeyState, since: -10, away: 0, look: rand() * 6 }));
    return {
      update: ({ t, dt, hero, present }) => {
        for (const m of monkeys) {
          const near = present && Math.hypot(hero.x - m.p.x, (hero.y - m.p.y) * 0.5) < MONKEY.flee + (m.p.y > 300 ? 0 : 80);
          const far = !present || Math.abs(hero.x - m.p.x) > MONKEY.back;
          const u = t - m.since;
          if (m.state === 'sit' && near) {
            m.state = 'flee';
            m.since = t;
            sfx.monkey((m.p.x / 1672) * 2 - 1);
            setTimeout(() => sfx.rustle((m.p.x / 1672) * 2 - 1), MONKEY.crouch * 1000);
          } else if (m.state === 'flee' && u >= MONKEY.crouch + MONKEY.leap) {
            m.state = 'gone';
            m.since = t;
            m.away = 0;
          } else if (m.state === 'gone') {
            m.away = far ? m.away + dt : 0;
            if (m.away > MONKEY.wait) {
              m.state = 'back';
              m.since = t;
              sfx.rustle((m.p.x / 1672) * 2 - 1);
            }
          } else if (m.state === 'back' && u >= MONKEY.leap * 1.4 + MONKEY.land) {
            m.state = 'sit';
            m.since = t;
          }
          // Sitting it watches, scratches, looks about. Leaping it crouches, springs, flies in an arc with its
          // body along the way it goes, reaches and lands: always facing where it is going.
          const sitting = m.state === 'sit';
          const fleeing = m.state === 'flee';
          const air = fleeing ? clamp01((u - MONKEY.crouch) / MONKEY.leap) : m.state === 'back' ? clamp01(u / (MONKEY.leap * 1.4)) : 0;
          const k = fleeing ? air : m.state === 'back' ? 1 - air : m.state === 'gone' ? 1 : 0;
          const e = smooth(k);
          const x = m.p.x + (m.p.out.x - m.p.x) * e;
          const y = m.p.y + (m.p.out.y - m.p.y) * e - Math.sin(Math.PI * e) * MONKEY.arc;
          const dir = (m.state === 'back' ? m.p.x - m.p.out.x : m.p.out.x - m.p.x) >= 0 ? 1 : -1;
          // Which leap frame: crouched before it springs, then through the flight, landed at the end.
          let frame = 0;
          if (fleeing) frame = u < MONKEY.crouch ? 0 : 1 + Math.min(3, Math.floor(air * 4));
          else if (m.state === 'back') frame = air < 1 ? 1 + Math.min(3, Math.floor(air * 4)) : 5;
          m.leap.show(leapFrames[frame]);
          m.sit.show(sitFrames[IDLE[frameAt(t + m.look * 3, IDLE.length, 2.6)]]);
          // Sitting, it keeps its eyes on him: turned his way while he is about.
          const watch = present && Math.abs(hero.x - m.p.x) < MONKEY.back * 1.6 ? (hero.x >= m.p.x ? 1 : -1) * MONKEY.faces : 1;
          m.sit.set(m.p.x, m.p.y, watch, sitting ? 1 : 0);
          m.leap.set(x, y, dir, sitting || m.state === 'gone' ? 0 : clamp01((1 - k) * 3) * (m.state === 'back' ? 1 : 1));
        }
        // Under the canopy: green, and dappled where the sun comes through the leaves as he walks.
        const dapple = 0.86 + 0.16 * Math.sin(hero.x * 0.021 + t * 0.35) * Math.sin(hero.y * 0.033 - t * 0.2);
        return { lit: { tint: [0.9 * dapple, 1.0 * dapple, 0.86 * dapple] } };
      },
      dispose: () => {},
    };
  },
};
