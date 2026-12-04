import * as sfx from '../../audio/sfx';
import { buzz } from '../haptics';
import { at, dotted, paint, piece, placed, rows, seeded, weather } from './kit';
import { PALETTES } from './palettes.generated';
import { PIECES } from './pieces.generated';
import type { WorldDef } from './types';

// The pier's gate: the deck of a ship in a gale. The sea heaves past the rails, the rain drives across, lightning
// forks down into the sea now and then (the thunder after it), the ship rolls and lifts under him (the sky and the sea
// stay where they are). The lamp on the mast swings wide with the roll, burning; the rigging and the torn sails sway
// in the wind; the wheel spins one way and back as the sea takes the rudder; when she heels hard the barrels slide
// and knock.

const DECK = at(-40, -150, 1752);
// The lamp: how stiffly it swings back under its hook, how its swing dies, how much more than the roll it swings.
const LAMP = { pull: 4.2, damp: 0.28, over: 2.4, glow: { x: 0, y: 100, r: 13 } };
// The wheel: how far it turns (radians), how often the sea takes it, how fast it follows.
const WHEEL = { turn: 2.6, every: [2.5, 6.5], pull: 3.2, damp: 2.2 };
// The barrels: how far they can slide from where they stand (realm px), how hard the slope pulls, when they let go.
const BARREL = { reach: 26, pull: 900, grip: 0.034, drag: 2.4 };
// The rigging (realm px): left of x0 and right of x1, between the yard and the rails.
const RIGGING = { x0: 690, x1: 1078, top: -70, bottom: 306 };
// Lightning: how often, and where it can fork down (realm px, to the sea at the horizon).
const BOLT = { every: [5, 12], from: [120, 1560], top: -160, sea: 214, shapes: 4 };

// A fork of lightning from the cloud to the sea: a jagged channel down, a branch or two off it (realm px from its top).
function boltDots(rand: () => number): [number, number, string][] {
  const dots: [number, number, string][] = [];
  const line = (x: number, y: number, to: number, drift: number, core: boolean) => {
    while (y < to) {
      dots.push([Math.round(x), Math.round(y), '#ffffff']);
      dots.push([Math.round(x) + 3, Math.round(y), core ? '#ffffff' : '#d8d0ff']);
      if (core) {
        dots.push([Math.round(x) - 3, Math.round(y), '#d8d0ff']);
        dots.push([Math.round(x) + 6, Math.round(y), '#b8b0ff']);
      }
      y += 2.5;
      x += (rand() - 0.5) * 6 + drift;
      if (core && rand() < 0.03) line(x, y, y + 40 + rand() * 90, (rand() - 0.5) * 3, false);
    }
  };
  line(0, 0, BOLT.sea - BOLT.top, (rand() - 0.5) * 0.8, true);
  return dots;
}

