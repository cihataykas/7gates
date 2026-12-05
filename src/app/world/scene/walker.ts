import type { NavGrid } from './nav';
import { WANDERER } from './sprites.generated';
import type { Dir, Point } from './world-map';

const SPEED = 115; // art px per second
const STRIDE = 15; // art px per animation frame, so feet don't slide

export const ROW: Record<Dir, number> = { down: 0, up: 1, left: 2, right: 3 };
// Standing still he takes the sheet's standing frame (its fifth column); a sheet without one has him hold the walk
// frame of each row whose feet are closest together.
const IDLE: Record<Dir, number> =
  WANDERER.cols > 4 ? { down: 4, up: 4, left: 4, right: 4 } : { down: 0, up: 2, left: 1, right: 1 };
const STOP = 0.09; // s without a step before he counts as standing (a frame or two of no input is not a stop)
const now = () => performance.now() / 1000;

// The wanderer's feet in art space, the path he is following and his walk-cycle state.
export class Walker {
  pos: Point;
  dir: Dir = 'up';
  path: Point[] = [];
  moving = false;
  sitting = false;
  // How much bigger than usual he is here (a nearer room): he walks that much faster, his steps that much longer.
  size = 1;
  private stride = 0;
  private steppedAt = -1e9;
  // Standing about: the way he faced when he stopped, a glance away and when it ends, and when the next one comes.
  private restDir: Dir | null = null;
  private glanceUntil = 0;
  private nextGlance = 0;
  // Body motion within the frame (see pose): the lean and its speed (a spring), and when it was last stepped.
  private lean = 0;
  private leanV = 0;
  private posedAt = -1;
  private onArrive: (() => void) | null = null;

  constructor(start: Point) {
    this.pos = { ...start };
  }

  goTo(nav: NavGrid, target: Point, onArrive?: () => void) {
    const path = nav.findPath(this.pos, target);
    if (!path) return false;
    this.path = path;
    this.sitting = false;
    this.onArrive = onArrive ?? null;
    return true;
  }

  // Walk a fixed route, walkable or not (into a doorway, out of one).
  walkRoute(route: Point[], onArrive?: () => void) {
    this.path = route.map((p) => ({ ...p }));
    this.sitting = false;
    this.onArrive = onArrive ?? null;
  }

  face(dir: Dir) {
    this.dir = dir;
    if (this.restDir !== null) this.restDir = dir;
    this.glanceUntil = 0;
  }

  // `input` is a keyboard direction (-1..1 per axis); it cancels any click path.
  update(dt: number, nav: NavGrid, input: Point) {
    const before = { ...this.pos };
    if (input.x || input.y) {
      this.path = [];
      this.onArrive = null;
      this.sitting = false;
      // Full speed on the keys; the joystick walks as fast as it is tilted.
      const len = Math.hypot(input.x, input.y);
      const pace = (Math.min(1, len) / len) * SPEED * this.size * dt;
      this.pos = nav.slide(this.pos, input.x * pace, input.y * pace);
    } else if (this.path.length) {
      let budget = SPEED * this.size * dt;
      while (budget > 0 && this.path.length) {
        const next = this.path[0];
        const d = Math.hypot(next.x - this.pos.x, next.y - this.pos.y);
        if (d <= budget) {
          this.pos = { ...next };
          this.path.shift();
          budget -= d;
        } else {
          this.pos = { x: this.pos.x + ((next.x - this.pos.x) / d) * budget, y: this.pos.y + ((next.y - this.pos.y) / d) * budget };
          budget = 0;
        }
      }
      if (!this.path.length && this.onArrive) {
        const done = this.onArrive;
        this.onArrive = null;
        done();
      }
    }
    const dx = this.pos.x - before.x;
    const dy = this.pos.y - before.y;
    const moved = Math.hypot(dx, dy);
    this.moving = moved > 0.01;
    if (this.moving) {
      this.steppedAt = now();
      this.stride += moved / this.size;
      // Vertical rows read better on the stairway's diagonals, so prefer them unless clearly sideways.
      this.dir = Math.abs(dx) > Math.abs(dy) * 1.3 ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'up' : 'down';
    }
  }

