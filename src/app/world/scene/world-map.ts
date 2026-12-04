import type { IslandRealmId } from './realm-store';
import { ART, PLATFORM_KINDS, STEPS } from './sprites.generated';

// The world is twice the painted miniature in each direction. The original island scene (traced in its own
// 1672×941 "scene" space) sits at ISLAND_ORIGIN; everything exported here is in world space (y down).

export type Point = { x: number; y: number };
export type Dir = 'down' | 'up' | 'left' | 'right';

export const WORLD = { width: ART.width * 2, height: ART.height * 2 };
export const ISLAND_ORIGIN: Point = { x: 1500, y: 800 };
const fromScene = (p: Point): Point => ({ x: p.x + ISLAND_ORIGIN.x, y: p.y + ISLAND_ORIGIN.y });

// Top surface of the island garden: in front of the pavilion and the tree, behind the cliff edge and the falls.
const GARDEN_SCENE: Point[] = [
  { x: 600, y: 550 },
  { x: 690, y: 541 },
  { x: 760, y: 552 },
  { x: 850, y: 545 },
  { x: 905, y: 533 },
  { x: 1110, y: 533 },
  { x: 1150, y: 518 },
  { x: 1250, y: 520 },
  { x: 1300, y: 540 },
  { x: 1400, y: 548 },
  { x: 1500, y: 560 },
  { x: 1522, y: 574 },
  { x: 1480, y: 588 },
  { x: 1350, y: 596 },
  { x: 1250, y: 604 },
  { x: 1150, y: 606 },
  { x: 1050, y: 600 },
  { x: 960, y: 590 },
  { x: 880, y: 575 },
  { x: 790, y: 568 },
  { x: 700, y: 566 },
  { x: 600, y: 562 },
];

// Footprints the wanderer walks around in the garden: lantern and rock bases, the stone lantern, the maple trunk.
const OBSTACLES_SCENE = [
  { x: 658, y: 548, rx: 16, ry: 6 },
  { x: 988, y: 591, rx: 16, ry: 6 },
  { x: 1211, y: 601, rx: 17, ry: 6 },
  { x: 1430, y: 561, rx: 18, ry: 6 },
  { x: 1298, y: 568, rx: 32, ry: 8 },
  { x: 765, y: 550, rx: 30, ry: 8 },
  { x: 1052, y: 550, rx: 24, ry: 7 },
  { x: 1335, y: 535, rx: 10, ry: 5 },
];

// Walkable top of each platform kind, in the sprite's own unit box (0..1, y down): a polygon or an ellipse.
type Shape = { poly: [number, number][] } | { ellipse: [number, number, number, number] };
export type PlatformKind = keyof typeof PLATFORM_KINDS;

const PLATFORM_WALK: Record<PlatformKind, Shape> = {
  terrace: {
    poly: [
      [0.053, 0.36], [0.277, 0.328], [0.489, 0.338], [0.745, 0.328], [0.957, 0.358], [0.989, 0.438],
      [0.947, 0.522], [0.745, 0.577], [0.489, 0.602], [0.234, 0.577], [0.064, 0.522], [0.026, 0.448],
    ],
  },
  islet: { ellipse: [0.5, 0.363, 0.432, 0.127] },
  meadow: {
    poly: [
      [0.282, 0.34], [0.564, 0.321], [0.872, 0.33], [0.979, 0.387], [0.949, 0.472], [0.718, 0.519],
      [0.436, 0.538], [0.154, 0.519], [0.038, 0.462], [0.103, 0.377],
    ],
  },
  fountain: {
    poly: [[0.09, 0.36], [0.92, 0.36], [0.98, 0.44], [0.86, 0.62], [0.13, 0.62], [0.03, 0.46]],
  },
  pier: {
    poly: [[0.03, 0.44], [0.2, 0.42], [0.98, 0.24], [0.99, 0.36], [0.25, 0.66], [0.06, 0.64]],
  },
  moongate: { ellipse: [0.51, 0.57, 0.42, 0.14] },
};

// Where each platform floats in the world (sprite top-left), optionally mirrored.
export const PLATFORMS: { kind: PlatformKind; x: number; y: number; flip?: boolean }[] = [
  { kind: 'terrace', x: 1560, y: 1090 },
  { kind: 'meadow', x: 1180, y: 1430 },
  { kind: 'islet', x: 1340, y: 600 },
  { kind: 'pier', x: 640, y: 880 },
  { kind: 'fountain', x: 260, y: 300 },
  { kind: 'moongate', x: 1900, y: 270 },
  { kind: 'islet', x: 2700, y: 420, flip: true },
  { kind: 'meadow', x: 120, y: 1150, flip: true },
];

