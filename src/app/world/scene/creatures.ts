// Shapes the light form can take: little rigs of bones and filled shapes, sampled once into points, then posed every
// frame (wings beat, legs gallop, tails wag) and handed to the particle field as a live shape.
//
// Model space: world px, origin at the body's center, y up, facing right (+x).

type RGB = [number, number, number];
type Shape =
  | { ellipse: [cx: number, cy: number, rx: number, ry: number] }
  | { poly: [number, number][] }
  // A tapered limb from a to b with radii ra → rb.
  | { capsule: [ax: number, ay: number, bx: number, by: number, ra: number, rb: number] };

type Part = { bone: number; z: number; color: RGB; shape: Shape };
type Bone = { parent: number; pivot: [number, number] };
// Per bone: rotation (rad, around its pivot), optional scale and offset (in the parent's space).
export type BonePose = { a: number; sx: number; sy: number; dx: number; dy: number };
export type Motion = { t: number; speed: number; vx: number; vy: number; face: number };
// What a rig poses from: the motion plus `phase`, its gait cycle (radians), advanced at the rig's own cadence.
type PoseInput = Motion & { phase: number };

type Rig = {
  name: string;
  bones: Bone[];
  parts: Part[];
  // Side views mirror when flying left; front views only glance that way.
  mirror: boolean;
  // Gait cycles per second at a given speed (0..1): wing beats, strides, swings.
  cadence: (speed: number) => number;
  pose: (m: PoseInput, out: BonePose[]) => void;
};

const TAU = Math.PI * 2;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// ---------------------------------------------------------------------------------------------------------------
// Geometry