export const storm: WorldDef = {
  id: 'storm',
  name: 'The Storm',
  home: 'pier',
  gate: { title: 'The Storm', sub: 'A ship in a gale' },
  backdrop: [
    [0, '#0b1020'],
    [0.5, '#1a2438'],
    [1, '#0a1220'],
  ],
  palette: PALETTES.storm,
  ring: { x: 840, y: 520, rx: 62, ry: 92 },
  arrive: { x: 840, y: 760 },
  rooms: {
    deck: {
      walk: [
        { x: 300, y: 600 },
        { x: 560, y: 472 },
        { x: 1120, y: 472 },
        { x: 1380, y: 560 },
        { x: 1560, y: 700 },
        { x: 1620, y: 900 },
        { x: 60, y: 900 },
        { x: 120, y: 700 },
      ],
      obstacles: [
        { x: 840, y: 440, rx: 150, ry: 34 },
        { x: 380, y: 530, rx: 110, ry: 34 },
        { x: 1290, y: 520, rx: 90, ry: 30 },
        { x: 1460, y: 650, rx: 70, ry: 30 },
      ],
    },
  },
  surface: 'wood',
  build: async (ctx) => {
    const [, , deck] = await Promise.all([
      paint(ctx, 'sky', at(-260, -160, 2192, rows(0, 0.55)), { pitch: 4, order: 1, crop: rows(0, 0.55), fixed: true }),
      paint(ctx, 'sea', at(-260, 190, 2192, rows(0.06, 0.6)), {
        pitch: 4,
        order: 2,
        crop: rows(0.06, 0.6),
        motion: { kind: 'sea', amp: 11, len: 85, speed: 1.5, top: 190, foam: 1, near: 470 },
        fixed: true,
      }),
      paint(ctx, 'deck', DECK, { pitch: 3, order: 3 }),
    ]);
    const P = PIECES.storm.deck;
    const at_ = (p: (typeof P)[keyof typeof P]) => placed(p, DECK);
    const lampAt = at_(P.lamp);
    const standAt = at_(P.stand);
    const wheelC = { x: DECK.x + P.stand.wheel.x * DECK.w, y: DECK.y + P.stand.wheel.y * DECK.h };
    const wheelR = (P.stand.wheel.r * DECK.w) / 0.955;
    // Where he stands to take the wheel: just in front of its stand.
    const helmAt = { x: wheelC.x, y: standAt.pivot.y + 50 };
    const pairAt = at_(P.barrels);
    const loneAt = at_(P.barrel);
    const [lamp, wheel, stand, pair, lone] = await Promise.all([
      piece(ctx, 'lamp', lampAt.rect, lampAt.pivot, 3),
      piece(ctx, 'wheel', { x: wheelC.x - wheelR, y: wheelC.y - wheelR, w: wheelR * 2, h: wheelR * 2 }, wheelC, 3),
      piece(ctx, 'stand', standAt.rect, standAt.pivot, 3),
      piece(ctx, 'barrels', pairAt.rect, pairAt.pivot, 3),
      piece(ctx, 'barrel', loneAt.rect, loneAt.pivot, 3),
    ]);
    lamp.order = 120;
    stand.set(standAt.pivot.x, standAt.pivot.y, 1, 1);
    // The wheel in front of its stand.
    wheel.order = 100 + standAt.pivot.y / 10000 + 1e-6;
    wheel.set(wheelC.x, wheelC.y, 1, 1);
    // The flame in the lamp: a core and a halo of light, swinging with it about its hook.
    const disc = (r: number, step: number, colors: string[]): [number, number, string][] => {
      const out: [number, number, string][] = [];
      for (let y = -r; y <= r; y += step)
        for (let x = -r; x <= r; x += step) if (x * x + y * y <= r * r) out.push([LAMP.glow.x + x, LAMP.glow.y + y, colors[(x * x + y * y) / (r * r) < 0.3 ? 0 : 1]]);
      return out;
    };
    const flame = dotted(ctx, disc(LAMP.glow.r, 4, ['#fff1b8', '#ffb347']), 4, undefined, { glow: true });
    const halo = dotted(ctx, disc(LAMP.glow.r * 3.4, 9, ['#ff9a3c', '#a8501c']), 9, undefined, { glow: true });
    flame.order = 121;
    halo.order = 119;
    // The rigging sways in the wind.
    const rope = deck.material.uniforms;
    rope.uRope.value.set(RIGGING.x0, RIGGING.top, RIGGING.x1, RIGGING.bottom);
    const rain = weather(ctx, { kind: 'rain', count: 2200, area: { x: -300, y: -250, w: 2270, h: 1440 }, colors: ['#a9bccf', '#e4ecf4'], order: 150, pitch: 2.2, speed: 1.7, fixed: true });
    const back = weather(ctx, { kind: 'rain', count: 1600, area: { x: -300, y: -200, w: 2270, h: 760 }, colors: ['#6f88a1', '#a9bccf'], order: 2.5, pitch: 1.8, speed: 1.2, alpha: 0.8, fixed: true });
    const rand = seeded(17);
    // The lightning: a few forks drawn beforehand, one of them at a time, down to the sea's horizon.
    const forks = Array.from({ length: BOLT.shapes }, () => dotted(ctx, boltDots(rand), 4.5, undefined, { glow: true, fixed: true }));
    forks.forEach((f) => {
      f.order = 2.2;
      f.set(0, 0, 1, 0);
    });
    const s = { flashAt: 3 + rand() * 4, strike: -10, fork: forks[0], at: 600 };
    const swing = { a: 0, v: 0 };
    const helm = { a: 0, v: 0, to: 0, next: 3 };
    const barrels = [pair, lone].map((fig, i) => ({ fig, home: i ? loneAt.pivot : pairAt.pivot, x: 0, v: 0, held: true }));
    ctx.shared.uTint.value.setRGB(0.8, 0.86, 1);
    return {
      update: (f) => {
        const { t } = f;
        const wind = 0.55 + 0.35 * Math.sin(t * 0.31) * Math.sin(t * 0.17 + 1);
        rain.uniforms.uWind.value = wind;
        back.uniforms.uWind.value = wind * 0.8;
        rope.uRopeP.value.set(2.6, 1.4, wind, 0);
        // Lightning: a fork down into the sea, a flicker, a second; the thunder follows.
        if (t >= s.flashAt) {
          s.strike = t;
          s.flashAt = t + BOLT.every[0] + rand() * (BOLT.every[1] - BOLT.every[0]);
          s.fork = forks[Math.floor(rand() * forks.length)];
          s.at = BOLT.from[0] + rand() * (BOLT.from[1] - BOLT.from[0]);
          const delay = 0.3 + rand() * 1.4;
          sfx.thunder(delay);
          // The thunder felt in the hand as it rolls in.
          setTimeout(() => buzz([60, 30, 140]), delay * 1000);
        }
        const u = t - s.strike;
        const lit = u < 0 ? 0 : Math.max(0, Math.exp(-u * 9) * 0.95, u > 0.16 ? Math.exp(-(u - 0.16) * 7) * 0.7 : 0);
        ctx.shared.uFlash.value = lit * 0.6;
        const bolt = u < 0 ? 0 : u < 0.1 || (u > 0.16 && u < 0.32) ? 1 : Math.min(1, lit * 1.6);
        forks.forEach((fk) => fk.set(s.at, BOLT.top, 1, fk === s.fork ? bolt : 0));
        // The deck rolls and heaves.
        const roll = 0.03 * Math.sin(t * 0.55) + 0.012 * Math.sin(t * 1.31 + 0.4);
        const dt = Math.min(f.dt, 0.05);
        // The lamp hangs true while the ship rolls under it, so it swings against the deck, wide and a little late,
        // and the wind worries at it; its flame flickers.
        const target = roll * LAMP.over + 0.06 * Math.sin(t * 1.7) * wind;
        swing.v += (-LAMP.pull * (swing.a - target) - LAMP.damp * swing.v) * dt;
        swing.a += swing.v * dt;
        lamp.turn(swing.a);
        lamp.set(lampAt.pivot.x, lampAt.pivot.y, 1, 1);
        const flicker = 0.8 + 0.12 * Math.sin(t * 23) + 0.08 * Math.sin(t * 37 + 1);
        for (const [g, a] of [
          [flame, flicker],
          [halo, 0.35 * flicker],
        ] as const) {
          g.turn(swing.a);
          g.set(lampAt.pivot.x, lampAt.pivot.y, 1, a);
        }
        // The wheel: the sea takes the rudder now one way, now the other, and the wheel spins after it. He can take it
        // and spin it hard over himself.
        if (f.use) {
          helm.to = -Math.sign(helm.a || 1) * WHEEL.turn * 2.4;
          helm.v -= Math.sign(helm.a || 1) * 6;
          helm.next = t + 5;
          sfx.wheelSpin(((wheelC.x / 1672) * 2 - 1) * 0.8);
        }
        if (t >= helm.next) {
          helm.to = (rand() * 2 - 1) * WHEEL.turn;
          helm.next = t + WHEEL.every[0] + rand() * (WHEEL.every[1] - WHEEL.every[0]);
          sfx.creak(((wheelC.x / 1672) * 2 - 1) * 0.8, 0.9);
        }
        helm.v += (WHEEL.pull * (helm.to - helm.a) - WHEEL.damp * helm.v) * dt;
        helm.a += helm.v * dt;
        wheel.turn(helm.a);
        // The barrels: held by friction until she heels hard enough, then sliding down the slope and knocking.
        for (const b of barrels) {
          const slope = -roll * BARREL.pull;
          if (b.held && Math.abs(roll) > BARREL.grip) b.held = false;
          if (!b.held) {
            b.v += (slope - BARREL.drag * b.v) * dt;
            b.x += b.v * dt;
            if (Math.abs(b.x) > BARREL.reach) {
              if (Math.abs(b.v) > 12) sfx.thud(((b.home.x / 1672) * 2 - 1) * 0.8, Math.min(1, Math.abs(b.v) / 60));
              b.x = Math.sign(b.x) * BARREL.reach;
              b.v *= -0.25;
            }
            if (Math.abs(roll) < BARREL.grip * 0.4 && Math.abs(b.v) < 4) b.held = true;
          }
          b.fig.set(b.home.x + b.x, b.home.y, 1, 1);
        }
        // On him: soaked dark and cold, the lamp's warmth when he is under it, every flash of lightning, the scarf
        // whipping in the gale.
        const underLamp = Math.max(0, 1 - Math.hypot(f.hero.x - lampAt.pivot.x, f.hero.y - (lampAt.pivot.y + 260)) / 260);
        return {
          roll,
          lift: 12 * Math.sin(t * 0.9 + 0.6) + 4 * Math.sin(t * 2.1),
          offer: { at: helmAt, reach: 120, label: 'turn the wheel', hint: { x: wheelC.x, y: wheelC.y - wheelR - 12 } },
          lit: {
            tint: [0.7 + underLamp * 0.25, 0.75 + underLamp * 0.12, 0.88 - underLamp * 0.1],
            under: [1, 0.7, 0.35, underLamp * 0.25 * flicker],
            flash: lit * 0.9,
            scarf: 2.2 + wind * 1.4,
          },
        };
      },
      dispose: () => {},
    };
  },
};
