import { GATES } from './gates.generated';
import type { GateWorldId, IslandRealmId } from './realm-store';
import { LANDS, REALM } from './realms.generated';
import type { Point } from './world-map';

// Everything the islands and the book say. Island realms show their exhibits; the book holds the same story as
// chapters, written in once their island has been visited.

export type Link = { label: string; href: string };

// How an exhibit's particle sculpture is made: from an image's opaque (or saturated) pixels, or drawn on a canvas.
export type Sculpture =
  | { kind: 'image'; src: string; height: number; key?: 'alpha' | 'ink' }
  | { kind: 'draw'; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; w: number; h: number; height: number };

export type Exhibit = {
  id: string;
  title: string;
  tag: string;
  body: string;
  links?: Link[];
  // Where it stands in realm space, and where the wanderer stops to look at it.
  at: Point;
  approach: Point;
  sculpture: Sculpture;
};

export type RealmContent = {
  name: string;
  chapter: string;
  intro?: string[];
  // Which painting is its land, mirrored when its island is mirrored in the sky.
  land: keyof typeof LANDS;
  flip?: boolean;
  // A door into another realm, drawing the wanderer in as he comes near (realm px; `h` is its height): the moon
  // gate's (painted in its land) into the quantum plane, the other islands' gates into their worlds.
  door?: Door;
  spawn: Point;
  walk: Point[];
  obstacles: { x: number; y: number; rx: number; ry: number }[];
  exhibits: Exhibit[];
};

export type Door = {
  to: 'quantum' | GateWorldId;
  x: number;
  y: number;
  h: number;
  // Where it takes him (he is drawn in within `reach` of it), and where he walks to coming back out.
  foot: Point;
  reach?: number;
  out?: Point;
  // A gate standing on the land (realm px: its middle, its foot, its size).
  gate?: { src: string; x: number; y: number; w: number; h: number };
};

// A gate on an island, into the world behind it, standing with its foot at `base` (realm px), `height` tall.
function gateDoor(to: GateWorldId, base: Point, o: { height?: number; reach?: number; out?: Point } = {}): Door {
  const art = GATES[to];
  const h = o.height ?? 250;
  const w = h * art.aspect;
  const top = base.y - h;
  return {
    to,
    x: base.x + (art.open.x - 0.5) * w,
    y: top + art.open.y * h,
    h: art.open.h * h,
    foot: { x: base.x, y: base.y + 4 },
    reach: o.reach ?? 150,
    out: o.out,
    gate: { src: art.src, x: base.x, y: base.y, w, h },
  };
}

// --- Empty stands -------------------------------------------------------------------------------------------------

// The islands' stands wait for their content: each keeps its place and its inspect prompt, with no words yet and a
// plain gold crystal for a sculpture.
function drawEmpty(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.strokeStyle = '#ffd77a';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(w * 0.5, h * 0.04);
  ctx.lineTo(w * 0.86, h * 0.5);
  ctx.lineTo(w * 0.5, h * 0.96);
  ctx.lineTo(w * 0.14, h * 0.5);
  ctx.closePath();
  ctx.stroke();
  ctx.fillStyle = '#fff4d8';
  ctx.fillRect(w * 0.44, h * 0.42, w * 0.12, h * 0.16);
}

const empty = (id: string, at: Point, approach: Point, height = 100): Exhibit => ({
  id,
  title: '',
  tag: '',
  body: '',
  at,
  approach,
  sculpture: { kind: 'draw', draw: drawEmpty, w: 80, h: 100, height },
});

// --- Realms ------------------------------------------------------------------------------------------------------

// Walk areas of the lands shared by two islands (the second one mirrored).
const mirror = (points: Point[]) => points.map((p) => ({ x: REALM.width - p.x, y: p.y })).reverse();
const MEADOW_WALK: Point[] = [
  { x: 170, y: 478 },
  { x: 260, y: 432 },
  { x: 420, y: 398 },
  { x: 700, y: 368 },
  { x: 1060, y: 366 },
  { x: 1340, y: 392 },
  { x: 1480, y: 418 },
  { x: 1530, y: 468 },
  { x: 1420, y: 548 },
  { x: 1000, y: 596 },
  { x: 600, y: 596 },
  { x: 300, y: 548 },
];
const COURT_WALK: Point[] = Array.from({ length: 24 }, (_, i) => {
  const a = (i / 24) * Math.PI * 2;
  return { x: 842 + Math.cos(a) * 520, y: 412 + Math.sin(a) * 112 };
});

