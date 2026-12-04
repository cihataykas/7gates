import { OBSTACLES, STAIR_PATH, WALK_AREAS, WORLD, type Point } from './world-map';

// What a grid is built from: walk areas minus ellipse obstacles, plus corridors along paths (the stairway).
export type NavMap = {
  width: number;
  height: number;
  areas: Point[][];
  obstacles: { x: number; y: number; rx: number; ry: number }[];
  corridors: Point[][];
};

const WORLD_MAP: NavMap = { ...WORLD, areas: WALK_AREAS, obstacles: OBSTACLES, corridors: [STAIR_PATH] };

const CELL = 6;
const STAIR_HALF_WIDTH = 9;

function insidePolygon(p: Point, poly: Point[]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function distanceToSegment(p: Point, a: Point, b: Point) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

// Walkability grid over the world with A* on top: walk areas (garden, platforms) minus obstacle footprints,
// plus a corridor along the stairway. Each shape only visits the cells inside its own bounding box.
export class NavGrid {
  readonly cols: number;
  readonly rows: number;
  private readonly open: Uint8Array;
  private readonly height: number;

  constructor(map: NavMap = WORLD_MAP) {
    this.cols = Math.ceil(map.width / CELL);
    this.rows = Math.ceil(map.height / CELL);
    this.height = map.height;
    this.open = new Uint8Array(this.cols * this.rows);
    const fill = (x0: number, y0: number, x1: number, y1: number, test: (p: Point) => boolean, value: number) => {
      const c0 = Math.max(0, Math.floor(x0 / CELL));
      const c1 = Math.min(this.cols - 1, Math.ceil(x1 / CELL));
      const r0 = Math.max(0, Math.floor(y0 / CELL));
      const r1 = Math.min(this.rows - 1, Math.ceil(y1 / CELL));
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          if (test({ x: (c + 0.5) * CELL, y: (r + 0.5) * CELL })) this.open[r * this.cols + c] = value;
        }
      }
    };
    for (const area of map.areas) {
      const xs = area.map((p) => p.x);
      const ys = area.map((p) => p.y);
      fill(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), (p) => insidePolygon(p, area), 1);
    }
    for (const o of map.obstacles) {
      fill(o.x - o.rx, o.y - o.ry, o.x + o.rx, o.y + o.ry, (p) => ((p.x - o.x) / o.rx) ** 2 + ((p.y - o.y) / o.ry) ** 2 < 1, 0);
    }
    for (const path of map.corridors) for (let i = 1; i < path.length; i++) {
      const a = path[i - 1];
      const b = path[i];
      const m = STAIR_HALF_WIDTH;
      fill(
        Math.min(a.x, b.x) - m,
        Math.min(a.y, b.y) - m,
        Math.max(a.x, b.x) + m,
        Math.max(a.y, b.y) + m,
        (p) => distanceToSegment(p, a, b) < m,
        1,
      );
    }
  }

  private cell(p: Point) {
    const c = Math.floor(p.x / CELL);
    const r = Math.floor(p.y / CELL);
    return c < 0 || r < 0 || c >= this.cols || r >= this.rows ? -1 : r * this.cols + c;
  }

  private center(i: number): Point {
    return { x: ((i % this.cols) + 0.5) * CELL, y: (Math.floor(i / this.cols) + 0.5) * CELL };
  }

  walkable(p: Point) {
    const i = this.cell(p);
    return i >= 0 && this.open[i] === 1;
  }

  // Closest walkable point within `reach`, searching the cells around `p`.
  nearest(p: Point, reach = 40): Point | null {
    if (this.walkable(p)) return p;
    const c0 = Math.floor(p.x / CELL);
    const r0 = Math.floor(p.y / CELL);
    const rings = Math.ceil(reach / CELL);
    let best: Point | null = null;
    let bestD = Infinity;
    for (let dr = -rings; dr <= rings; dr++) {
      for (let dc = -rings; dc <= rings; dc++) {
        const c = c0 + dc;
        const r = r0 + dr;
        if (c < 0 || r < 0 || c >= this.cols || r >= this.rows || !this.open[r * this.cols + c]) continue;
        const q = this.center(r * this.cols + c);
        const d = Math.hypot(q.x - p.x, q.y - p.y);
        if (d < bestD && d <= reach) {
          bestD = d;
          best = q;
        }
      }
    }
    return best;
  }

  // First walkable point straight below `p`: where something dropped from there lands. Null if it falls through.
  groundBelow(p: Point): Point | null {
    for (let y = p.y - CELL; y < this.height; y += CELL / 2) {
      const q = { x: p.x, y };
      if (this.walkable(q)) return q;
    }
    return null;
  }

  private clear(a: Point, b: Point) {
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (CELL / 2));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      if (!this.walkable({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })) return false;
    }
    return true;
  }

  // A* over 8-connected cells, then string-pulled so the wanderer walks straight wherever he can.
  findPath(from: Point, to: Point): Point[] | null {
    const goal = this.cell(to);
    if (goal < 0 || !this.open[goal]) return null;
    const near = this.nearest(from);
    const s = near ? this.cell(near) : -1;
    if (s < 0) return null;
    const n = this.cols * this.rows;
    const g = new Float32Array(n).fill(Infinity);
    const came = new Int32Array(n).fill(-1);
    const closed = new Uint8Array(n);
    const heap: [number, number][] = [];
    const push = (f: number, i: number) => {
      heap.push([f, i]);
      let k = heap.length - 1;
      while (k > 0) {
        const parent = (k - 1) >> 1;
        if (heap[parent][0] <= heap[k][0]) break;
        [heap[parent], heap[k]] = [heap[k], heap[parent]];
        k = parent;
      }
    };
    const pop = () => {
      const top = heap[0];
      const last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        let k = 0;
        for (;;) {
          const l = k * 2 + 1;
          const r = l + 1;
          let m = k;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === k) break;
          [heap[m], heap[k]] = [heap[k], heap[m]];
          k = m;
        }
      }
      return top;
    };
    const gc = goal % this.cols;
    const gr = Math.floor(goal / this.cols);
    const h = (i: number) => {
      const dx = Math.abs((i % this.cols) - gc);
      const dy = Math.abs(Math.floor(i / this.cols) - gr);
      return Math.max(dx, dy) + 0.414 * Math.min(dx, dy);
    };
    g[s] = 0;
    push(h(s), s);
    while (heap.length) {
      const [, i] = pop();
      if (closed[i]) continue;
      if (i === goal) break;
      closed[i] = 1;
      const c = i % this.cols;
      const r = Math.floor(i / this.cols);
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue;
          const nc = c + dc;
          const nr = r + dr;
          if (nc < 0 || nr < 0 || nc >= this.cols || nr >= this.rows) continue;
          const j = nr * this.cols + nc;
          if (!this.open[j] || closed[j]) continue;
          if (dr && dc && (!this.open[r * this.cols + nc] || !this.open[nr * this.cols + c])) continue;
          const cost = g[i] + (dr && dc ? 1.414 : 1);
          if (cost < g[j]) {
            g[j] = cost;
            came[j] = i;
            push(cost + h(j), j);
          }
        }
      }
    }
    if (g[goal] === Infinity) return null;
    const cells: Point[] = [];
    for (let i = goal; i !== -1 && i !== s; i = came[i]) cells.push(this.center(i));
    cells.reverse();
    if (!cells.length) return [to];
    cells[cells.length - 1] = to;

    const path: Point[] = [];
    let anchor = from;
    for (let i = 0; i < cells.length; i++) {
      const next = cells[i + 1];
      if (!next || !this.clear(anchor, next)) {
        path.push(cells[i]);
        anchor = cells[i];
      }
    }
    return path;
  }

  // One step of free (keyboard) movement that slides along edges instead of stopping dead.
  slide(from: Point, dx: number, dy: number): Point {
    const both = { x: from.x + dx, y: from.y + dy };
    if (this.walkable(both)) return both;
    const onlyX = { x: from.x + dx, y: from.y };
    if (dx && this.walkable(onlyX)) return onlyX;
    const onlyY = { x: from.x, y: from.y + dy };
    if (dy && this.walkable(onlyY)) return onlyY;
    return from;
  }
}
