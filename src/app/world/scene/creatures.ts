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

export const FORMS = [BIRD, DOG, HORSE, ROBOT] as const;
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
