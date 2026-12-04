import * as sfx from '../../audio/sfx';
import { at, paint, rows, weather } from './kit';
import { makePrints } from '../particle-world';
import { PALETTES } from './palettes.generated';
import type { WorldDef } from './types';

// The shrine's gate: a mountain top in the snow. Peaks on peaks to the horizon, cloud drifting between, snow falling
// near and far in gusts, the prayer flags rippling and snapping in it, the old pine moving.

// The prayer flags in the painting (realm px), fastened along the pole at the left.
const FLAGS = { x0: 112, y0: 88, x1: 580, y1: 345 };
// His footprints in the snow: one every `stride` px he walks, a foot's width to either side, gone after `life` s.
const PRINTS = { stride: 22, side: 7, life: 16, max: 110 };

export const summit: WorldDef = {
  id: 'summit',
  name: 'The Summit',
  home: 'shrine',
  gate: { title: 'The Summit', sub: 'Snow on the high peaks' },
  backdrop: [
    [0, '#3f5f9a'],
    [0.4, '#8fb0d8'],
    [0.58, '#f2d6bd'],
    [1, '#f8efe6'],
  ],
  // White snow, with its greys: the painting's own whites are warm, and the cold extras would turn it ice blue.
  palette: [...PALETTES.summit, '#ffffff', '#f3f4f5', '#e3e6e9', '#cdd2d6'],
  cold: false,
  ring: { x: 840, y: 540, rx: 62, ry: 92 },
  arrive: { x: 840, y: 770 },
  rooms: {
    top: {
      walk: [
        { x: 250, y: 520 },
        { x: 600, y: 490 },
        { x: 1100, y: 490 },
        { x: 1340, y: 525 },
        { x: 1450, y: 620 },
        { x: 1360, y: 850 },
        { x: 1060, y: 900 },
        { x: 300, y: 900 },
        { x: 190, y: 800 },
        { x: 130, y: 610 },
      ],
      obstacles: [],
    },
  },
  surface: 'snow',
  build: async (ctx) => {
    const [, top] = await Promise.all([
      // Low enough that their feet go down behind the summit's snow, with no sky between.
      paint(ctx, 'peaks', at(-150, 84, 1972, rows(0.3, 0.66)), { pitch: 4, order: 1, crop: rows(0.3, 0.66) }),
      paint(ctx, 'top', at(-60, -30, 1792, rows(0.12, 1)), {
        pitch: 3,
        order: 3,
        crop: rows(0.12, 1),
        motion: { kind: 'sway', amp: 2.2, speed: 1.5, root: 470 },
      }),
    ]);
    const mist = weather(ctx, { kind: 'mist', count: 90, area: { x: -200, y: 300, w: 2070, h: 150 }, colors: ['#ffffff', '#dce8f4'], order: 2, pitch: 5, speed: 0.012, alpha: 0.9 });
    const far = weather(ctx, { kind: 'snow', count: 2200, area: { x: -200, y: -120, w: 2070, h: 1160 }, colors: ['#ffffff', '#dfe9f5'], order: 4, pitch: 2, speed: 0.06, drift: 1.6 });
    const near = weather(ctx, { kind: 'snow', count: 520, area: { x: -200, y: -120, w: 2070, h: 1160 }, colors: ['#ffffff', '#eef4fb'], order: 160, pitch: 3.4, speed: 0.11, drift: 2.4 });
    ctx.shared.uTint.value.setRGB(0.98, 0.99, 1.04);
    const flags = top.material.uniforms;
    flags.uWave.value.set(FLAGS.x0, FLAGS.y0, FLAGS.x1, FLAGS.y1);
    const prints = makePrints(ctx.shared, { max: PRINTS.max, life: PRINTS.life, color: '#b9c1ca', pitch: 2.6, order: 3.5, spread: 1.7 });
    ctx.add(prints);
    const trail = { x: NaN, y: NaN, foot: 1 };
    let snapped = 0;
    // His breath in the cold, every few seconds (quicker walking); a shiver now and then when he stands still.
    const cold = { breath: 1.5, shiver: -10, still: 0 };
    return {
      update: ({ t, dt, hero, walking, present }) => {
        // Where he walks the snow keeps his steps a while, left, right, left, then fills them in.
        if (!walking || Number.isNaN(trail.x)) {
          trail.x = hero.x;
          trail.y = hero.y;
        } else {
          const dx = hero.x - trail.x;
          const dy = hero.y - trail.y;
          const d = Math.hypot(dx, dy);
          if (d >= PRINTS.stride) {
            trail.foot = -trail.foot;
            prints.step(hero.x + (-dy / d) * PRINTS.side * trail.foot, hero.y + (dx / d) * PRINTS.side * trail.foot * 0.5, t);
            trail.x = hero.x;
            trail.y = hero.y;
          }
        }
        // Gusts: the snow drives sideways, then settles; the flags ripple harder and snap.
        const gust = Math.pow(0.5 + 0.5 * Math.sin(t * 0.23) * Math.sin(t * 0.11 + 2), 2);
        far.uniforms.uWind.value = 0.15 + gust * 0.9;
        near.uniforms.uWind.value = 0.2 + gust * 1.3;
        mist.uniforms.uWind.value = gust;
        flags.uWaveP.value.set(2.5 + gust * 6, 4 + gust * 4, 34, 0);
        if (gust > 0.45 && t - snapped > 1.4) {
          snapped = t;
          sfx.flap(-0.75, gust);
        }
        let breath = false;
        if (present && t >= cold.breath) {
          breath = true;
          cold.breath = t + (walking ? 1.4 : 2.4) + Math.random() * 0.8;
        }
        cold.still = walking ? 0 : cold.still + dt;
        if (present && cold.still > 3 && t - cold.shiver > 7 + Math.random() * 4) cold.shiver = t;
        const shiver = t - cold.shiver < 1.1 ? 1 : gust > 0.7 && !walking ? 0.6 : 0;
        return { lit: { tint: [0.88, 0.94, 1.08], breath, shiver, scarf: 1.4 + gust * 1.4 } };
      },
      dispose: () => {},
    };
  },
};