  // Moved from outside (another traveler's wanderer, as the network tells it): the same stride and walk cycle as
  // walking himself, facing the way they say.
  drive(p: Point, dir: Dir) {
    const moved = Math.hypot(p.x - this.pos.x, p.y - this.pos.y);
    this.pos = { x: p.x, y: p.y };
    this.dir = dir;
    this.moving = moved > 0.01;
    if (this.moving) {
      this.steppedAt = now();
      this.stride += moved / this.size;
    }
  }

  // Walking or standing, by when he last stepped: update() is not called every frame (dialogs, the door), so the
  // `moving` flag alone can stay stuck on his last stride.
  private standing() {
    return now() - this.steppedAt;
  }

  // Every frame. Standing, he turns to look at what the pointer is on (`look`, in his own space); left alone a while,
  // now and then he glances off to one side and back, as if taking in the view.
  idle(look: Point | null) {
    const still = this.standing();
    if (still < STOP || this.sitting) {
      this.restDir = null;
      this.glanceUntil = 0;
      return;
    }
    const t = now();
    if (this.restDir === null) {
      this.restDir = this.dir;
      this.nextGlance = t + 5 + Math.random() * 3;
    }
    if (look && still > 0.3) {
      const dx = look.x - this.pos.x;
      const dy = look.y - this.pos.y;
      if (Math.hypot(dx, dy) > 24) {
        this.dir = Math.abs(dx) > Math.abs(dy) * 0.9 ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'up' : 'down';
        this.restDir = this.dir;
      }
      this.glanceUntil = 0;
      this.nextGlance = t + 4 + Math.random() * 3;
      return;
    }
    if (this.glanceUntil && t > this.glanceUntil) {
      this.dir = this.restDir;
      this.glanceUntil = 0;
      this.nextGlance = t + 6 + Math.random() * 5;
    } else if (!this.glanceUntil && t > this.nextGlance) {
      const side: Dir[] = this.restDir === 'left' || this.restDir === 'right' ? ['down'] : ['left', 'right'];
      this.dir = side[Math.floor(Math.random() * side.length)];
      this.glanceUntil = t + 1.3 + Math.random() * 0.9;
    }
  }

  walking() {
    return this.standing() < STOP;
  }

  frame() {
    return this.standing() < STOP ? Math.floor(this.stride / STRIDE) % 4 : IDLE[this.dir];
  }

  // How his body moves inside the frame, for the sprite shader (texels: x bob, y lean, z breath). Every frame.
  // Walking: on the rows whose art keeps his head level (up, right) the body rises on each passing step; seen from
  // the front or back he shifts his weight over the foot that is down; sideways he leans into the stride. A critically
  // damped spring carries the lean, so setting off tips him forward and stopping eases him back upright, no rocking.
  // Standing: he breathes (chest and head rise a pixel and settle, every few seconds) and sways slowly on his feet.
  pose(out: { x: number; y: number; z: number }) {
    const t = now();
    const dt = this.posedAt < 0 ? 0 : Math.min(0.05, t - this.posedAt);
    this.posedAt = t;
    const still = this.standing();
    const walking = still < STOP;
    const f = Math.floor(this.stride / STRIDE) % 4;
    const side = this.dir === 'left' ? -1 : this.dir === 'right' ? 1 : 0;
    let target = walking ? side * 1.7 : 0;
    if (walking && !side) target = f < 2 ? 1 : -1;
    this.leanV += ((target - this.lean) * 140 - this.leanV * 24) * dt;
    this.lean += this.leanV * dt;
    if (walking || this.sitting) {
      out.x = walking && (this.dir === 'up' || this.dir === 'right') && f % 2 ? 1.6 : 0;
      out.y = this.lean;
      out.z = 0;
      return out;
    }
    const k = Math.min(1, (still - STOP) / 0.6);
    out.x = 0;
    out.y = this.lean + Math.sin(still * ((Math.PI * 2) / 7)) * 0.95 * k;
    out.z = (0.5 - 0.5 * Math.cos(still * ((Math.PI * 2) / 3.4))) * 1.2 * k;
    return out;
  }
}
