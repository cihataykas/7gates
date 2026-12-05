import * as sfx from '../../audio/sfx';
import { hasCoffee, takeCoffee } from '../coffee';
import { actor, at, dotted, frameAt, frames, paint, seeded, weather } from './kit';
import { PALETTES } from './palettes.generated';
import type { WorldDef } from './types';

// The court's gate: a city street at golden hour. People walk by both ways along the pavement and the road; the café's
// door is open, and inside people sit over their coffee.

const LANES = { near: 700, far: 925 };
const WALKERS = 16;
// Sixteen people (two to a sheet, the top row first), each walking in six frames; one round of them is two steps,
// `stride` realm px. The men a little taller than the women.
const SHEETS = ['walk_a', 'walk_b', 'walk_c', 'walk_d', 'walk_e', 'walk_f', 'walk_g', 'walk_h'];
const MAN = 1.2;
const WOMAN = 1.1;
const TALL = [WOMAN, MAN, MAN, WOMAN, MAN, WOMAN, MAN, WOMAN, WOMAN, MAN, WOMAN, MAN, WOMAN, MAN, WOMAN, MAN];
// People as tall as the doors and café chairs make them; he is drawn to match.
// The café's counter: where he stands to order (by the espresso machine, the barista at his side, not hidden behind
// him) and where the prompt floats; and the sparrow's spot on the right window.
const COUNTER = { at: { x: 790, y: 480 }, hint: { x: 790, y: 60 } };
// The barista behind the counter, between the espresso machine and the pastry case (both in front of her, cut out of
// the painting as `counter`): where her waist meets the counter top, how tall she is from there up. At work she
// tamps, steams milk, polishes a cup, pours; asked for a coffee she picks one up, holds it, reaches it over the
// counter to him (when it is his: `give`, seconds in) and waves; then back to work.
const BARISTA = { x: 949, y: 292, height: 250, work: [0, 0, 1, 1, 2, 3, 3, 2], fps: 0.55 };
const SERVE = [
  { frame: 0, until: 1.1 },
  { frame: 1, until: 2.0 },
  { frame: 2, until: 3.2 },
  { frame: 3, until: 4.8 },
];
const GIVE = 2.6;
const BIRD = {
  x: 1420,
  y: 190,
  stay: 4.5,
  dots: [
    [0, -3, '#3b2a22'],
    [3, -3, '#3b2a22'],
    [-3, -3, '#4a3428'],
    [6, -6, '#3b2a22'],
    [9, -6, '#e0a040'],
    [0, -6, '#6b4a34'],
    [3, -6, '#6b4a34'],
    [-3, -6, '#5a3e2c'],
    [-6, -3, '#4a3428'],
    [-9, 0, '#3b2a22'],
    [0, 0, '#c9b49a'],
    [3, 0, '#c9b49a'],
  ] as [number, number, string][],
};
// The one who passes close in front: how big, where their feet are (below the frame), how fast.
const NEAR = { scale: 2.6, y: 1190, speed: 330 };
const PERSON = { height: 232, frames: 6, stride: 214 };