const ellipse = (cx: number, cy: number, rx: number, ry: number, n = 20): Point[] =>
  Array.from({ length: n }, (_, i) => ({ x: cx + rx * Math.cos((i / n) * Math.PI * 2), y: cy + ry * Math.sin((i / n) * Math.PI * 2) }));

function platformArea(p: (typeof PLATFORMS)[number]): Point[] {
  const { w, h } = PLATFORM_KINDS[p.kind];
  const shape = PLATFORM_WALK[p.kind];
  const unit = 'poly' in shape ? shape.poly.map(([u, v]) => ({ x: u, y: v })) : ellipse(...shape.ellipse);
  return unit.map((q) => ({ x: p.x + (p.flip ? 1 - q.x : q.x) * w, y: p.y + q.y * h }));
}

// Everything walkable, in world space.
export const WALK_AREAS: Point[][] = [GARDEN_SCENE.map(fromScene), ...PLATFORMS.map(platformArea)];
export const OBSTACLES = OBSTACLES_SCENE.map((o) => ({ ...o, ...fromScene(o) }));

// From the garden's edge down the floating steps, through the middle of each step's top face.
export const STAIR_PATH: Point[] = [
  { x: 1200, y: 598 },
  ...STEPS.map((s) => ({ x: s.x + s.w / 2, y: s.y + s.h * 0.35 })),
].map(fromScene);

// Where the painted wanderer stood on the stairway.
export const START: Point = fromScene({ x: 1411, y: 763 });

export type SpotId = 'pavilion' | 'tree' | 'spirit';
type Hit = { kind: 'rect'; x0: number; y0: number; x1: number; y1: number } | { kind: 'circle'; x: number; y: number; r: number };

const o = ISLAND_ORIGIN;
// Things to click on: where the hit area is, where the wanderer goes, and which way he then faces.
export const SPOTS: { id: SpotId; hit: Hit; approach: Point; face: Dir }[] = [
  {
    id: 'spirit',
    hit: { kind: 'circle', x: 1440 + o.x, y: 290 + o.y, r: 48 },
    approach: fromScene({ x: 1392, y: 566 }),
    face: 'up',
  },
  {
    id: 'pavilion',
    hit: { kind: 'rect', x0: 868 + o.x, y0: 290 + o.y, x1: 1112 + o.x, y1: 532 + o.y },
    approach: fromScene({ x: 985, y: 550 }),
    face: 'up',
  },
  {
    id: 'tree',
    hit: { kind: 'rect', x0: 1118 + o.x, y0: 300 + o.y, x1: 1262 + o.x, y1: 517 + o.y },
    approach: fromScene({ x: 1178, y: 540 }),
    face: 'up',
  },
];

export const SPIRIT_HOME: Point = fromScene({ x: 1440, y: 290 });

export function spotAt(p: Point) {
  return SPOTS.find(({ hit }) =>
    hit.kind === 'rect'
      ? p.x >= hit.x0 && p.x <= hit.x1 && p.y >= hit.y0 && p.y <= hit.y1
      : Math.hypot(p.x - hit.x, p.y - hit.y) <= hit.r,
  );
}

// Every floating island is a door: hovering one names it, and the light that comes near is drawn into it. `platform`
// indexes PLATFORMS.
export const GATES: { realm: IslandRealmId; platform: number; title: string; sub: string }[] = [
  { realm: 'fountain', platform: 4, title: 'The Sea Gate', sub: 'Works' },
  { realm: 'terrace', platform: 0, title: 'The Ember Gate', sub: 'Craft' },
  { realm: 'pier', platform: 3, title: 'The Storm Gate', sub: 'Lab' },
  { realm: 'meadow', platform: 1, title: 'The Rail Gate', sub: 'A train through the country' },
  { realm: 'court', platform: 2, title: 'The City Gate', sub: 'A street and a café' },
  { realm: 'moongate', platform: 5, title: 'The Moon Gate', sub: 'Someone waits inside' },
  { realm: 'shrine', platform: 6, title: 'The Snow Gate', sub: 'Snow on the high peaks' },
  { realm: 'glade', platform: 7, title: 'The Forest Gate', sub: 'Tall trees, and watchers' },
];