export const REALMS: Record<IslandRealmId, RealmContent> = {
  fountain: {
    land: 'fountain',
    name: 'The Sea Gate',
    chapter: 'Works',
    intro: ['The Sea Gate, island of Works.', 'Step onto a pedestal and the water remembers what was built there.'],
    spawn: { x: 845, y: 470 },
    walk: [
      { x: 125, y: 465 },
      { x: 340, y: 382 },
      { x: 510, y: 334 },
      { x: 1170, y: 334 },
      { x: 1360, y: 382 },
      { x: 1580, y: 468 },
      { x: 1450, y: 558 },
      { x: 1220, y: 600 },
      { x: 470, y: 600 },
      { x: 260, y: 558 },
    ],
    obstacles: [{ x: 845, y: 350, rx: 160, ry: 40 }],
    door: gateDoor('beach', { x: 575, y: 348 }),
    exhibits: [
      empty('talktofit', { x: 420, y: 455 }, { x: 470, y: 500 }),
      empty('kanit', { x: 1270, y: 455 }, { x: 1220, y: 500 }),
      empty('zengarden', { x: 640, y: 548 }, { x: 690, y: 575 }),
      empty('miniature', { x: 1050, y: 548 }, { x: 1000, y: 575 }),
    ],
  },
  terrace: {
    land: 'terrace',
    name: 'The Ember Gate',
    chapter: 'Craft',
    intro: ['The Ember Gate, island of Craft.', 'Four stations, from the model to the App Store. Walk the carpet to each.'],
    spawn: { x: 840, y: 575 },
    walk: [
      { x: 60, y: 482 },
      { x: 150, y: 422 },
      { x: 500, y: 408 },
      { x: 1180, y: 408 },
      { x: 1520, y: 422 },
      { x: 1612, y: 482 },
      { x: 1520, y: 560 },
      { x: 1200, y: 598 },
      { x: 470, y: 598 },
      { x: 150, y: 560 },
    ],
    obstacles: [],
    door: gateDoor('underworld', { x: 840, y: 428 }, { reach: 100 }),
    exhibits: [
      empty('models', { x: 300, y: 470 }, { x: 340, y: 505 }),
      empty('servers', { x: 640, y: 520 }, { x: 680, y: 548 }),
      empty('apps', { x: 1030, y: 520 }, { x: 990, y: 548 }),
      empty('shipping', { x: 1370, y: 470 }, { x: 1330, y: 505 }),
    ],
  },
  pier: {
    land: 'pier',
    name: 'The Storm Gate',
    chapter: 'Lab',
    intro: ['The Storm Gate, island of Experiments.', 'Each lantern keeps a small experiment alight. Stop under one to look.'],
    spawn: { x: 330, y: 560 },
    walk: [
      { x: 40, y: 560 },
      { x: 90, y: 515 },
      { x: 200, y: 498 },
      { x: 360, y: 478 },
      { x: 1600, y: 404 },
      { x: 1638, y: 424 },
      { x: 480, y: 586 },
      { x: 300, y: 604 },
      { x: 120, y: 602 },
      { x: 50, y: 586 },
    ],
    obstacles: [],
    // At the far end of the bridge, past the last lantern.
    door: gateDoor('storm', { x: 1522, y: 402 }, { height: 150, reach: 60, out: { x: 1430, y: 440 } }),
    exhibits: [
      // Under the six lanterns.
      empty('lantern-1', { x: 405, y: 418 }, { x: 370, y: 505 }, 90),
      empty('lantern-2', { x: 645, y: 393 }, { x: 615, y: 488 }, 90),
      empty('lantern-3', { x: 868, y: 372 }, { x: 840, y: 470 }, 90),
      empty('lantern-4', { x: 1078, y: 352 }, { x: 1052, y: 452 }, 90),
      empty('lantern-5', { x: 1272, y: 332 }, { x: 1250, y: 434 }, 90),
      empty('lantern-6', { x: 1465, y: 312 }, { x: 1445, y: 418 }, 90),
    ],
  },
  // Islands still waiting for their story: walkable, empty for now.
  meadow: {
    land: 'meadow',
    name: 'The Rail Gate',
    chapter: '',
    spawn: { x: 840, y: 480 },
    walk: MEADOW_WALK,
    obstacles: [{ x: 300, y: 395, rx: 50, ry: 22 }],
    door: gateDoor('train', { x: 1180, y: 396 }),
    exhibits: [],
  },
  glade: {
    land: 'meadow',
    flip: true,
    name: 'The Forest Gate',
    chapter: '',
    spawn: { x: 832, y: 480 },
    walk: mirror(MEADOW_WALK),
    obstacles: [{ x: REALM.width - 300, y: 395, rx: 50, ry: 22 }],
    door: gateDoor('forest', { x: REALM.width - 1180, y: 396 }),
    exhibits: [],
  },
  court: {
    land: 'islet',
    name: 'The City Gate',
    chapter: '',
    spawn: { x: 840, y: 420 },
    walk: COURT_WALK,
    obstacles: [],
    door: gateDoor('city', { x: 560, y: 341 }),
    exhibits: [],
  },
  shrine: {
    land: 'islet',
    flip: true,
    name: 'The Snow Gate',
    chapter: '',
    spawn: { x: 832, y: 420 },
    walk: mirror(COURT_WALK),
    obstacles: [],
    door: gateDoor('summit', { x: REALM.width - 560, y: 341 }),
    exhibits: [],
  },
  moongate: {
    land: 'moongate',
    name: 'The Moon Gate',
    chapter: '',
    door: { to: 'quantum', x: 840, y: 288, h: 216, foot: { x: 840, y: 404 } },
    spawn: { x: 840, y: 500 },
    walk: [
      { x: 330, y: 482 },
      { x: 450, y: 426 },
      { x: 700, y: 410 },
      { x: 790, y: 398 },
      { x: 890, y: 398 },
      { x: 980, y: 410 },
      { x: 1230, y: 426 },
      { x: 1345, y: 482 },
      { x: 1210, y: 556 },
      { x: 1000, y: 588 },
      { x: 660, y: 588 },
      { x: 460, y: 556 },
    ],
    obstacles: [],
    exhibits: [],
  },
};