export const city: WorldDef = {
  id: 'city',
  name: 'The City',
  home: 'court',
  gate: { title: 'The City', sub: 'A street and a café' },
  backdrop: [
    [0, '#f2a25c'],
    [1, '#6b4a3a'],
  ],
  palette: PALETTES.city,
  heroScale: 2,
  // Out of the blue door.
  ring: { x: 668, y: 560, rx: 58, ry: 90 },
  arrive: { x: 668, y: 760 },
  rooms: {
    street: {
      walk: [
        { x: 20, y: 655 },
        { x: 1650, y: 655 },
        { x: 1650, y: 930 },
        { x: 20, y: 930 },
      ],
      obstacles: [
        { x: 47, y: 700, rx: 18, ry: 10 },
        { x: 470, y: 700, rx: 18, ry: 10 },
        { x: 752, y: 700, rx: 18, ry: 10 },
        { x: 1163, y: 700, rx: 18, ry: 10 },
        { x: 1443, y: 700, rx: 18, ry: 10 },
        { x: 187, y: 702, rx: 24, ry: 12 },
        { x: 1543, y: 702, rx: 24, ry: 12 },
        { x: 325, y: 680, rx: 40, ry: 14 },
      ],
    },
    cafe: {
      // His size here grows from the counter to the front of the room, as the painted people's does.
      depth: { y0: 460, k0: 1.75, y1: 930, k1: 2.8 },
      walk: [
        { x: 480, y: 460 },
        { x: 1260, y: 460 },
        { x: 1290, y: 560 },
        { x: 1310, y: 700 },
        { x: 1350, y: 930 },
        { x: 330, y: 930 },
        { x: 380, y: 700 },
        { x: 420, y: 560 },
      ],
      obstacles: [],
    },
  },
  passages: [
    {
      room: 'street',
      at: { x: 1360, y: 672 },
      reach: 80,
      hit: { x: 1362, y: 520, r: 100 },
      label: 'The Café',
      sub: 'Go in',
      to: 'cafe',
      spawn: { x: 840, y: 870 },
      face: 'up',
    },
    {
      room: 'cafe',
      at: { x: 840, y: 905 },
      reach: 90,
      hit: { x: 840, y: 880, r: 80 },
      label: 'The Street',
      sub: 'Go out',
      to: 'street',
      spawn: { x: 1360, y: 720 },
      face: 'down',
    },
  ],
  surface: 'stone',
  build: async (ctx) => {
    const [, , , ...cycles] = await Promise.all([
      paint(ctx, 'street', at(-30, -200, 1732), { pitch: 3, order: 1, room: 'street' }),
      paint(ctx, 'cafe', at(-30, -120, 1732), { pitch: 3, order: 1, room: 'cafe' }),
      paint(ctx, 'counter', at(-30, -120, 1732), { pitch: 3, order: 2, room: 'cafe' }),
      ...SHEETS.flatMap((sheet) => [0, 1].map((row) => frames(ctx, sheet, row, PERSON.frames, PERSON.height, 2.5))),
    ]);
    const people = Array.from({ length: WALKERS }, (_, i) => {
      const cycle = cycles[i % cycles.length];
      return { cycle, tall: TALL[i % cycles.length], fig: actor(ctx, cycle, 2.5, PERSON.height, 'street') };
    });
    // Steam off the cups inside.
    for (const [x, y] of [
      [232, 382],
      [325, 390],
      [1402, 593],
      [1430, 360],
    ])
      weather(ctx, { kind: 'ember', count: 26, area: { x: x - 10, y: y - 70, w: 20, h: 70 }, colors: ['#ffffff', '#f3e6d8'], order: 5, pitch: 2.5, speed: 0.12, alpha: 0.45 }, 'cafe');
    const [work, serve] = await Promise.all([0, 1].map((row) => frames(ctx, 'barista', row, 4, BARISTA.height, 2.5)));
    const barista = actor(ctx, work, 2.5, BARISTA.height, 'cafe');
    barista.order = 1.5;
    const rand = seeded(41);
    const walkers = people.map(({ fig, cycle, tall }) => {
      const y = LANES.near + rand() * (LANES.far - LANES.near);
      const dir = rand() < 0.5 ? -1 : 1;
      return { fig, cycle, tall, x: -150 + rand() * 1970, y, dir, speed: 48 + rand() * 34, step: rand() * PERSON.frames, pause: 0, aside: 0, greeted: -100 };
    });
    // Now and then someone passes right in front, close to the eye, big and quick.
    const passer = { fig: actor(ctx, cycles[0], 2.5, PERSON.height, 'street'), x: -400, dir: 1, next: 12, step: 0, cycle: cycles[0] };
    passer.fig.order = 200;
    // A sparrow that now and then lands on the café's window, taps at the glass and is off again.
    const bird = dotted(ctx, BIRD.dots, 3, 'cafe');
    bird.order = 2;
    const perch = { next: 14, at: -100 };
    // When he asked for his coffee (-1: not now).
    let ordered = -1;
    return {
      update: ({ t, dt, hero, room, present, use }) => {
        // Golden hour on him out on the street; the café's lamps inside.
        if (room !== 'street') {
          if (t >= perch.next) {
            perch.at = t;
            perch.next = t + BIRD.stay + 25 + Math.random() * 30;
            sfx.birdTap(0.7);
          }
          const u = t - perch.at;
          const inn = Math.min(1, u / 0.6);
          const out = Math.max(0, (u - BIRD.stay) / 0.6);
          const peck = u > 0.6 && u < BIRD.stay && Math.floor(u * 8) % 5 === 0 ? 2 : 0;
          const bx = BIRD.x + (1 - inn) * 160 + out * 200;
          const by = BIRD.y - Math.sin(inn * Math.PI) * 30 * (1 - inn) - out * 120 + peck;
          bird.set(bx, by, -1, u < BIRD.stay + 0.6 ? 1 : 0);
          // At the counter: he asks, she makes it and hands it over.
          const pan = ((BARISTA.x / 1672) * 2 - 1) * 0.8;
          if (use && ordered < 0 && !hasCoffee()) {
            ordered = t;
            sfx.coffee(pan);
          }
          const served = ordered >= 0 ? t - ordered : -1;
          if (served >= GIVE && served - dt < GIVE) {
            takeCoffee();
            sfx.cup(pan);
          }
          const step = served >= 0 ? SERVE.find((s) => served < s.until) : undefined;
          if (served >= 0 && !step) ordered = -1;
          barista.show(step ? serve[step.frame] : work[BARISTA.work[frameAt(t, BARISTA.work.length, BARISTA.fps)]]);
          barista.set(BARISTA.x, BARISTA.y, 1, 1);
          return {
            lit: { tint: [1.04, 0.94, 0.82], under: [1, 0.75, 0.4, 0.12] },
            offer: ordered < 0 && !hasCoffee() ? { at: COUNTER.at, reach: 120, label: 'order a coffee', hint: COUNTER.hint } : undefined,
            face: use ? 'up' : undefined,
          };
        }
        if (t >= passer.next && passer.x < -300) {
          passer.dir = Math.random() < 0.5 ? 1 : -1;
          passer.x = passer.dir > 0 ? -300 : 1972;
          passer.cycle = cycles[Math.floor(Math.random() * cycles.length)];
          passer.next = t + 20 + Math.random() * 25;
        }
        if (passer.x >= -300 && passer.x <= 1972) {
          passer.x += passer.dir * NEAR.speed * dt;
          passer.step = (passer.step + (NEAR.speed * dt * PERSON.frames) / (PERSON.stride * NEAR.scale)) % PERSON.frames;
          passer.fig.show(passer.cycle[Math.floor(passer.step)]);
          passer.fig.set(passer.x, NEAR.y, NEAR.scale * passer.dir, 1);
          if (passer.x < -300 || passer.x > 1972) passer.x = -400;
        } else passer.fig.set(-400, NEAR.y, 1, 0);
        for (const w of walkers) {
          // Nearer the road's edge, bigger; they slow to let him by, step aside out of his way, and turn to him as
          // they stand; now and then one says hello.
          const scale = (0.84 + ((w.y - LANES.near) / (LANES.far - LANES.near)) * 0.26) * w.tall;
          const ahead = (hero.x - w.x) * w.dir;
          const close = present && Math.abs(hero.x - (w.x + w.dir * 40)) < 70 && Math.abs(hero.y - (w.y + w.aside)) < 34;
          const coming = present && ahead > 0 && ahead < 220 && Math.abs(hero.y - w.y) < 40;
          w.pause = close ? Math.min(1, w.pause + dt * 3) : Math.max(0, w.pause - dt * 2);
          const want = coming || close ? (w.y + 1 >= hero.y ? 1 : -1) * 30 : 0;
          w.aside += (want - w.aside) * Math.min(1, dt * 2.5);
          if (w.pause > 0.8 && t - w.greeted > 25 && Math.random() < dt * 1.5) {
            w.greeted = t;
            sfx.greet(((w.x / 1672) * 2 - 1) * 0.8, w.tall > 1.15);
          }
          const v = w.speed * (1 - w.pause);
          w.x += w.dir * v * dt;
          // Their feet keep pace with the ground: a frame for every sixth of a stride. Stopped, they stand.
          w.step = (w.step + (v * dt * PERSON.frames) / (PERSON.stride * scale)) % PERSON.frames;
          if (w.x > 1822) w.x = -150;
          if (w.x < -150) w.x = 1822;
          w.fig.show(w.cycle[v > 4 ? Math.floor(w.step) : 0]);
          const facing = w.pause > 0.6 ? Math.sign(hero.x - w.x) || w.dir : w.dir;
          w.fig.set(w.x, w.y + w.aside, scale * facing, 1);
        }
        return { lit: { tint: [1.07, 0.97, 0.85] } };
      },
      dispose: () => {},
    };
  },
};