function inside(s: Shape, x: number, y: number) {
  if ('ellipse' in s) {
    const [cx, cy, rx, ry] = s.ellipse;
    return ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
  }
  if ('poly' in s) {
    const p = s.poly;
    let hit = false;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const [xi, yi] = p[i];
      const [xj, yj] = p[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  }
  const [ax, ay, bx, by, ra, rb] = s.capsule;
  const dx = bx - ax;
  const dy = by - ay;
  const t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return Math.hypot(x - (ax + dx * t), y - (ay + dy * t)) <= ra + (rb - ra) * t;
}

function bounds(s: Shape): [number, number, number, number] {
  if ('ellipse' in s) {
    const [cx, cy, rx, ry] = s.ellipse;
    return [cx - rx, cy - ry, cx + rx, cy + ry];
  }
  if ('poly' in s) {
    const xs = s.poly.map((p) => p[0]);
    const ys = s.poly.map((p) => p[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }
  const [ax, ay, bx, by, ra, rb] = s.capsule;
  const r = Math.max(ra, rb);
  return [Math.min(ax, bx) - r, Math.min(ay, by) - r, Math.max(ax, bx) + r, Math.max(ay, by) + r];
}

const ellipse = (cx: number, cy: number, rx: number, ry = rx): Shape => ({ ellipse: [cx, cy, rx, ry] });
const poly = (...pts: [number, number][]): Shape => ({ poly: pts });
const limb = (ax: number, ay: number, bx: number, by: number, ra: number, rb: number): Shape => ({ capsule: [ax, ay, bx, by, ra, rb] });
const mirrorX = (s: Shape): Shape => {
  if ('ellipse' in s) return { ellipse: [-s.ellipse[0], s.ellipse[1], s.ellipse[2], s.ellipse[3]] };
  if ('poly' in s) return { poly: s.poly.map(([x, y]) => [-x, y] as [number, number]) };
  const [ax, ay, bx, by, ra, rb] = s.capsule;
  return { capsule: [-ax, ay, -bx, by, ra, rb] };
};

const shade = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

// ---------------------------------------------------------------------------------------------------------------
// The rigs. Colors are light: warm whites and golds, each creature with its own accent.

const DARK: RGB = [0.16, 0.1, 0.28];

const BIRD: Rig = (() => {
  const body: RGB = [1, 0.93, 0.74];
  const wing: RGB = [1, 0.78, 0.36];
  const tip: RGB = [1, 0.55, 0.22];
  // Seen from the side, a wing beats toward and away from us: drawn here as its full planform pointing straight up
  // from the shoulder (the top of the stroke), it is squashed vertically by the sine of its elevation as it beats,
  // so it reads tall above the body, then edge-on, then below it. Arm and hand are separate so the hand can trail.
  const SHOULDER = 8;
  const WRIST = 32;
  const arm = poly([12, 6], [14, 20], [13, WRIST + 2], [-14, WRIST + 2], [-18, 30], [-15, 27], [-19, 23], [-14, 19], [-12, 14], [-6, 7]);
  const hand = poly(
    [13, WRIST], [10, 50], [2, 66], [-8, 76], [-14, 78], [-16, 72], [-12, 70], [-18, 64], [-13, 62], [-19, 56], [-14, 54],
    [-20, 47], [-15, 45], [-19, 38], [-14, WRIST],
  );
  const handTip = poly([2, 66], [-8, 76], [-14, 78], [-16, 72], [-12, 70], [-18, 64], [-13, 62], [-8, 60]);
  const shift = (sh: Shape, dx: number, dy: number): Shape =>
    'poly' in sh ? { poly: sh.poly.map(([x, y]) => [x + dx, y + dy] as [number, number]) } : sh;
  // The far wing sits a little behind and above, in shade.
  const FAR = { dx: -5, dy: 2 };

  // One beat, from wings up (1) to wings down (-1) and back: the downstroke is quicker than the recovery.
  const stroke = (p: number) => {
    const u = (((p / TAU) % 1) + 1) % 1;
    return u < 0.42 ? Math.cos((Math.PI * u) / 0.42) : -Math.cos((Math.PI * (u - 0.42)) / 0.58);
  };
  const recovering = (p: number) => (((p / TAU) % 1) + 1) % 1 >= 0.42;
  // Elevation of the wing above the horizon → how tall it looks from the side.
  const lift = (e: number) => Math.sin(((12 + 68 * e) * Math.PI) / 180);

  // Arm bone scaled around the shoulder; the hand bone is placed at wherever the arm put the wrist.
  const wingPose = (arm: BonePose, hand: BonePose, phase: number, amp: number) => {
    const e = stroke(phase) * amp;
    const tilt = 0.12 * e;
    const sy = lift(e);
    arm.a = tilt;
    arm.sy = sy;
    const reach = (WRIST - SHOULDER) * sy;
    hand.dx = -reach * Math.sin(tilt);
    hand.dy = reach * Math.cos(tilt) - (WRIST - SHOULDER);
    // The hand trails the arm and folds in on the way back up.
    const lag = phase - 0.6;
    hand.a = tilt + 0.1 * stroke(lag) * amp;
    hand.sy = lift(stroke(lag) * amp) * (recovering(lag) ? 0.62 : 1);
    return e;
  };

  return {
    name: 'bird',
    mirror: true,
    cadence: (speed) => 1.25 + speed * 0.9,
    bones: [
      { parent: -1, pivot: [0, 0] },
      { parent: 0, pivot: [2, SHOULDER] }, // 1 near arm
      { parent: 0, pivot: [2, WRIST] }, // 2 near hand
      { parent: 0, pivot: [2 + FAR.dx, SHOULDER + FAR.dy] }, // 3 far arm
      { parent: 0, pivot: [2 + FAR.dx, WRIST + FAR.dy] }, // 4 far hand
      { parent: 0, pivot: [-24, 2] }, // 5 tail
      { parent: 0, pivot: [22, 6] }, // 6 head
    ],
    parts: [
      { bone: 4, z: 0, color: shade(wing, 0.66), shape: shift(hand, FAR.dx, FAR.dy) },
      { bone: 3, z: 0, color: shade(wing, 0.7), shape: shift(arm, FAR.dx, FAR.dy) },
      { bone: 5, z: 1, color: wing, shape: poly([-22, 4], [-50, 16], [-60, 8], [-62, -2], [-56, -10], [-24, -4]) },
      { bone: 0, z: 2, color: body, shape: ellipse(0, 0, 30, 14) },
      { bone: 0, z: 2, color: [1, 0.98, 0.9], shape: ellipse(6, -5, 20, 7) },
      { bone: 6, z: 3, color: body, shape: ellipse(28, 9, 13, 12) },
      { bone: 6, z: 4, color: [1, 0.6, 0.24], shape: poly([38, 14], [55, 8], [39, 4]) },
      { bone: 6, z: 5, color: DARK, shape: ellipse(32, 12, 2.6) },
      { bone: 2, z: 6, color: wing, shape: hand },
      { bone: 2, z: 7, color: tip, shape: handTip },
      { bone: 1, z: 8, color: shade(wing, 1.06), shape: arm },
    ],
    pose: ({ phase, speed, vy }, out) => {
      const amp = 0.8 + speed * 0.2;
      const pitch = clamp(-vy * 0.0007, -0.45, 0.45);
      const e = wingPose(out[1], out[2], phase, amp);
      wingPose(out[3], out[4], phase - 0.12, amp * 0.94);
      // The downstroke lifts the body; the head holds steady against it; the tail trims.
      out[0].a = pitch;
      out[0].dy = -e * 2.6;
      out[5].a = e * 0.06 - pitch * 0.4;
      out[6].dy = e * 1.8;
      out[6].a = -pitch * 0.3;
    },
  };
})();

const DOG: Rig = (() => {
  const coat: RGB = [1, 0.78, 0.44];
  const light: RGB = [1, 0.94, 0.78];
  const ear: RGB = [0.92, 0.55, 0.28];
  const leg = (x: number, thigh: number): Shape => limb(x, -2, x + 2, -40, thigh, 4.5);
  const paw = (x: number): Shape => ellipse(x + 4, -42, 7, 4);
  return {
    name: 'dog',
    mirror: true,
    cadence: (speed) => 0.8 + speed * 1.3,
    bones: [
      { parent: -1, pivot: [0, 0] },
      { parent: 0, pivot: [30, 16] }, // head
      { parent: 0, pivot: [-36, 12] }, // tail
      { parent: 0, pivot: [24, -2] }, // front near
      { parent: 0, pivot: [18, -2] }, // front far
      { parent: 0, pivot: [-26, 0] }, // back near
      { parent: 0, pivot: [-32, 0] }, // back far
      { parent: 1, pivot: [36, 46] }, // ear
    ],
    parts: [
      { bone: 4, z: 0, color: shade(coat, 0.7), shape: leg(18, 6.5) },
      { bone: 4, z: 0, color: shade(coat, 0.7), shape: paw(18) },
      { bone: 6, z: 0, color: shade(coat, 0.7), shape: leg(-32, 9) },
      { bone: 6, z: 0, color: shade(coat, 0.7), shape: paw(-32) },
      { bone: 2, z: 1, color: coat, shape: limb(-36, 12, -50, 28, 5.5, 3.5) },
      { bone: 2, z: 1, color: light, shape: limb(-50, 28, -54, 40, 3.5, 2.2) },
      { bone: 0, z: 2, color: coat, shape: ellipse(-2, 6, 38, 17) },
      { bone: 0, z: 2, color: coat, shape: ellipse(22, 6, 16, 17) },
      { bone: 0, z: 3, color: light, shape: ellipse(26, 0, 10, 11) },
      { bone: 1, z: 4, color: coat, shape: limb(28, 14, 36, 32, 11, 10) },
      { bone: 1, z: 5, color: coat, shape: ellipse(40, 36, 15, 13) },
      { bone: 1, z: 6, color: light, shape: ellipse(54, 30, 11, 7.5) },
      { bone: 1, z: 7, color: DARK, shape: ellipse(64, 32, 3.4, 2.8) },
      { bone: 1, z: 7, color: DARK, shape: ellipse(45, 40, 2.4) },
      { bone: 7, z: 8, color: ear, shape: poly([31, 48], [41, 47], [39, 30], [34, 27], [30, 32]) },
      { bone: 3, z: 9, color: coat, shape: leg(24, 6.5) },
      { bone: 3, z: 9, color: light, shape: paw(24) },
      { bone: 5, z: 9, color: coat, shape: leg(-26, 9) },
      { bone: 5, z: 9, color: light, shape: paw(-26) },
    ],
    pose: ({ t, phase, speed }, out) => {
      const amp = 0.12 + speed * 0.62;
      out[0].dy = Math.abs(Math.sin(phase)) * 4 * speed + Math.sin(t * 2.2) * 1;
      out[0].a = Math.sin(phase) * 0.06 * speed;
      out[1].a = Math.sin(phase + 1.2) * 0.07 * speed + Math.sin(t * 1.3) * 0.04;
      out[2].a = Math.sin(t * TAU * 1.8) * (0.4 - speed * 0.2);
      out[3].a = Math.sin(phase) * amp;
      out[4].a = Math.sin(phase + 0.6) * amp;
      out[5].a = Math.sin(phase + Math.PI) * amp;
      out[6].a = Math.sin(phase + Math.PI + 0.6) * amp;
      out[7].a = Math.sin(phase + 2) * 0.3 * speed + Math.sin(t * 2.7) * 0.06;
    },
  };
})();

const HORSE: Rig = (() => {
  const coat: RGB = [1, 0.9, 0.66];
  const mane: RGB = [1, 0.58, 0.24];
  const flame: RGB = [1, 0.84, 0.42];
  const hoof: RGB = [0.82, 0.56, 0.3];
  // Each leg: upper bone at the shoulder/hip, lower bone at the knee/hock.
  const legParts = (upper: number, lower: number, x: number, thigh: number, z: number, k: number): Part[] => [
    { bone: upper, z, color: shade(coat, k), shape: limb(x, 0, x + 3, -34, thigh, 6) },
    { bone: lower, z, color: shade(coat, k), shape: limb(x + 3, -34, x + 2, -66, 5.5, 4.2) },
    { bone: lower, z, color: shade(hoof, k), shape: ellipse(x + 3, -68, 6, 3.8) },
  ];
  return {
    name: 'horse',
    mirror: true,
    cadence: (speed) => 0.7 + speed * 1.0,
    bones: [
      { parent: -1, pivot: [0, 0] },
      { parent: 0, pivot: [44, 24] }, // neck + head
      { parent: 0, pivot: [-56, 22] }, // tail
      { parent: 0, pivot: [40, 0] }, // 3 front near upper
      { parent: 3, pivot: [43, -34] }, // 4 front near lower
      { parent: 0, pivot: [34, 0] }, // 5 front far upper
      { parent: 5, pivot: [37, -34] }, // 6 front far lower
      { parent: 0, pivot: [-40, 2] }, // 7 back near upper
      { parent: 7, pivot: [-37, -34] }, // 8 back near lower
      { parent: 0, pivot: [-46, 2] }, // 9 back far upper
      { parent: 9, pivot: [-43, -34] }, // 10 back far lower
      { parent: 1, pivot: [50, 48] }, // 11 mane
    ],
    parts: [
      ...legParts(5, 6, 34, 10, 0, 0.7),
      ...legParts(9, 10, -46, 14, 0, 0.7),
      { bone: 2, z: 1, color: mane, shape: poly([-54, 28], [-70, 26], [-84, 12], [-90, -10], [-86, -30], [-80, -14], [-74, -22], [-72, -4], [-62, 8], [-54, 14]) },
      { bone: 2, z: 1, color: flame, shape: poly([-58, 24], [-72, 18], [-80, 2], [-78, -8], [-70, 4], [-60, 12]) },
      { bone: 0, z: 2, color: coat, shape: ellipse(0, 10, 56, 24) },
      { bone: 0, z: 2, color: coat, shape: ellipse(38, 8, 22, 22) },
      { bone: 0, z: 2, color: coat, shape: ellipse(-40, 12, 24, 24) },
      { bone: 1, z: 3, color: coat, shape: limb(44, 22, 64, 58, 17, 11) },
      { bone: 1, z: 4, color: coat, shape: limb(64, 60, 88, 42, 11, 7.5) },
      { bone: 1, z: 4, color: coat, shape: poly([58, 70], [62, 84], [68, 70]) },
      { bone: 1, z: 5, color: DARK, shape: ellipse(70, 58, 2.6) },
      { bone: 1, z: 5, color: DARK, shape: ellipse(90, 41, 1.9) },
      { bone: 11, z: 6, color: mane, shape: poly([42, 38], [36, 52], [46, 56], [42, 66], [52, 68], [50, 78], [60, 76], [62, 66], [56, 54], [52, 42]) },
      { bone: 11, z: 6, color: flame, shape: poly([44, 46], [46, 54], [50, 62], [54, 60], [52, 50]) },
      ...legParts(3, 4, 40, 10, 7, 1),
      ...legParts(7, 8, -40, 14, 7, 1),
    ],
    pose: ({ t, phase, speed, vy }, out) => {
      const amp = 0.08 + speed * 0.6;
      const lift = (p: number) => Math.max(0, Math.sin(p));
      out[0].a = Math.sin(phase) * 0.06 * speed + clamp(-vy * 0.0004, -0.25, 0.25);
      out[0].dy = Math.abs(Math.sin(phase)) * 5 * speed + Math.sin(t * 1.6) * 1.2;
      out[1].a = -Math.sin(phase + 0.4) * 0.1 * speed + Math.sin(t * 0.9) * 0.05;
      out[2].a = 0.3 * speed + Math.sin(t * 2.2) * 0.12;
      out[11].a = Math.sin(t * 4.5) * 0.05 + 0.08 * speed;
      // Front legs reach forward and fold their hooves back; hind legs push back and tuck forward.
      out[3].a = Math.sin(phase) * amp;
      out[4].a = -lift(phase + 0.9) * amp * 1.6;
      out[5].a = Math.sin(phase + 0.5) * amp;
      out[6].a = -lift(phase + 1.4) * amp * 1.6;
      out[7].a = Math.sin(phase + Math.PI) * amp;
      out[8].a = lift(phase + Math.PI + 0.9) * amp * 1.3;
      out[9].a = Math.sin(phase + Math.PI + 0.5) * amp;
      out[10].a = lift(phase + Math.PI + 1.4) * amp * 1.3;
    },
  };
})();

const ROBOT: Rig = (() => {
  const steel: RGB = [0.82, 0.92, 1];
  const trim: RGB = [0.5, 0.76, 1];
  const glow: RGB = [0.55, 1, 1];
  const fire: RGB = [1, 0.62, 0.22];
  const torso = poly([-20, 28], [20, 28], [26, 22], [26, -16], [18, -24], [-18, -24], [-26, -16], [-26, 22]);
  const head = poly([-20, 33], [20, 33], [25, 38], [25, 58], [19, 63], [-19, 63], [-25, 58], [-25, 38]);
  const arm = limb(26, 24, 34, -6, 6.5, 5);
  const hand = ellipse(35, -11, 7);
  const leg = limb(12, -22, 13, -50, 7.5, 6.5);
  const boot = poly([4, -50], [22, -50], [24, -61], [2, -61]);
  const jet = poly([6, -62], [20, -62], [16, -72], [13, -86], [10, -72]);
  return {
    name: 'robot',
    mirror: false,
    cadence: () => 0.9,
    bones: [
      { parent: -1, pivot: [0, 0] },
      { parent: 0, pivot: [0, 30] }, // head
      { parent: 0, pivot: [-26, 24] }, // left arm
      { parent: 0, pivot: [26, 24] }, // right arm
      { parent: 0, pivot: [-12, -22] }, // left leg
      { parent: 0, pivot: [12, -22] }, // right leg
      { parent: 1, pivot: [0, 63] }, // antenna
      { parent: 4, pivot: [-13, -62] }, // left jet
      { parent: 5, pivot: [13, -62] }, // right jet
    ],
    parts: [
      { bone: 7, z: 0, color: fire, shape: mirrorX(jet) },
      { bone: 8, z: 0, color: fire, shape: jet },
      { bone: 4, z: 1, color: shade(steel, 0.8), shape: mirrorX(leg) },
      { bone: 4, z: 1, color: trim, shape: mirrorX(boot) },
      { bone: 5, z: 1, color: shade(steel, 0.8), shape: leg },
      { bone: 5, z: 1, color: trim, shape: boot },
      { bone: 2, z: 2, color: shade(steel, 0.85), shape: mirrorX(arm) },
      { bone: 2, z: 2, color: trim, shape: mirrorX(hand) },
      { bone: 3, z: 2, color: shade(steel, 0.85), shape: arm },
      { bone: 3, z: 2, color: trim, shape: hand },
      { bone: 0, z: 3, color: steel, shape: torso },
      { bone: 0, z: 4, color: trim, shape: poly([-16, -10], [16, -10], [12, -18], [-12, -18]) },
      { bone: 0, z: 4, color: glow, shape: ellipse(0, 8, 8.5) },
      { bone: 6, z: 3, color: steel, shape: limb(0, 63, 0, 74, 2, 2) },
      { bone: 6, z: 4, color: [1, 0.45, 0.5], shape: ellipse(0, 78, 4.5) },
      { bone: 1, z: 5, color: steel, shape: head },
      { bone: 1, z: 6, color: [0.08, 0.14, 0.3], shape: poly([-18, 41], [18, 41], [18, 54], [-18, 54]) },
      { bone: 1, z: 7, color: glow, shape: ellipse(-8, 47.5, 3.6) },
      { bone: 1, z: 7, color: glow, shape: ellipse(8, 47.5, 3.6) },
    ],
    pose: ({ t, phase, speed, vx, face }, out) => {
      const swing = Math.sin(phase) * speed;
      out[0].dy = Math.sin(t * 2.2) * 3.5;
      out[0].a = clamp(-vx * 0.00022, -0.2, 0.2);
      // The head turns to look where it flies: the face slides that way inside the head.
      out[1].dx = face * 4;
      out[1].a = Math.sin(t * 1.1) * 0.04;
      out[2].a = -0.15 - swing * 0.6;
      out[3].a = 0.15 + swing * 0.6;
      out[4].a = swing * 0.25;
      out[5].a = -swing * 0.25;
      out[6].a = Math.sin(t * 3.4) * 0.18;
      const flicker = (k: number) => 0.75 + 0.25 * Math.sin(t * 23 + k) * Math.sin(t * 13 + k * 2) + speed * 0.6;
      out[7].sy = flicker(0);
      out[8].sy = flicker(1.7);
    },
  };
})();

// A wing seen from the side, drawn pointing straight up from its shoulder: squashed by the sine of its elevation as
// it beats (tall above the body, edge-on, then below it), as the bird's is.
const wingLift = (e: number) => Math.sin(((12 + 68 * e) * Math.PI) / 180);
// A dome (half an ellipse standing on y = base), as a polygon.
const dome = (rx: number, ry: number, base: number, n = 16): Shape =>
  poly(...Array.from({ length: n + 1 }, (_, i) => [Math.cos((Math.PI * i) / n) * rx, base + Math.sin((Math.PI * i) / n) * ry] as [number, number]));
// A four-legged walker's legs: near and far pairs, front and back (bones in that order from `first`).
const stride = (out: BonePose[], first: number, phase: number, amp: number, bound = false) => {
  const back = bound ? 0.25 : Math.PI;
  out[first].a = Math.sin(phase) * amp;
  out[first + 1].a = Math.sin(phase + 0.6) * amp;
  out[first + 2].a = Math.sin(phase + back) * amp;
  out[first + 3].a = Math.sin(phase + back + 0.6) * amp;
};

const CAT: Rig = (() => {
  const coat: RGB = [1, 0.8, 0.56];
  const light: RGB = [1, 0.95, 0.86];
  const stripe: RGB = [0.94, 0.58, 0.32];
  const leg = (x: number): Shape => limb(x, -2, x + 1, -34, 5.5, 3.4);
  const paw = (x: number): Shape => ellipse(x + 3, -36, 5.5, 3);
  return {
    name: 'cat',
    mirror: true,
    cadence: (speed) => 0.7 + speed * 1.2,
    bones: [
      { parent: -1, pivot: [0, 0] },
      { parent: 0, pivot: [26, 12] }, // 1 head
      { parent: 0, pivot: [-30, 8] }, // 2 tail
      { parent: 2, pivot: [-44, 32] }, // 3 tail tip
      { parent: 0, pivot: [20, -2] }, // 4 front near
      { parent: 0, pivot: [14, -2] }, // 5 front far
      { parent: 0, pivot: [-22, 0] }, // 6 back near
      { parent: 0, pivot: [-28, 0] }, // 7 back far
    ],
    parts: [
      { bone: 5, z: 0, color: shade(coat, 0.7), shape: leg(14) },
      { bone: 5, z: 0, color: shade(coat, 0.7), shape: paw(14) },
      { bone: 7, z: 0, color: shade(coat, 0.7), shape: leg(-28) },
      { bone: 7, z: 0, color: shade(coat, 0.7), shape: paw(-28) },
      { bone: 2, z: 1, color: coat, shape: limb(-30, 8, -44, 32, 4.2, 3.6) },
      { bone: 3, z: 1, color: coat, shape: limb(-44, 32, -40, 52, 3.6, 3) },
      { bone: 3, z: 1, color: stripe, shape: limb(-41, 46, -40, 53, 3.2, 3) },
      { bone: 0, z: 2, color: coat, shape: ellipse(0, 4, 32, 12) },
      { bone: 0, z: 2, color: coat, shape: ellipse(20, 4, 12, 13) },
      { bone: 0, z: 2, color: coat, shape: ellipse(-22, 5, 13, 13) },
      { bone: 0, z: 3, color: light, shape: ellipse(4, -4, 22, 5) },
      { bone: 0, z: 3, color: stripe, shape: poly([-6, 16], [-2, 16], [-6, 6], [-10, 8]) },
      { bone: 0, z: 3, color: stripe, shape: poly([-18, 16], [-14, 17], [-18, 7], [-22, 9]) },
      { bone: 1, z: 4, color: coat, shape: limb(24, 10, 30, 20, 9, 9) },
      { bone: 1, z: 5, color: coat, shape: ellipse(34, 24, 13, 11) },
      { bone: 1, z: 5, color: coat, shape: poly([25, 30], [27, 45], [34, 33]) },
      { bone: 1, z: 5, color: coat, shape: poly([35, 34], [41, 46], [44, 30]) },
      { bone: 1, z: 6, color: [1, 0.7, 0.68], shape: poly([28, 32], [29, 40], [32, 33]) },
      { bone: 1, z: 6, color: light, shape: ellipse(43, 19, 7, 5) },
      { bone: 1, z: 7, color: [0.5, 0.9, 0.5], shape: ellipse(40, 26, 2.6, 2.2) },
      { bone: 1, z: 8, color: DARK, shape: ellipse(40.5, 26, 1, 2) },
      { bone: 1, z: 8, color: [1, 0.55, 0.6], shape: ellipse(48, 21, 2, 1.6) },
      { bone: 4, z: 9, color: coat, shape: leg(20) },
      { bone: 4, z: 9, color: light, shape: paw(20) },
      { bone: 6, z: 9, color: coat, shape: leg(-22) },
      { bone: 6, z: 9, color: light, shape: paw(-22) },
    ],
    pose: ({ t, phase, speed }, out) => {
      // A low, smooth prowl; the tail held up in a question mark, swaying.
      out[0].dy = Math.abs(Math.sin(phase)) * 2 * speed + Math.sin(t * 1.8) * 0.6;
      out[1].a = Math.sin(phase + 1) * 0.04 * speed + Math.sin(t * 0.8) * 0.05;
      out[2].a = 0.25 - speed * 0.5 + Math.sin(t * 1.7) * 0.2;
      out[3].a = Math.sin(t * 2.3 + 1) * 0.45;
      stride(out, 4, phase, 0.1 + speed * 0.55);
    },
  };
})();

const FOX: Rig = (() => {
  const coat: RGB = [1, 0.58, 0.24];
  const cream: RGB = [1, 0.94, 0.82];
  const sock: RGB = [0.42, 0.2, 0.24];
  const leg = (x: number): Shape => limb(x, -2, x + 1, -36, 5.5, 3.2);
  const lower = (x: number): Shape => limb(x + 1, -24, x + 1, -37, 3.6, 3.2);
  return {
    name: 'fox',
    mirror: true,
    cadence: (speed) => 0.75 + speed * 1.25,
    bones: [
      { parent: -1, pivot: [0, 0] },
      { parent: 0, pivot: [26, 14] }, // 1 head
      { parent: 0, pivot: [-32, 10] }, // 2 tail
      { parent: 0, pivot: [22, -2] }, // 3 front near
      { parent: 0, pivot: [16, -2] }, // 4 front far
      { parent: 0, pivot: [-24, 0] }, // 5 back near
      { parent: 0, pivot: [-30, 0] }, // 6 back far
      { parent: 1, pivot: [36, 38] }, // 7 ears
    ],
    parts: [
      { bone: 4, z: 0, color: shade(coat, 0.68), shape: leg(16) },
      { bone: 4, z: 0, color: shade(sock, 0.8), shape: lower(16) },
      { bone: 6, z: 0, color: shade(coat, 0.68), shape: leg(-30) },
      { bone: 6, z: 0, color: shade(sock, 0.8), shape: lower(-30) },
      { bone: 2, z: 1, color: coat, shape: poly([-32, 14], [-50, 24], [-70, 26], [-86, 18], [-90, 8], [-78, 0], [-54, 0], [-34, 4]) },
      { bone: 2, z: 2, color: cream, shape: poly([-80, 22], [-86, 18], [-92, 8], [-88, 2], [-80, 4], [-76, 12]) },
      { bone: 0, z: 3, color: coat, shape: ellipse(0, 6, 34, 13) },
      { bone: 0, z: 3, color: coat, shape: ellipse(-24, 7, 13, 13) },
      { bone: 0, z: 4, color: cream, shape: ellipse(20, 2, 13, 12) },
      { bone: 0, z: 4, color: cream, shape: ellipse(2, -3, 22, 4.5) },
      { bone: 1, z: 5, color: coat, shape: limb(24, 12, 34, 26, 10, 9) },
      { bone: 1, z: 6, color: coat, shape: ellipse(38, 30, 12, 10) },
      { bone: 1, z: 6, color: cream, shape: poly([42, 31], [62, 25], [60, 21], [44, 21], [38, 24]) },
      { bone: 1, z: 7, color: DARK, shape: ellipse(61, 24, 2.4, 2) },
      { bone: 1, z: 7, color: DARK, shape: ellipse(43, 33, 2.2, 1.8) },
      { bone: 7, z: 8, color: coat, shape: poly([30, 36], [32, 54], [40, 39]) },
      { bone: 7, z: 8, color: coat, shape: poly([38, 38], [44, 55], [47, 35]) },
      { bone: 7, z: 9, color: sock, shape: poly([42, 49], [44, 55], [46, 49]) },
      { bone: 3, z: 10, color: coat, shape: leg(22) },
      { bone: 3, z: 10, color: sock, shape: lower(22) },
      { bone: 5, z: 10, color: coat, shape: leg(-24) },
      { bone: 5, z: 10, color: sock, shape: lower(-24) },
    ],
    pose: ({ t, phase, speed }, out) => {
      // It bounds: front paws together, then the hind ones, the body rocking with it and the brush streaming behind.
      out[0].a = Math.sin(phase) * 0.12 * speed;
      out[0].dy = Math.max(0, Math.sin(phase)) * 6 * speed + Math.sin(t * 2) * 0.8;
      out[1].a = -Math.sin(phase) * 0.08 * speed + Math.sin(t * 1.1) * 0.04;
      out[2].a = -0.18 * speed + Math.sin(t * 1.5) * 0.14 + Math.sin(phase) * 0.08 * speed;
      out[7].a = Math.sin(t * 3.1) * 0.04 - speed * 0.12;
      stride(out, 3, phase, 0.1 + speed * 0.7, true);
    },
  };
})();

const RABBIT: Rig = (() => {
  const fur: RGB = [1, 0.95, 0.9];
  const inner: RGB = [1, 0.7, 0.74];
  const shadeFur = shade(fur, 0.78);
  return {
    name: 'rabbit',
    mirror: true,
    cadence: (speed) => 1.2 + speed * 1.2,
    bones: [
      { parent: -1, pivot: [0, 0] },
      { parent: 0, pivot: [16, 12] }, // 1 head
      { parent: 1, pivot: [24, 28] }, // 2 near ear
      { parent: 1, pivot: [18, 28] }, // 3 far ear
      { parent: 0, pivot: [-8, -8] }, // 4 hind leg
      { parent: 0, pivot: [16, -8] }, // 5 forepaw
    ],
    parts: [
      { bone: 3, z: 0, color: shadeFur, shape: limb(18, 28, 12, 60, 4.5, 4) },
      { bone: 5, z: 1, color: shadeFur, shape: limb(13, -8, 14, -22, 3.6, 3.2) },
      { bone: 0, z: 2, color: fur, shape: ellipse(-26, 6, 7) },
      { bone: 0, z: 3, color: fur, shape: ellipse(-2, 0, 26, 19) },
      { bone: 0, z: 4, color: [1, 1, 0.98], shape: ellipse(6, -8, 14, 8) },
      { bone: 4, z: 5, color: fur, shape: ellipse(-10, -4, 13, 14) },
      { bone: 4, z: 5, color: fur, shape: ellipse(-6, -20, 16, 5) },
      { bone: 5, z: 6, color: fur, shape: limb(18, -8, 19, -22, 3.8, 3.4) },
      { bone: 1, z: 7, color: fur, shape: ellipse(24, 18, 13, 12) },
      { bone: 1, z: 8, color: DARK, shape: ellipse(29, 21, 2.4, 2.6) },
      { bone: 1, z: 8, color: inner, shape: ellipse(36, 15, 2.2, 1.8) },
      { bone: 2, z: 9, color: fur, shape: limb(24, 28, 26, 62, 4.8, 4.2) },
      { bone: 2, z: 10, color: inner, shape: limb(24.8, 32, 26, 58, 2.2, 2) },
    ],
    pose: ({ t, phase, speed }, out) => {
      // It hops: a crouch, a spring (hind legs out, nose up), and a landing on its forepaws; at rest, a twitching nose.
      const go = Math.min(1, speed * 2.5);
      const up = Math.max(0, Math.sin(phase));
      out[0].dy = up * 16 * go;
      out[0].a = Math.cos(phase) * 0.18 * go;
      out[4].a = -up * 0.7 * go;
      out[4].dx = -up * 4 * go;
      out[5].a = up * 0.6 * go;
      out[1].dy = Math.sin(t * 9) * 0.5 * (1 - go);
      out[1].a = -Math.cos(phase) * 0.08 * go;
      out[2].a = -0.2 * go - up * 0.25 * go + Math.sin(t * 2.6) * 0.06;
      out[3].a = -0.25 * go - up * 0.3 * go + Math.sin(t * 2.2 + 1) * 0.08;
    },
  };
})();

const DRAGON: Rig = (() => {
  const scale_: RGB = [1, 0.66, 0.34];
  const belly: RGB = [1, 0.9, 0.62];
  const membrane: RGB = [1, 0.46, 0.3];
  const fire: RGB = [1, 0.86, 0.4];
  const wing = poly([10, 8], [16, 30], [10, 58], [-2, 72], [-8, 58], [-20, 62], [-24, 46], [-38, 48], [-32, 30], [-14, 10]);
  const spar = limb(10, 8, 4, 64, 2.4, 1.4);
  const FAR = { dx: -6, dy: 3 };
  const shift = (sh: Shape, dx: number, dy: number): Shape =>
    'poly' in sh
      ? { poly: sh.poly.map(([x, y]) => [x + dx, y + dy] as [number, number]) }
      : 'capsule' in sh
        ? { capsule: [sh.capsule[0] + dx, sh.capsule[1] + dy, sh.capsule[2] + dx, sh.capsule[3] + dy, sh.capsule[4], sh.capsule[5]] }
        : sh;
  return {
    name: 'dragon',
    mirror: true,
    cadence: (speed) => 0.85 + speed * 0.7,
    bones: [
      { parent: -1, pivot: [0, 0] },
      { parent: 0, pivot: [10, 8] }, // 1 near wing
      { parent: 0, pivot: [10 + FAR.dx, 8 + FAR.dy] }, // 2 far wing
      { parent: 0, pivot: [22, 6] }, // 3 neck and head
      { parent: 0, pivot: [-28, 0] }, // 4 tail
      { parent: 4, pivot: [-60, -6] }, // 5 tail tip
      { parent: 3, pivot: [66, 24] }, // 6 breath
    ],
    parts: [
      { bone: 2, z: 0, color: shade(membrane, 0.66), shape: shift(wing, FAR.dx, FAR.dy) },
      { bone: 2, z: 0, color: shade(scale_, 0.6), shape: shift(spar, FAR.dx, FAR.dy) },
      { bone: 4, z: 1, color: scale_, shape: limb(-28, 0, -60, -6, 8, 4) },
      { bone: 5, z: 1, color: scale_, shape: limb(-60, -6, -84, 4, 4, 1.6) },
      { bone: 5, z: 1, color: membrane, shape: poly([-82, 4], [-94, 16], [-98, 2], [-90, -6]) },
      { bone: 0, z: 2, color: scale_, shape: ellipse(0, 0, 30, 14) },
      { bone: 0, z: 3, color: belly, shape: ellipse(4, -7, 22, 6) },
      { bone: 0, z: 3, color: membrane, shape: poly([-18, 12], [-14, 20], [-10, 13]) },
      { bone: 0, z: 3, color: membrane, shape: poly([-6, 13], [-2, 21], [2, 13]) },
      { bone: 0, z: 3, color: shade(scale_, 0.8), shape: ellipse(14, -14, 6, 4) },
      { bone: 0, z: 3, color: shade(scale_, 0.8), shape: ellipse(-14, -14, 7, 5) },
      { bone: 6, z: 4, color: fire, shape: poly([66, 24], [88, 30], [110, 22], [92, 19], [106, 10], [86, 15]) },
      { bone: 6, z: 5, color: [1, 1, 0.85], shape: poly([66, 24], [84, 26], [92, 21], [82, 19]) },
      { bone: 3, z: 6, color: scale_, shape: limb(22, 6, 44, 24, 9, 6) },
      { bone: 3, z: 7, color: scale_, shape: poly([40, 30], [56, 31], [68, 25], [66, 19], [44, 17]) },
      { bone: 3, z: 8, color: belly, shape: poly([44, 30], [40, 44], [49, 32]) },
      { bone: 3, z: 8, color: DARK, shape: ellipse(53, 26, 2.2, 2) },
      { bone: 3, z: 8, color: DARK, shape: ellipse(66, 22, 1.2) },
      { bone: 1, z: 9, color: membrane, shape: wing },
      { bone: 1, z: 10, color: shade(scale_, 1.05), shape: spar },
    ],
    pose: ({ t, phase, speed, vy }, out) => {
      // Slow, heavy beats; the long tail sways like a rudder, and now and then a breath of fire.
      const e = Math.sin(phase) * (0.8 + speed * 0.2);
      const pitch = clamp(-vy * 0.0006, -0.4, 0.4);
      out[0].a = pitch;
      out[0].dy = -e * 3;
      out[1].sy = wingLift(e);
      out[1].a = 0.1 * e;
      out[2].sy = wingLift(Math.sin(phase - 0.15) * (0.8 + speed * 0.2));
      out[3].a = -pitch * 0.4 + e * 0.04;
      out[4].a = Math.sin(t * 2) * 0.12 - pitch * 0.3;
      out[5].a = Math.sin(t * 2 + 1) * 0.28;
      const breath = Math.pow(Math.max(0, Math.sin(t * 0.9)), 8);
      out[6].sx = out[6].sy = 0.02 + breath * (0.9 + Math.sin(t * 31) * 0.1);
    },
  };
})();

const WHALE: Rig = (() => {
  const skin: RGB = [0.7, 0.84, 1];
  const belly: RGB = [0.95, 0.98, 1];
  const deep: RGB = [0.5, 0.66, 1];
  return {
    name: 'whale',
    mirror: true,
    cadence: (speed) => 0.32 + speed * 0.45,
    bones: [
      { parent: -1, pivot: [0, 0] },
      { parent: 0, pivot: [-48, 4] }, // 1 tail stock
      { parent: 1, pivot: [-92, 8] }, // 2 flukes
      { parent: 0, pivot: [14, -12] }, // 3 near flipper
      { parent: 0, pivot: [8, -10] }, // 4 far flipper
    ],
    parts: [
      { bone: 4, z: 0, color: shade(deep, 0.75), shape: poly([8, -10], [-6, -32], [-12, -28], [-2, -10]) },
      { bone: 2, z: 1, color: deep, shape: poly([-92, 8], [-108, 30], [-118, 28], [-104, 8], [-118, -12], [-108, -14]) },
      { bone: 1, z: 2, color: skin, shape: limb(-48, 4, -92, 8, 17, 6) },
      { bone: 0, z: 3, color: skin, shape: ellipse(-4, 3, 64, 26) },
      { bone: 0, z: 3, color: skin, shape: ellipse(38, 4, 34, 24) },
      { bone: 0, z: 4, color: belly, shape: poly([66, -6], [44, -18], [0, -22], [-40, -14], [-54, -4], [-20, -10], [30, -10], [60, -2]) },
      { bone: 0, z: 5, color: shade(belly, 0.82), shape: limb(52, -10, -16, -16, 1, 1) },
      { bone: 0, z: 5, color: shade(belly, 0.82), shape: limb(46, -15, -8, -20, 1, 1) },
      { bone: 0, z: 5, color: deep, shape: poly([-30, 26], [-22, 36], [-14, 27]) },
      { bone: 0, z: 6, color: DARK, shape: ellipse(52, 2, 2.8, 2.4) },
      { bone: 0, z: 6, color: [1, 1, 1], shape: ellipse(46, 14, 2, 1.6) },
      { bone: 0, z: 6, color: [1, 1, 1], shape: ellipse(20, 20, 1.6, 1.4) },
      { bone: 3, z: 7, color: deep, shape: poly([14, -12], [0, -36], [-6, -32], [4, -12]) },
    ],
    pose: ({ t, phase, speed, vy }, out) => {
      // Swimming through the sky: a slow wave down the body to the flukes, the flippers rowing gently.
      const k = 0.45 + speed * 0.6;
      out[0].a = clamp(-vy * 0.0003, -0.2, 0.2) + Math.sin(phase + Math.PI) * 0.03 * k;
      out[0].dy = Math.sin(t * 0.9) * 3;
      out[1].a = Math.sin(phase) * 0.12 * k;
      out[2].a = Math.sin(phase - 0.9) * 0.32 * k;
      out[3].a = Math.sin(phase + 0.5) * 0.25;
      out[4].a = Math.sin(phase + 0.8) * 0.2;
    },
  };
})();

const BUTTERFLY: Rig = (() => {
  const upper: RGB = [1, 0.62, 0.3];
  const lower: RGB = [1, 0.46, 0.5];
  const spot: RGB = [1, 0.96, 0.72];
  const body: RGB = [0.42, 0.3, 0.55];
  const upperWing = poly([2, 4], [16, 30], [36, 40], [50, 30], [46, 12], [20, 0]);
  const lowerWing = poly([2, -2], [20, -4], [32, -14], [28, -32], [14, -30], [4, -12]);
  return {
    name: 'butterfly',
    mirror: false,
    cadence: (speed) => 3.2 + speed * 2,
    bones: [
      { parent: -1, pivot: [0, 0] },
      { parent: 0, pivot: [-2, 4] }, // 1 left upper wing
      { parent: 0, pivot: [2, 4] }, // 2 right upper wing
      { parent: 0, pivot: [-2, -2] }, // 3 left lower wing
      { parent: 0, pivot: [2, -2] }, // 4 right lower wing
      { parent: 0, pivot: [0, 24] }, // 5 antennae
    ],
    parts: [
      { bone: 3, z: 0, color: lower, shape: mirrorX(lowerWing) },
      { bone: 4, z: 0, color: lower, shape: lowerWing },
      { bone: 3, z: 1, color: spot, shape: ellipse(-20, -20, 4) },
      { bone: 4, z: 1, color: spot, shape: ellipse(20, -20, 4) },
      { bone: 1, z: 2, color: upper, shape: mirrorX(upperWing) },
      { bone: 2, z: 2, color: upper, shape: upperWing },
      { bone: 1, z: 3, color: spot, shape: ellipse(-36, 28, 5) },
      { bone: 2, z: 3, color: spot, shape: ellipse(36, 28, 5) },
      { bone: 1, z: 3, color: shade(upper, 0.7), shape: limb(-2, 4, -44, 30, 1.2, 1) },
      { bone: 2, z: 3, color: shade(upper, 0.7), shape: limb(2, 4, 44, 30, 1.2, 1) },
      { bone: 0, z: 4, color: body, shape: limb(0, 18, 0, -24, 4, 2.4) },
      { bone: 0, z: 4, color: body, shape: ellipse(0, 22, 4.5) },
      { bone: 5, z: 5, color: body, shape: limb(0, 24, -9, 42, 1, 1) },
      { bone: 5, z: 5, color: body, shape: limb(0, 24, 9, 42, 1, 1) },
      { bone: 5, z: 6, color: spot, shape: ellipse(-9, 43, 2.2) },
      { bone: 5, z: 6, color: spot, shape: ellipse(9, 43, 2.2) },
    ],
    pose: ({ t, phase, speed, vx }, out) => {
      // Seen from the front: the wings fold toward us and open again, so they narrow and widen; it bobs with each beat.
      const open = 0.5 + 0.5 * Math.cos(phase);
      const w = 0.18 + 0.82 * open;
      out[1].sx = out[2].sx = w;
      out[3].sx = out[4].sx = 0.25 + 0.75 * (0.5 + 0.5 * Math.cos(phase - 0.3));
      out[0].dy = Math.sin(phase) * 4 + Math.sin(t * 1.3) * 3;
      out[0].a = clamp(-vx * 0.0003, -0.3, 0.3) + Math.sin(t * 1.7) * 0.12 * (1 - speed);
      out[5].a = Math.sin(t * 4) * 0.06;
    },
  };
})();

const DEER: Rig = (() => {
  const coat: RGB = [1, 0.74, 0.5];
  const light: RGB = [1, 0.93, 0.82];
  const antler: RGB = [1, 0.95, 0.8];
  const hoof: RGB = [0.5, 0.32, 0.32];
  const legParts = (upper: number, lower: number, x: number, thigh: number, z: number, k: number): Part[] => [
    { bone: upper, z, color: shade(coat, k), shape: limb(x, 0, x + 2, -30, thigh, 4.2) },
    { bone: lower, z, color: shade(coat, k), shape: limb(x + 2, -30, x + 1, -60, 3.6, 2.8) },
    { bone: lower, z, color: shade(hoof, k), shape: ellipse(x + 2, -61, 3.8, 2.6) },
  ];
  return {
    name: 'deer',
    mirror: true,
    cadence: (speed) => 0.75 + speed * 1.05,
    bones: [
      { parent: -1, pivot: [0, 0] },
      { parent: 0, pivot: [34, 18] }, // 1 neck and head
      { parent: 0, pivot: [-44, 18] }, // 2 tail
      { parent: 0, pivot: [32, 0] }, // 3 front near upper
      { parent: 3, pivot: [34, -30] }, // 4 front near lower
      { parent: 0, pivot: [26, 0] }, // 5 front far upper
      { parent: 5, pivot: [28, -30] }, // 6 front far lower
      { parent: 0, pivot: [-32, 2] }, // 7 back near upper
      { parent: 7, pivot: [-30, -30] }, // 8 back near lower
      { parent: 0, pivot: [-38, 2] }, // 9 back far upper
      { parent: 9, pivot: [-36, -30] }, // 10 back far lower
      { parent: 1, pivot: [54, 64] }, // 11 ear
    ],
    parts: [
      ...legParts(5, 6, 26, 8, 0, 0.7),
      ...legParts(9, 10, -38, 11, 0, 0.7),
      { bone: 2, z: 1, color: light, shape: poly([-44, 22], [-54, 26], [-52, 14]) },
      { bone: 0, z: 2, color: coat, shape: ellipse(0, 10, 44, 18) },
      { bone: 0, z: 2, color: coat, shape: ellipse(30, 8, 16, 18) },
      { bone: 0, z: 2, color: coat, shape: ellipse(-32, 12, 18, 18) },
      { bone: 0, z: 3, color: light, shape: ellipse(4, -2, 30, 6) },
      ...[-20, -8, 4, 16, -14, 10].map((x, i) => ({ bone: 0, z: 3, color: light, shape: ellipse(x, i < 4 ? 22 : 16, 2.4) })),
      { bone: 1, z: 4, color: coat, shape: limb(34, 18, 50, 52, 10, 7) },
      { bone: 1, z: 5, color: coat, shape: ellipse(54, 58, 11, 9) },
      { bone: 1, z: 5, color: coat, shape: limb(56, 56, 72, 50, 7, 4.5) },
      { bone: 1, z: 6, color: DARK, shape: ellipse(73, 51, 2.2, 2) },
      { bone: 1, z: 6, color: DARK, shape: ellipse(58, 60, 2.2, 2) },
      { bone: 1, z: 6, color: antler, shape: limb(50, 64, 42, 88, 2.4, 1.6) },
      { bone: 1, z: 6, color: antler, shape: limb(45, 78, 34, 88, 1.8, 1.2) },
      { bone: 1, z: 6, color: antler, shape: limb(42, 88, 50, 102, 1.6, 1.1) },
      { bone: 1, z: 6, color: antler, shape: limb(56, 64, 62, 90, 2.4, 1.6) },
      { bone: 1, z: 6, color: antler, shape: limb(60, 80, 70, 90, 1.8, 1.2) },
      { bone: 1, z: 6, color: antler, shape: limb(62, 90, 58, 104, 1.6, 1.1) },
      { bone: 11, z: 7, color: coat, shape: poly([50, 64], [38, 70], [48, 60]) },
      ...legParts(3, 4, 32, 8, 8, 1),
      ...legParts(7, 8, -32, 11, 8, 1),
    ],
    pose: ({ t, phase, speed, vy }, out) => {
      // Light, high steps; the head held proud, the white tail flicking.
      const amp = 0.08 + speed * 0.55;
      const lift = (p: number) => Math.max(0, Math.sin(p));
      out[0].a = Math.sin(phase) * 0.05 * speed + clamp(-vy * 0.0004, -0.25, 0.25);
      out[0].dy = Math.abs(Math.sin(phase)) * 5 * speed + Math.sin(t * 1.5) * 1;
      out[1].a = -Math.sin(phase + 0.4) * 0.08 * speed + Math.sin(t * 0.7) * 0.05;
      out[2].a = Math.max(0, Math.sin(t * 3.2)) * 0.5;
      out[11].a = Math.sin(t * 2.4) * 0.12;
      out[3].a = Math.sin(phase) * amp;
      out[4].a = -lift(phase + 0.9) * amp * 1.8;
      out[5].a = Math.sin(phase + 0.5) * amp;
      out[6].a = -lift(phase + 1.4) * amp * 1.8;
      out[7].a = Math.sin(phase + Math.PI) * amp;
      out[8].a = lift(phase + Math.PI + 0.9) * amp * 1.4;
      out[9].a = Math.sin(phase + Math.PI + 0.5) * amp;
      out[10].a = lift(phase + Math.PI + 1.4) * amp * 1.4;
    },
  };
})();

const TURTLE: Rig = (() => {
  const shell: RGB = [0.56, 0.86, 0.56];
  const plate: RGB = [0.78, 0.96, 0.62];
  const rim: RGB = [0.95, 0.82, 0.5];
  const skin: RGB = [0.86, 0.95, 0.7];
  const leg = (x: number): Shape => limb(x, -6, x + 3, -20, 5.5, 5);
  return {
    name: 'turtle',
    mirror: true,
    cadence: (speed) => 0.45 + speed * 0.8,
    bones: [
      { parent: -1, pivot: [0, 0] },
      { parent: 0, pivot: [28, -2] }, // 1 head
      { parent: 0, pivot: [22, -6] }, // 2 front near
      { parent: 0, pivot: [16, -6] }, // 3 front far
      { parent: 0, pivot: [-20, -6] }, // 4 back near
      { parent: 0, pivot: [-26, -6] }, // 5 back far
      { parent: 0, pivot: [-34, -4] }, // 6 tail
    ],
    parts: [
      { bone: 3, z: 0, color: shade(skin, 0.7), shape: leg(16) },
      { bone: 5, z: 0, color: shade(skin, 0.7), shape: leg(-26) },
      { bone: 6, z: 0, color: skin, shape: poly([-34, -2], [-46, -6], [-34, -8]) },
      { bone: 1, z: 1, color: skin, shape: limb(26, -2, 44, 2, 7, 7) },
      { bone: 1, z: 1, color: skin, shape: ellipse(48, 4, 9, 7.5) },
      { bone: 1, z: 2, color: DARK, shape: ellipse(51, 7, 2, 2.2) },
      { bone: 1, z: 2, color: shade(skin, 0.8), shape: limb(50, 0, 56, 1, 1, 1) },
      { bone: 0, z: 3, color: shell, shape: dome(38, 30, -6) },
      { bone: 0, z: 4, color: plate, shape: ellipse(0, 12, 9, 7) },
      { bone: 0, z: 4, color: plate, shape: ellipse(-18, 8, 7, 6) },
      { bone: 0, z: 4, color: plate, shape: ellipse(18, 8, 7, 6) },
      { bone: 0, z: 4, color: plate, shape: ellipse(-8, 0, 6, 4) },
      { bone: 0, z: 4, color: plate, shape: ellipse(9, 0, 6, 4) },
      { bone: 0, z: 5, color: rim, shape: limb(-38, -6, 38, -6, 3.2, 3.2) },
      { bone: 2, z: 6, color: skin, shape: leg(22) },
      { bone: 4, z: 6, color: skin, shape: leg(-20) },
    ],
    pose: ({ t, phase, speed }, out) => {
      // Slow paddling steps, the shell rocking; left alone, now and then it pulls its head into its shell.
      const amp = 0.12 + speed * 0.4;
      out[0].a = Math.sin(phase) * 0.03;
      out[0].dy = Math.abs(Math.sin(phase)) * 1.5 * speed + Math.sin(t * 1.2) * 0.8;
      stride(out, 2, phase, amp);
      out[6].a = Math.sin(t * 2) * 0.15;
      const shy = (1 - Math.min(1, speed * 5)) * Math.pow(Math.max(0, Math.sin(t * 0.55)), 4);
      out[1].dx = -16 * shy;
      out[1].a = Math.sin(t * 1.3) * 0.06 * (1 - shy);
    },
  };
})();

const JELLYFISH: Rig = (() => {
  const bell: RGB = [0.86, 0.62, 1];
  const glow: RGB = [1, 0.86, 1];
  const frill: RGB = [1, 0.7, 0.94];
  const strand: RGB = [0.94, 0.72, 1];
  const roots = [-22, -11, 0, 11, 22];
  return {
    name: 'jellyfish',
    mirror: false,
    cadence: (speed) => 0.6 + speed * 0.8,
    bones: [
      { parent: -1, pivot: [0, 0] },
      ...roots.map((x) => ({ parent: 0, pivot: [x, -8] as [number, number] })), // 1–5 strands
      ...roots.map((x, i) => ({ parent: i + 1, pivot: [x, -36] as [number, number] })), // 6–10 their ends
    ],
    parts: [
      ...roots.map((x, i) => ({ bone: i + 1, z: 0, color: i === 2 ? frill : strand, shape: limb(x, -8, x, -36, i === 2 ? 4 : 2.4, i === 2 ? 3.5 : 2) })),
      ...roots.map((x, i) => ({ bone: i + 6, z: 0, color: i === 2 ? frill : strand, shape: limb(x, -36, x, -66, i === 2 ? 3.5 : 2, 1) })),
      { bone: 0, z: 1, color: bell, shape: dome(36, 32, -8) },
      { bone: 0, z: 2, color: glow, shape: ellipse(0, 6, 22, 14) },
      { bone: 0, z: 3, color: [1, 1, 1], shape: ellipse(-10, 14, 4, 3) },
      { bone: 0, z: 3, color: frill, shape: ellipse(8, 4, 5, 3.5) },
      { bone: 0, z: 3, color: frill, shape: ellipse(-6, 0, 4, 3) },
      { bone: 0, z: 4, color: frill, shape: limb(-34, -8, 34, -8, 3, 3) },
    ],
    pose: ({ t, phase, speed, vx }, out) => {
      // It swims by pulses: the bell squeezes and springs it up, the strands trailing and waving behind.
      const p = Math.sin(phase);
      out[0].sx = 1 + p * 0.09;
      out[0].sy = 1 - p * 0.11;
      out[0].dy = Math.sin(phase - 1) * 6;
      out[0].a = clamp(-vx * 0.0003, -0.3, 0.3);
      for (let i = 0; i < 5; i++) {
        out[i + 1].a = Math.sin(t * 2 + i * 0.9) * 0.18 + p * (i - 2) * 0.06;
        out[i + 6].a = Math.sin(t * 2 + i * 0.9 - 1) * 0.35;
      }
    },
  };
})();

const CRANE: Rig = (() => {
  const paper: RGB = [1, 0.98, 0.94];
  const fold: RGB = [0.86, 0.84, 0.86];
  const red: RGB = [1, 0.46, 0.42];
  return {
    name: 'crane',
    mirror: true,
    cadence: (speed) => 0.95 + speed * 0.8,
    bones: [
      { parent: -1, pivot: [0, 0] },
      { parent: 0, pivot: [0, 6] }, // 1 near wing
      { parent: 0, pivot: [-4, 8] }, // 2 far wing
      { parent: 0, pivot: [14, 4] }, // 3 neck
      { parent: 0, pivot: [-14, 4] }, // 4 tail
    ],
    parts: [
      { bone: 2, z: 0, color: shade(fold, 0.8), shape: poly([-18, 8], [14, 10], [-30, 70]) },
      { bone: 4, z: 1, color: fold, shape: poly([-12, 4], [-18, 8], [-50, 36], [-47, 38]) },
      { bone: 3, z: 1, color: paper, shape: poly([12, 4], [19, 7], [46, 40], [43, 42]) },
      { bone: 3, z: 2, color: red, shape: poly([43, 40], [47, 45], [58, 36], [46, 39]) },
      { bone: 0, z: 3, color: paper, shape: poly([-22, 4], [0, -12], [22, 4], [0, 12]) },
      { bone: 0, z: 4, color: fold, shape: poly([-22, 4], [0, -12], [0, 12]) },
      { bone: 0, z: 4, color: red, shape: poly([-4, -9], [0, -12], [4, -9], [0, -4]) },
      { bone: 1, z: 5, color: paper, shape: poly([-14, 6], [18, 8], [-24, 72]) },
      { bone: 1, z: 6, color: fold, shape: poly([2, 7], [8, 7], [-22, 68], [-24, 72]) },
    ],
    pose: ({ t, phase, speed, vy }, out) => {
      // Folded paper: stiff wings that swing whole, from the crease at the body; it glides more than it flaps.
      const e = Math.sin(phase) * (0.6 + speed * 0.3);
      out[0].a = clamp(-vy * 0.0006, -0.35, 0.35);
      out[0].dy = -e * 2 + Math.sin(t * 1.4) * 1.5;
      out[1].sy = wingLift(e);
      out[2].sy = wingLift(Math.sin(phase - 0.1) * (0.6 + speed * 0.3));
      out[3].a = -e * 0.05;
      out[4].a = e * 0.06;
    },
  };
})();

// In the order E cycles through them (after the orb), and as their numbers go over the network: append only.
export const FORMS = [BIRD, DOG, HORSE, ROBOT, CAT, FOX, RABBIT, DRAGON, WHALE, BUTTERFLY, DEER, TURTLE, JELLYFISH, CRANE] as const;
// Their size against the wanderer's own.
export const CREATURE_SCALE = 1.15;
export type FormName = (typeof FORMS)[number]['name'];

// ---------------------------------------------------------------------------------------------------------------
// Sampling and posing

const SAMPLES = 6000;

export type Creature = {
  name: string;
  // Particle points [x, y, r, g, b, a] in screen units; x and y are rewritten by `update`.
  points: Float32Array;
  // Highest point at rest (model units): where the key hint floats.
  top: number;
  update: (m: Motion, scale: number) => void;
};

// Fills every part with points (shared density, so big parts get more), later parts drawing over earlier ones; edges
// get a bright rim so the silhouette reads, and a little brightness noise gives the light some grain.
export function createCreature(rig: Rig): Creature {
  const parts = rig.parts.map((p, i) => ({ ...p, i })).sort((a, b) => a.z - b.z || a.i - b.i);
  const areas = parts.map(({ shape }) => {
    const [x0, y0, x1, y1] = bounds(shape);
    let hit = 0;
    for (let k = 0; k < 400; k++) if (inside(shape, x0 + Math.random() * (x1 - x0), y0 + Math.random() * (y1 - y0))) hit++;
    return ((x1 - x0) * (y1 - y0) * hit) / 400;
  });
  const total = areas.reduce((a, b) => a + b, 0);

  const local: number[] = [];
  const bone: number[] = [];
  const colors: number[] = [];
  let top = -Infinity;
  parts.forEach(({ shape, color, bone: b }, pi) => {
    const n = Math.max(12, Math.round((SAMPLES * areas[pi]) / total));
    const [x0, y0, x1, y1] = bounds(shape);
    for (let k = 0, guard = 0; k < n && guard < n * 50; guard++) {
      const x = x0 + Math.random() * (x1 - x0);
      const y = y0 + Math.random() * (y1 - y0);
      if (!inside(shape, x, y)) continue;
      k++;
      let rim = false;
      for (let a = 0; a < 8 && !rim; a++) rim = !inside(shape, x + Math.cos((a / 8) * TAU) * 2.2, y + Math.sin((a / 8) * TAU) * 2.2);
      const k2 = (rim ? 1.18 : 1) * (0.94 + Math.random() * 0.1);
      local.push(x, y);
      bone.push(b);
      colors.push(Math.min(1, color[0] * k2), Math.min(1, color[1] * k2), Math.min(1, color[2] * k2));
      top = Math.max(top, y);
    }
  });

  const count = bone.length;
  const points = new Float32Array(count * 6);
  for (let i = 0; i < count; i++) {
    points[i * 6 + 2] = colors[i * 3];
    points[i * 6 + 3] = colors[i * 3 + 1];
    points[i * 6 + 4] = colors[i * 3 + 2];
    points[i * 6 + 5] = 1;
  }

  const poses: BonePose[] = rig.bones.map(() => ({ a: 0, sx: 1, sy: 1, dx: 0, dy: 0 }));
  // The gait advances by cadence × elapsed time, so a change of speed changes the tempo, never jumps the pose.
  let phase = 0;
  let last = -1;
  // Affine [a, b, c, d, e, f]: x' = a·x + c·y + e, y' = b·x + d·y + f.
  const mats = rig.bones.map(() => new Float64Array(6));

  const update = (m: Motion, scale: number) => {
    for (const p of poses) {
      p.a = 0;
      p.sx = 1;
      p.sy = 1;
      p.dx = 0;
      p.dy = 0;
    }
    const dt = last < 0 ? 0 : clamp(m.t - last, 0, 0.1);
    last = m.t;
    phase = (phase + dt * TAU * rig.cadence(m.speed)) % (TAU * 1000);
    rig.pose({ ...m, phase }, poses);
    rig.bones.forEach((b, i) => {
      const { a, sx, sy, dx, dy } = poses[i];
      const [px, py] = b.pivot;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      // T(dx,dy) · T(pivot) · R(a) · S(sx,sy) · T(-pivot)
      const la = cos * sx;
      const lb = sin * sx;
      const lc = -sin * sy;
      const ld = cos * sy;
      const le = px + dx - (la * px + lc * py);
      const lf = py + dy - (lb * px + ld * py);
      const out = mats[i];
      if (b.parent < 0) {
        out.set([la, lb, lc, ld, le, lf]);
      } else {
        const q = mats[b.parent];
        out[0] = q[0] * la + q[2] * lb;
        out[1] = q[1] * la + q[3] * lb;
        out[2] = q[0] * lc + q[2] * ld;
        out[3] = q[1] * lc + q[3] * ld;
        out[4] = q[0] * le + q[2] * lf + q[4];
        out[5] = q[1] * le + q[3] * lf + q[5];
      }
    });
    // Mirroring squeezes through zero as it turns, which reads as the creature turning around.
    const fx = (rig.mirror ? m.face : 1) * scale;
    for (let i = 0; i < count; i++) {
      const q = mats[bone[i]];
      const x = local[i * 2];
      const y = local[i * 2 + 1];
      points[i * 6] = (q[0] * x + q[2] * y + q[4]) * fx;
      points[i * 6 + 1] = (q[1] * x + q[3] * y + q[5]) * scale;
    }
  };

  return { name: rig.name, points, top, update };
}