// --- The book ----------------------------------------------------------------------------------------------------

export type Block =
  | { kind: 'title'; text: string }
  | { kind: 'subtitle'; text: string }
  | { kind: 'heading'; text: string; tag?: string }
  | { kind: 'text'; text: string }
  | { kind: 'link'; label: string; href: string }
  | { kind: 'rule' }
  | { kind: 'space'; size: number }
  | { kind: 'ornament' };

// A chapter: its blocks, and which island has to be visited for its ink to show (none: always written).
export type Chapter = { id: string; title: string; island?: IslandRealmId; blocks: Block[] };

// An island's exhibits as book blocks (stands still without words write nothing).
const exhibitBlocks = (realm: IslandRealmId): Block[] =>
  REALMS[realm].exhibits.filter((e) => e.title).flatMap((e) => [
    { kind: 'heading', text: e.title, tag: e.tag } as Block,
    { kind: 'text', text: e.body } as Block,
    ...(e.links ?? []).map((l) => ({ kind: 'link', label: l.label, href: l.href }) as Block),
    { kind: 'space', size: 6 } as Block,
  ]);

export const CHAPTERS: Chapter[] = [
  {
    id: 'prologue',
    title: 'Prologue',
    blocks: [
      { kind: 'space', size: 30 },
      { kind: 'ornament' },
      { kind: 'title', text: 'Cihat Aykaş' },
      { kind: 'subtitle', text: 'AI Product Engineer' },
      { kind: 'ornament' },
      { kind: 'space', size: 14 },
      {
        kind: 'text',
        text: 'I build AI products end to end: from the model to the server, from the app to the App Store, and the craft in between.',
      },
      { kind: 'space', size: 8 },
      {
        kind: 'text',
        text: 'This book writes itself as you wander. Every island you visit inks its chapter: the Sea Gate of Works, the Ember Gate of Craft, the Storm Gate of Experiments.',
      },
    ],
  },
  {
    id: 'contents',
    title: 'Contents',
    blocks: [
      { kind: 'heading', text: 'Contents' },
      { kind: 'rule' },
      { kind: 'text', text: 'I. Works — the Sea Gate' },
      { kind: 'text', text: 'II. Craft — the Ember Gate' },
      { kind: 'text', text: 'III. Lab — the Storm Gate' },
      { kind: 'text', text: 'IV. Letters' },
      { kind: 'space', size: 14 },
      {
        kind: 'text',
        text: 'Pages turn with a click, a tap, the arrow keys or a swipe. The button below (or Escape) closes the book; the sage will keep it for you.',
      },
    ],
  },
  { id: 'works', title: 'I. Works', island: 'fountain', blocks: [{ kind: 'heading', text: 'I. Works' }, { kind: 'rule' }, ...exhibitBlocks('fountain')] },
  {
    id: 'craft',
    title: 'II. Craft',
    island: 'terrace',
    blocks: [
      { kind: 'heading', text: 'II. Craft' },
      { kind: 'rule' },
      ...exhibitBlocks('terrace'),
    ],
  },
  {
    id: 'lab',
    title: 'III. Lab',
    island: 'pier',
    blocks: [
      { kind: 'heading', text: 'III. Lab' },
      { kind: 'rule' },
      ...exhibitBlocks('pier'),
    ],
  },
  {
    id: 'letters',
    title: 'IV. Letters',
    blocks: [
      { kind: 'heading', text: 'IV. Letters' },
      { kind: 'rule' },
      { kind: 'text', text: 'If something here made you curious, write. I answer letters.' },
      { kind: 'space', size: 6 },
      { kind: 'link', label: 'GitHub — cihataykas', href: 'https://github.com/cihataykas' },
      { kind: 'link', label: 'LinkedIn — mustafacihataykas', href: 'https://www.linkedin.com/in/mustafacihataykas' },
      { kind: 'space', size: 16 },
      { kind: 'text', text: 'Soon other travelers will wander these islands with you. Leave the lanterns lit.' },
      { kind: 'space', size: 20 },
      { kind: 'ornament' },
    ],
  },
];
