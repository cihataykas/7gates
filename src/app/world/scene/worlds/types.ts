import type * as THREE from 'three';
import type { soundState } from '../../audio/engine';
import type { NetDir, NetMode } from '../../net/protocol';
import type { Ring, WorldUniforms } from '../particle-world';
import type { GateWorldId, IslandRealmId } from '../realm-store';
import type { Dir, Point } from '../world-map';

// The seven worlds behind the islands' gates (the moon gate's is the quantum plane).
export type WorldId = GateWorldId;

export type Obstacle = { x: number; y: number; rx: number; ry: number };

// A place within a world he can walk (the street, the café inside). `depth`: how much bigger than the world's own size
// he is here, from `k0` at y0 (far) to `k1` at y1 (near), for a painting whose floor recedes.
export type Room = { walk: Point[]; obstacles: Obstacle[]; depth?: { y0: number; k0: number; y1: number; k1: number } };

// A way from one room into another (the café's door and back out), used with E or a click.
export type Passage = {
  room: string;
  at: Point; // where he stands to use it
  reach: number;
  hit: { x: number; y: number; r: number }; // what the pointer can click
  label: string;
  sub: string;
  to: string;
  spawn: Point;
  face: Dir;
};

export type WorldFrame = {
  t: number;
  dt: number;
  hero: Point;
  walking: boolean;
  room: string;
  // He is there on foot (not light, not crossing).
  present: boolean;
  // He used what the world offered last frame (E, its prompt, or a click on it).
  use: boolean;
  // What of the world is on screen now (realm px, the camera following him): for things close to the eye.
  view: { x0: number; y0: number; x1: number; y1: number };
  // The page's clock (s, performance.now), for what began elsewhere (see net/events.ts).
  now: number;
  // The other travelers in his room, as they are drawn now.
  others: Other[];
};

// Another traveler in the world, as the network has them (see net/protocol.ts NetState): where (realm px), facing,
// what they are doing, how far along (0..1).
export type Other = { id: string; x: number; y: number; d: NetDir; m: NetMode; v: number };

// Something in a world he can use on foot: where he stands for it, how near counts, what the prompt says and where it
// floats (realm px).
export type Offer = { at: Point; reach: number; label: string; hint: Point };

// What a world does each frame besides its layers' own motion; it may rock the deck (a ship in a storm, a train's
// carriage: all but what was added `fixed`) and shake the whole view (an earthquake). It may also take him: `held`,
// he no longer walks where he is told (the world moves him, through `hero`); `hidden`, his sprite is not drawn (the
// world draws him its own way); `bound`, he cannot just leave (he must walk out through the ring); `trapped`, not
// even through the ring; `gone`, he is lost there and comes back on the main island. `offer`, something near he can
// use (see Offer); `sit`, he is sitting (drawn so); `face`, turn him this way now. `seen`: while the world draws him
// its own way (hidden), how the others are to see him (the world draws them so too, see Life.others).
export type WorldSway = {
  roll?: number;
  lift?: number;
  shake?: { x: number; y: number };
  held?: boolean;
  hidden?: boolean;
  bound?: boolean;
  trapped?: boolean;
  gone?: boolean;
  lit?: HeroLight;
  offer?: Offer;
  sit?: boolean;
  face?: Dir;
  seen?: { m: 'sit' | 'caught'; x: number; y: number; v?: number };
};

// How a world lights and weathers him this frame (all optional, neutral when absent): `tint` multiplies his colors
// (wet and dark in the rain, cold blue on the mountain), `under` a light from below (rgb 0..1, strength: the lava),
// `flash` a white flash (lightning), `shiver` and `haze` in his pixels, `scarf` how hard it flaps (1 = as the wind
// has it), `breath` a puff of his breath now (the cold).
export type HeroLight = {
  tint?: [number, number, number];
  under?: [number, number, number, number];
  flash?: number;
  shiver?: number;
  haze?: number;
  scarf?: number;
  breath?: boolean;
};
export type Life = {
  update: (f: WorldFrame) => WorldSway | void;
  // Draws the others the world draws its own way (sitting on its sofa, in the demon's grip: see WorldSway.seen),
  // after update, each frame; says where each one's name goes (realm px, over their head), or null for none.
  others?: (list: Other[], t: number) => Map<string, { x: number; y: number } | null>;
  dispose: () => void;
};

export type BuildCtx = {
  shared: WorldUniforms;
  // Puts something in the world, in a room (all rooms if none); its `vis` fades it with its room.
  // `fixed`: it does not rock with the deck (see Life), as the sky and the sea around a ship.
  add: (o: { points?: THREE.Object3D; mesh?: THREE.Object3D; vis?: { value: number }; fixed?: boolean; dispose: () => void }, room?: string) => void;
  image: (name: string) => Promise<HTMLImageElement>;
};

export type WorldDef = {
  id: WorldId;
  name: string;
  // The island whose gate leads here.
  home: IslandRealmId;
  gate: { title: string; sub: string };
  backdrop: [number, string][];
  // Colors the pixel pass may use here on top of the miniature's own.
  palette: string[];
  ring: Ring;
  // Where the ring draws among the layers (above everything painted, if the world's own front covers it).
  // false: without the quantum plane's cold colors in its pixels (white snow stays white).
  cold?: boolean;
  // His size here over the realms' usual (a nearer painting, a bigger him).
  heroScale?: number;
  // The ring's own color, if not the sky's (rgb 0..1).
  ringHue?: [number, number, number];
  ringOrder?: number;
  // Where he stands up after his light comes out of the ring.
  arrive: Point;
  rooms: Record<string, Room>;
  passages?: Passage[];
  surface: (typeof soundState)['surface'];
  // Seconds in the scenery's loop (the train), else none.
  loop?: number;
  build: (ctx: BuildCtx) => Promise<Life>;
};
