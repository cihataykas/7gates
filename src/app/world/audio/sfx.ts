import { getEngine, glideTo, hiss, live, outlet, pent, soundState, tone, type Bus } from './engine';

// One-shot and short-lived sounds: the opening, the world making itself, the wanderer, crossings and the UI.

// --- The opening -------------------------------------------------------------------------------------------------

// The light's hum while it charges: a low, detuned pair under a filter that opens with the charge, and a high
// shimmer that comes in near the top. Its pitch and brightness follow the charge every frame.
let hum: { oscs: OscillatorNode[]; shimmer: OscillatorNode; sg: GainNode; filter: BiquadFilterNode; gain: GainNode } | null = null;

export function chargeHum(charge: number, on: boolean) {
  const e = getEngine();
  if (!e) return;
  if (!on) {
    if (hum) {
      const h = hum;
      hum = null;
      h.gain.gain.setTargetAtTime(0, e.ctx.currentTime, 0.01);
      h.sg.gain.setTargetAtTime(0, e.ctx.currentTime, 0.01);
      setTimeout(() => [...h.oscs, h.shimmer].forEach((o) => o.stop()), 300);
    }
    return;
  }
  if (!hum) {
    const filter = e.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 4;
    const gain = e.ctx.createGain();
    gain.gain.value = 0;
    const oscs = [55, 55.4, 110.3].map((f, i) => {
      const o = e.ctx.createOscillator();
      o.type = i === 2 ? 'triangle' : 'sawtooth';
      o.frequency.value = f;
      o.connect(filter);
      o.start();
      return o;
    });
    filter.connect(gain).connect(outlet(e, 'music', 0, 0.35));
    const shimmer = e.ctx.createOscillator();
    shimmer.type = 'sine';
    shimmer.frequency.value = pent(15);
    const sg = e.ctx.createGain();
    sg.gain.value = 0;
    shimmer.connect(sg).connect(outlet(e, 'music', 0, 0.6));
    shimmer.start();
    hum = { oscs, shimmer, sg, filter, gain };
  }
  const c = charge;
  hum.oscs.forEach((o, i) => glideTo(o.frequency, [55, 55.4, 110.3][i] * (1 + c * 0.5), e, 0.15));
  glideTo(hum.filter.frequency, 110 + c * c * 2600, e, 0.12);
  glideTo(hum.gain.gain, 0.05 + c * 0.22, e, 0.12);
  glideTo(hum.sg.gain, c * c * c * 0.05, e, 0.2);
  glideTo(hum.shimmer.frequency, pent(15) * (1 + c * 0.5), e, 0.2);
}

// A click feeding the light: a heartbeat thump, a tick, and a note that climbs the scale with the charge.
export function feed(charge: number) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  tone(e, { freq: 72, type: 'sine', decay: 0.18, gain: 0.35 + charge * 0.4, glide: 0.55, verb: 0.1 });
  hiss(e, { decay: 0.03, gain: 0.06, type: 'highpass', freq: 3200, verb: 0.05 });
  tone(e, { freq: pent(5 + Math.floor(charge * 9)), type: 'triangle', at: t + 0.01, decay: 0.5, gain: 0.05 + charge * 0.05, bus: 'music', verb: 0.5 });
}

// The light drawing in on itself: a swelling, rising rush, then silence right before the bang.
export function implode(seconds: number) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  const src = e.ctx.createBufferSource();
  src.buffer = e.noise;
  const f = e.ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.Q.value = 2;
  f.frequency.setValueAtTime(220, t);
  f.frequency.exponentialRampToValueAtTime(5200, t + seconds);
  const g = e.ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.5, t + seconds * 0.95);
  g.gain.linearRampToValueAtTime(0, t + seconds);
  src.connect(f).connect(g).connect(outlet(e, 'sfx', 0, 0.1));
  src.start(t);
  src.stop(t + seconds + 0.05);
}

// The bang, like a far too close detonation: a dry crack, a punch that drops through the floor, then the fireball's
// roar, a deep rumble that shudders and rolls on for seconds, darkening as it goes. A beat later the shock front
// arrives as a second, heavier blow; debris crackles in it, and the thunder rolls away to either side.
export function bang() {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  // The crack and the punch.
  hiss(e, { at: t, decay: 0.05, gain: 0.9, type: 'highpass', freq: 900, verb: 0.2 });
  tone(e, { at: t, freq: 170, type: 'sine', decay: 1.1, gain: 1, glide: 0.16, verb: 0.2 });
  tone(e, { at: t, freq: 62, type: 'triangle', decay: 2.4, gain: 0.55, glide: 0.45, verb: 0.3 });
  // The roar: low noise under a closing filter, its loudness shuddering (two slow, uneven wobbles).
  const src = e.ctx.createBufferSource();
  src.buffer = e.noise;
  src.loop = true;
  const lp = e.ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.value = 0.9;
  lp.frequency.setValueAtTime(2400, t);
  lp.frequency.exponentialRampToValueAtTime(260, t + 1.2);
  lp.frequency.exponentialRampToValueAtTime(70, t + 7);
  const roar = e.ctx.createGain();
  roar.gain.setValueAtTime(0.0001, t);
  roar.gain.exponentialRampToValueAtTime(0.95, t + 0.06);
  roar.gain.setTargetAtTime(0.5, t + 0.3, 0.6);
  roar.gain.setTargetAtTime(0.0001, t + 2.2, 1.8);
  const shudder = e.ctx.createGain();
  shudder.gain.value = 0.75;
  for (const [hz, depth] of [
    [4.3, 0.18],
    [7.9, 0.1],
  ]) {
    const lfo = e.ctx.createOscillator();
    lfo.frequency.value = hz;
    const d = e.ctx.createGain();
    d.gain.value = depth;
    lfo.connect(d).connect(shudder.gain);
    lfo.start(t);
    lfo.stop(t + 9);
  }
  src.connect(lp).connect(roar).connect(shudder).connect(outlet(e, 'sfx', 0, 0.55));
  src.start(t);
  src.stop(t + 9);
  // The shock front: a second, heavier blow, a wall of air rushing past.
  tone(e, { at: t + 0.38, freq: 96, type: 'sine', decay: 1.4, gain: 0.75, glide: 0.35, verb: 0.35 });
  hiss(e, { at: t + 0.36, attack: 0.03, decay: 1.6, gain: 0.5, type: 'lowpass', freq: 1800, sweep: 0.12, verb: 0.5 });
  // Debris crackling in it, thinning out.
  for (let at = 0.45; at < 3.2; at += 0.03 + Math.pow(at / 3.2, 2) * 0.25 * Math.random()) {
    hiss(e, { at: t + at, decay: 0.01 + Math.random() * 0.02, gain: (0.05 + Math.random() * 0.06) * (1 - at / 3.4), freq: 1500 + Math.random() * 5000, q: 2.5, pan: Math.random() * 1.6 - 0.8, verb: 0.4 });
  }
  // Thunder rolling away, left and right.
  for (const [at, pan] of [
    [1.5, -0.7],
    [2.6, 0.7],
    [3.9, -0.3],
  ]) {
    hiss(e, { at: t + at, attack: 0.25, decay: 1.8, gain: 0.22 * (1 - at / 6), type: 'lowpass', freq: 220, sweep: 0.5, pan, verb: 0.7 });
  }
}

// A grain of matter falling into the sun: a tiny, rising tick (`k` how far the gathering has got).
export function infall(k: number) {
  const e = live();
  if (!e) return;
  const pan = Math.random() * 1.6 - 0.8;
  tone(e, { freq: 160 + k * 520 + Math.random() * 120, type: 'sine', decay: 0.05 + Math.random() * 0.05, gain: 0.02 + k * 0.025, glide: 1.2 + k * 0.4, pan, verb: 0.5 });
}

// One ember crackling in the dark.
export function ember() {
  const e = live();
  if (!e) return;
  hiss(e, { decay: 0.012 + Math.random() * 0.02, gain: 0.04 + Math.random() * 0.05, freq: 2000 + Math.random() * 5000, q: 3, pan: Math.random() * 2 - 1, verb: 0.5 });
}

// Matter falling into the sun: a rising tone that seems to climb for ever (octave-spaced voices sliding up and
// handing over), a rumble growing under it. `k` is how far the gathering has got; off cuts it to silence at once
// (the stillness before ignition).
let gather: { voices: { osc: OscillatorNode; gain: GainNode }[]; rumble: ReturnType<typeof hissBed> } | null = null;

function hissBed() {
  const e = getEngine()!;
  const src = e.ctx.createBufferSource();
  src.buffer = e.noise;
  src.loop = true;
  const f = e.ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = 180;
  const g = e.ctx.createGain();
  g.gain.value = 0;
  src.connect(f).connect(g).connect(outlet(e, 'sfx', 0, 0.3));
  src.start();
  return { src, f, g };
}

export function gathering(k: number, on: boolean) {
  const e = getEngine();
  if (!e) return;
  if (!on) {
    if (gather) {
      const g = gather;
      gather = null;
      const t = e.ctx.currentTime;
      g.voices.forEach((v) => v.gain.gain.setTargetAtTime(0, t, 0.008));
      g.rumble.g.gain.setTargetAtTime(0, t, 0.008);
      setTimeout(() => {
        g.voices.forEach((v) => v.osc.stop());
        g.rumble.src.stop();
      }, 200);
    }
    return;
  }
  if (!gather) {
    const out = outlet(e, 'music', 0, 0.5);
    const voices = Array.from({ length: 6 }, () => {
      const osc = e.ctx.createOscillator();
      osc.type = 'sine';
      const gain = e.ctx.createGain();
      gain.gain.value = 0;
      osc.connect(gain).connect(out);
      osc.start();
      return { osc, gain };
    });
    gather = { voices, rumble: hissBed() };
  }
  // Each voice sits an octave above the last and slides up with k; its loudness is a bell over pitch, so voices
  // fade in at the bottom and out at the top.
  const phase = (k * 2.2) % 1;
  gather.voices.forEach((v, i) => {
    const octave = i + phase;
    const f = 55 * Math.pow(2, octave);
    const bell = Math.exp(-Math.pow((octave - 3) / 1.4, 2));
    glideTo(v.osc.frequency, f, e, 0.05);
    glideTo(v.gain.gain, bell * (0.015 + k * 0.05), e, 0.08);
  });
  glideTo(gather.rumble.g.gain, 0.05 + k * k * 0.5, e, 0.1);
  glideTo(gather.rumble.f.frequency, 120 + k * 400, e, 0.1);
}

// Ignition: the sun's birth, one unbroken sound climbing in two steps: a second of deep bass, a second higher and
// brighter, and then it is gone.
export function ignite() {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  const s1 = t + 1;
  const end = s1 + 1;
  const glide = 0.18;
  const drive = e.ctx.createWaveShaper();
  const curve = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) curve[i] = Math.tanh(((i / 1023) * 2 - 1) * 2.6) / Math.tanh(2.6);
  drive.curve = curve;
  const low = e.ctx.createBiquadFilter();
  low.type = 'lowpass';
  low.Q.value = 1.1;
  low.frequency.setValueAtTime(240, t);
  low.frequency.setValueAtTime(240, s1);
  low.frequency.exponentialRampToValueAtTime(900, s1 + glide);
  const level = e.ctx.createGain();
  level.gain.setValueAtTime(0.0001, t);
  level.gain.exponentialRampToValueAtTime(0.95, t + 0.18);
  level.gain.setValueAtTime(0.95, s1);
  level.gain.linearRampToValueAtTime(0.8, end - 0.3);
  level.gain.linearRampToValueAtTime(0.0001, end);
  drive.connect(low).connect(level).connect(e.buses.sfx);
  const send = e.ctx.createGain();
  send.gain.value = 0.4;
  level.connect(send).connect(e.verbIn);
  // The voices: a sub, a growl of two saws beating against each other, and a breath of noise; all of them step up
  // together after the first second.
  const voices: [OscillatorType, number, number, number][] = [
    ['sine', 38, 0.9, -1],
    ['sawtooth', 55, 0.28, -0.4],
    ['sawtooth', 55.6, 0.28, 0.4],
    ['triangle', 110, 0.12, 0],
  ];
  for (const [type, f, g, pan] of voices) {
    const o = e.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    o.frequency.setValueAtTime(f, s1);
    o.frequency.exponentialRampToValueAtTime(f * 1.5, s1 + glide);
    const vg = e.ctx.createGain();
    vg.gain.value = g;
    const pn = e.ctx.createStereoPanner();
    pn.pan.value = pan;
    o.connect(vg).connect(pn).connect(drive);
    o.start(t);
    o.stop(end + 0.05);
  }
  const src = e.ctx.createBufferSource();
  src.buffer = e.noise;
  src.loop = true;
  const nf = e.ctx.createBiquadFilter();
  nf.type = 'lowpass';
  nf.frequency.setValueAtTime(180, t);
  nf.frequency.setValueAtTime(180, s1);
  nf.frequency.exponentialRampToValueAtTime(700, s1 + glide);
  const ng = e.ctx.createGain();
  ng.gain.value = 0.35;
  src.connect(nf).connect(ng).connect(drive);
  src.start(t);
  src.stop(end + 0.05);
}

// The clouds condensing: two airy swells, from the left and from the right, drawing in to the middle.
export function cloudsForm() {
  const e = live();
  if (!e) return;
  for (const side of [-1, 1]) {
    const t = e.ctx.currentTime + (side > 0 ? 0.15 : 0);
    const src = e.ctx.createBufferSource();
    src.buffer = e.noise;
    src.loop = true;
    const f = e.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 0.8;
    f.frequency.setValueAtTime(500, t);
    f.frequency.exponentialRampToValueAtTime(1400, t + 2.2);
    const g = e.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.16, t + 1.3);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 3);
    const p = e.ctx.createStereoPanner();
    p.pan.setValueAtTime(side * 0.9, t);
    p.pan.linearRampToValueAtTime(side * 0.15, t + 2.6);
    src.connect(f).connect(g).connect(p).connect(e.buses.amb);
    const send = e.ctx.createGain();
    send.gain.value = 0.4;
    p.connect(send).connect(e.verbIn);
    src.start(t, Math.random());
    src.stop(t + 3.1);
  }
}

// The island piling up from falling grains: a patter of soft, sandy thuds, thick at first and thinning out, then
// the tree and the steps settling in with a few wooden knocks up the scale.
export function islandsForm(seconds: number) {
  const e = live();
  if (!e) return;
  const t0 = e.ctx.currentTime;
  const n = 26;
  for (let i = 0; i < n; i++) {
    const at = t0 + Math.pow(i / n, 1.4) * seconds + Math.random() * 0.05;
    const pan = Math.random() * 1.4 - 0.7;
    hiss(e, { at, decay: 0.07, gain: 0.08 + Math.random() * 0.06, type: 'lowpass', freq: 500 + Math.random() * 400, pan, verb: 0.15 });
    tone(e, { at, freq: 70 + Math.random() * 40, type: 'sine', decay: 0.09, gain: 0.12, glide: 0.6, pan, verb: 0.05 });
  }
  for (let i = 0; i < 5; i++) knock(t0 + seconds + 0.25 + i * 0.11, pent(7 + i), (i - 2) * 0.2);
}

function knock(at: number, freq: number, pan: number) {
  const e = live();
  if (!e) return;
  tone(e, { at, freq, type: 'sine', decay: 0.12, gain: 0.08, glide: 0.92, pan, verb: 0.25 });
  hiss(e, { at, decay: 0.03, gain: 0.05, freq: freq * 4, q: 6, pan, verb: 0.1 });
}

// The wanderer's own tune, when he first stands in the world (and quietly when he lands from light).
const MOTIF: [number, number][] = [
  [7, 0],
  [9, 0.22],
  [11, 0.44],
  [12, 0.66],
  [11, 1.1],
];
export function motif(soft = false) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime + 0.05;
  for (const [deg, at] of MOTIF) {
    tone(e, { freq: pent(deg), type: 'triangle', at: t + at, attack: 0.01, decay: 0.9, gain: soft ? 0.035 : 0.08, bus: 'music', verb: 0.55, cutoff: 2600 });
    tone(e, { freq: pent(deg) * 2, type: 'sine', at: t + at, attack: 0.005, decay: 0.4, gain: soft ? 0.01 : 0.025, bus: 'music', verb: 0.6 });
  }
}

// --- The wanderer ------------------------------------------------------------------------------------------------

export type Surface = typeof soundState.surface;

// A footfall on the given ground (by default, the ground of the realm he is in).
export function step(surface: Surface = soundState.surface) {
  const e = live();
  if (!e) return;
  const pan = Math.random() * 0.3 - 0.15;
  const v = 0.85 + Math.random() * 0.3;
  switch (surface) {
    case 'grass':
      hiss(e, { decay: 0.06, gain: 0.05 * v, freq: 2600 * v, q: 0.9, pan, verb: 0.05 });
      hiss(e, { decay: 0.05, gain: 0.04 * v, type: 'lowpass', freq: 500, pan, verb: 0 });
      break;
    case 'stone':
      hiss(e, { decay: 0.025, gain: 0.05 * v, type: 'highpass', freq: 3000, pan, verb: 0.15 });
      tone(e, { freq: 190 * v, type: 'sine', decay: 0.05, gain: 0.06, glide: 0.7, pan, verb: 0.1 });
      break;
    case 'wood':
      hiss(e, { decay: 0.08, gain: 0.07 * v, freq: 260 * v, q: 7, pan, verb: 0.15 });
      tone(e, { freq: 130 * v, type: 'sine', decay: 0.07, gain: 0.05, glide: 0.8, pan, verb: 0.1 });
      break;
    case 'carpet':
      hiss(e, { decay: 0.07, gain: 0.05 * v, type: 'lowpass', freq: 700, pan, verb: 0.03 });
      break;
    case 'void':
      tone(e, { freq: pent(10 + Math.floor(Math.random() * 5)), type: 'sine', decay: 0.35, gain: 0.025, pan, bus: 'music', verb: 0.7 });
      break;
    case 'snow':
      // A crunch: a short squeak of packed flakes over a soft thud.
      hiss(e, { attack: 0.02, decay: 0.12, gain: 0.05 * v, freq: 1500 * v, q: 2.5, sweep: 0.7, pan, verb: 0.05 });
      hiss(e, { decay: 0.06, gain: 0.04 * v, type: 'lowpass', freq: 380, pan, verb: 0 });
      break;
    case 'sand':
      hiss(e, { attack: 0.015, decay: 0.1, gain: 0.04 * v, freq: 1100 * v, q: 0.7, sweep: 0.8, pan, verb: 0.02 });
      break;
  }
}

// The light form's voice: a soft, airy tone whose pitch and loudness follow how fast it flies.
let glow: { oscs: OscillatorNode[]; gain: GainNode; filter: BiquadFilterNode; lfo: OscillatorNode } | null = null;

export function lightVoice(on: boolean, speed: number) {
  const e = getEngine();
  if (!e) return;
  if (!on) {
    if (glow) {
      const g = glow;
      glow = null;
      g.gain.gain.setTargetAtTime(0, e.ctx.currentTime, 0.12);
      setTimeout(() => [...g.oscs, g.lfo].forEach((o) => o.stop()), 900);
    }
    return;
  }
  if (!glow) {
    const filter = e.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1200;
    const gain = e.ctx.createGain();
    gain.gain.value = 0;
    const oscs = [pent(10), pent(12) * 1.003].map((f) => {
      const o = e.ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f;
      o.connect(filter);
      o.start();
      return o;
    });
    // A slow shimmer in its loudness.
    const lfo = e.ctx.createOscillator();
    lfo.frequency.value = 5.5;
    const depth = e.ctx.createGain();
    depth.gain.value = 0.008;
    lfo.connect(depth).connect(gain.gain);
    lfo.start();
    filter.connect(gain).connect(outlet(e, 'sfx', 0, 0.6));
    glow = { oscs, gain, filter, lfo };
  }
  const s = Math.min(1, speed);
  glow.oscs.forEach((o, i) => glideTo(o.frequency, (i ? pent(12) * 1.003 : pent(10)) * (1 + s * 0.35), e, 0.25));
  glideTo(glow.gain.gain, 0.018 + s * 0.035, e, 0.2);
  glideTo(glow.filter.frequency, 900 + s * 2400, e, 0.2);
}

// Sparkles shed by the light as it flies: tiny, high notes from the scale, more of them the faster it goes, panned
// where it is.
export function sparkle(speed: number, pan: number) {
  const e = live();
  if (!e) return;
  tone(e, { freq: pent(15 + Math.floor(Math.random() * (3 + speed * 4))), type: 'sine', decay: 0.05 + Math.random() * 0.08, gain: 0.006 + speed * 0.008, pan, verb: 0.7 });
}

// Becoming light (a bright, rising scatter) and gathering back into a body (the same, falling and closing).
export function toLight() {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  hiss(e, { at: t, attack: 0.08, decay: 0.45, gain: 0.07, freq: 900, sweep: 4, q: 1.5, verb: 0.5 });
  for (let i = 0; i < 9; i++) tone(e, { freq: pent(8 + i), type: 'sine', at: t + i * 0.035, decay: 0.25, gain: 0.02, pan: (Math.random() - 0.5) * 0.8, verb: 0.6 });
}

export function toBody() {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  hiss(e, { at: t, attack: 0.15, decay: 0.3, gain: 0.06, freq: 3200, sweep: 0.25, q: 1.5, verb: 0.4 });
  for (let i = 0; i < 6; i++) tone(e, { freq: pent(16 - i * 1.5), type: 'sine', at: t + i * 0.05, decay: 0.2, gain: 0.018, verb: 0.5 });
  tone(e, { freq: pent(5), type: 'triangle', at: t + 0.32, decay: 0.3, gain: 0.04, verb: 0.3 });
}

// The light taking a shape: its particles rushing into place (a quick swirl of grains), then the shape's own small
// call: the orb a pure chime, the bird a chirp, the dog a soft woof, the horse a little gallop, the robot blips, and
// so on for each form (creatures.ts, in the same order).
export function shapeshift(form: number) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  hiss(e, { at: t, attack: 0.06, decay: 0.28, gain: 0.05, freq: 1600, sweep: 0.4, q: 2, verb: 0.4 });
  for (let i = 0; i < 10; i++) {
    tone(e, { freq: pent(10 + Math.floor(Math.random() * 7)), type: 'sine', at: t + Math.random() * 0.25, decay: 0.04, gain: 0.012, pan: Math.random() * 1.2 - 0.6, verb: 0.5 });
  }
  const at = t + 0.3;
  switch (form) {
    case 0: // bird
      for (let i = 0; i < 3; i++) tone(e, { freq: 2600 + i * 300, type: 'sine', at: at + i * 0.09, decay: 0.06, gain: 0.03, glide: 1.4, verb: 0.4 });
      break;
    case 1: // dog
      tone(e, { freq: 330, type: 'triangle', at, decay: 0.12, gain: 0.05, glide: 0.6, cutoff: 900, verb: 0.2 });
      hiss(e, { at, decay: 0.1, gain: 0.03, freq: 600, q: 3, verb: 0.2 });
      break;
    case 2: // horse
      for (let i = 0; i < 4; i++) {
        hiss(e, { at: at + i * 0.09 + (i % 2) * 0.03, decay: 0.04, gain: 0.05, freq: 420, q: 5, verb: 0.2 });
        tone(e, { freq: 140, type: 'sine', at: at + i * 0.09 + (i % 2) * 0.03, decay: 0.05, gain: 0.04, glide: 0.7, verb: 0.1 });
      }
      break;
    case 3: // robot
      [12, 10, 14].forEach((d, i) => tone(e, { freq: pent(d), type: 'square', at: at + i * 0.07, decay: 0.06, gain: 0.018, cutoff: 2400, verb: 0.2 }));
      break;
    case 4: // cat: a small mew, up and down
      tone(e, { freq: 620, type: 'triangle', at, attack: 0.03, decay: 0.16, gain: 0.04, glide: 1.35, cutoff: 1800, verb: 0.3 });
      tone(e, { freq: 840, type: 'triangle', at: at + 0.16, decay: 0.2, gain: 0.035, glide: 0.7, cutoff: 1800, verb: 0.3 });
      break;
    case 5: // fox: two quick yips
      for (let i = 0; i < 2; i++) tone(e, { freq: 900, type: 'triangle', at: at + i * 0.13, decay: 0.07, gain: 0.04, glide: 1.6, cutoff: 2600, verb: 0.3 });
      break;
    case 6: // rabbit: a thump of its foot, then a sniff
      tone(e, { freq: 110, type: 'sine', at, decay: 0.1, gain: 0.08, glide: 0.6, verb: 0.15 });
      hiss(e, { at: at + 0.14, decay: 0.05, gain: 0.025, freq: 3200, q: 3, verb: 0.2 });
      break;
    case 7: // dragon: a low growl with a breath of fire in it
      tone(e, { freq: 95, type: 'sawtooth', at, attack: 0.05, decay: 0.55, gain: 0.04, glide: 0.65, cutoff: 600, verb: 0.4 });
      hiss(e, { at: at + 0.05, attack: 0.05, decay: 0.45, gain: 0.05, freq: 900, sweep: 2.2, q: 1.2, verb: 0.4 });
      break;
    case 8: // whale: a long, falling song
      tone(e, { freq: 420, type: 'sine', at, attack: 0.2, decay: 1.4, gain: 0.05, glide: 0.55, verb: 0.9 });
      tone(e, { freq: 630, type: 'sine', at: at + 0.25, attack: 0.2, decay: 1.1, gain: 0.025, glide: 0.6, verb: 0.9 });
      break;
    case 9: // butterfly: a flutter of tiny bells
      for (let i = 0; i < 6; i++) tone(e, { freq: pent(15 + (i % 3)), type: 'sine', at: at + i * 0.045, decay: 0.08, gain: 0.015, pan: i % 2 ? 0.3 : -0.3, verb: 0.6 });
      break;
    case 10: // deer: a soft, airy call
      tone(e, { freq: 520, type: 'sine', at, attack: 0.04, decay: 0.35, gain: 0.04, glide: 1.25, cutoff: 1400, verb: 0.5 });
      hiss(e, { at, attack: 0.04, decay: 0.3, gain: 0.015, freq: 1400, q: 2, verb: 0.5 });
      break;
    case 11: // turtle: a slow, wooden knock
      for (let i = 0; i < 2; i++) tone(e, { freq: 240, type: 'triangle', at: at + i * 0.22, decay: 0.09, gain: 0.05, glide: 0.85, cutoff: 900, verb: 0.2 });
      break;
    case 12: // jellyfish: a watery bloop, rising
      tone(e, { freq: 260, type: 'sine', at, decay: 0.3, gain: 0.05, glide: 2.2, verb: 0.7 });
      tone(e, { freq: 390, type: 'sine', at: at + 0.12, decay: 0.25, gain: 0.025, glide: 1.8, verb: 0.7 });
      break;
    case 13: // paper crane: a crisp unfolding of paper
      for (let i = 0; i < 3; i++) hiss(e, { at: at + i * 0.06, decay: 0.035, gain: 0.04, freq: 4200 - i * 600, q: 1.5, verb: 0.25 });
      break;
    default: // orb
      tone(e, { freq: pent(14), type: 'sine', at, decay: 0.9, gain: 0.04, verb: 0.7 });
      tone(e, { freq: pent(17), type: 'sine', at: at + 0.05, decay: 0.7, gain: 0.02, verb: 0.7 });
  }
}

// An island drawing the light in: a low, beating drone whose beats quicken as it pulls harder, a suction of air
// rising under it, and grains of light streaming in, faster and higher the nearer the dive. `k` is the pull (0..1).
let pull: { a: OscillatorNode; b: OscillatorNode; drone: GainNode; air: ReturnType<typeof hissBed>; next: number } | null = null;

export function pullVoice(k: number) {
  const e = getEngine();
  if (!e) return;
  if (k <= 0.01) {
    if (pull) {
      const p = pull;
      pull = null;
      p.drone.gain.setTargetAtTime(0, e.ctx.currentTime, 0.2);
      p.air.g.gain.setTargetAtTime(0, e.ctx.currentTime, 0.2);
      setTimeout(() => {
        p.a.stop();
        p.b.stop();
        p.air.src.stop();
      }, 1500);
    }
    return;
  }
  if (!pull) {
    const drone = e.ctx.createGain();
    drone.gain.value = 0;
    const flt = e.ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.value = 500;
    drone.connect(flt).connect(outlet(e, 'sfx', 0, 0.4));
    const osc = (f: number) => {
      const o = e.ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = f;
      o.connect(drone);
      o.start();
      return o;
    };
    const air = hissBed();
    air.f.type = 'bandpass';
    air.f.Q.value = 1.2;
    pull = { a: osc(73.42), b: osc(73.42), drone, air, next: 0 };
  }
  const t = e.ctx.currentTime;
  glideTo(pull.b.frequency, 73.42 + 0.6 + k * 7, e, 0.2);
  glideTo(pull.a.frequency, 73.42 * (1 + k * 0.5), e, 0.3);
  glideTo(pull.drone.gain, 0.04 + k * 0.12, e, 0.2);
  glideTo(pull.air.g.gain, k * k * 0.22, e, 0.2);
  glideTo(pull.air.f.frequency, 250 + k * 2200, e, 0.2);
  if (t >= pull.next) {
    pull.next = t + 0.25 / (0.3 + k * 4) * (0.5 + Math.random());
    infall(k);
  }
}

// The light breaking apart in the moon gate: not a blast but a tear between states. A deep pair of tones a
// quarter-tone apart beats and sinks (the dimension giving way), the light shatters into motes that each sound
// twice, a little out of tune with their twin (in two states at once), scattering out across the stereo field, and
// a hollow breath is drawn in behind them. Kept in the low and middle range.
export function quantumBurst() {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  const twin = Math.pow(2, 45 / 1200);
  for (const f of [55, 55 * twin]) tone(e, { at: t, freq: f * 2, type: 'triangle', attack: 0.02, decay: 2.4, gain: 0.3, glide: 0.5, cutoff: 500, verb: 0.6 });
  tone(e, { at: t, freq: 110, type: 'sine', decay: 0.8, gain: 0.45, glide: 0.4, verb: 0.3 });
  hiss(e, { at: t, attack: 0.02, decay: 1.2, gain: 0.18, type: 'lowpass', freq: 900, sweep: 0.2, verb: 0.6 });
  for (let i = 0; i < 26; i++) {
    const at = t + Math.pow(Math.random(), 1.8) * 1.1;
    const f = pent(5 + Math.floor(Math.random() * 9));
    const pan = (Math.random() * 2 - 1) * Math.min(1, (at - t) * 1.6 + 0.2);
    const g = 0.03 * (1 - (at - t) / 1.3);
    tone(e, { at, freq: f, type: 'sine', decay: 0.25, gain: g, pan, verb: 0.7, cutoff: 1600 });
    tone(e, { at: at + 0.04, freq: f * twin, type: 'sine', decay: 0.25, gain: g * 0.8, pan: -pan, verb: 0.7, cutoff: 1600 });
  }
  hiss(e, { at: t + 0.5, attack: 0.9, decay: 0.15, gain: 0.08, type: 'bandpass', freq: 300, sweep: 2.5, q: 1.2, verb: 0.5 });
}

// Coming out in the quantum world: a low chord unfolds from the gate as the realm does, each note sounding as a pair
// that starts a quarter-tone apart and draws into one (`seconds`: how long the unfolding takes).
export function quantumArrive(seconds: number) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  const f = e.ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.setValueAtTime(200, t);
  f.frequency.exponentialRampToValueAtTime(1400, t + seconds);
  const g = e.ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.12, t + seconds * 0.6);
  g.gain.setTargetAtTime(0.0001, t + seconds, 1.2);
  f.connect(g).connect(outlet(e, 'music', 0, 0.8));
  for (const deg of [0, 4, 7, 10]) {
    for (const start of [-45, 45]) {
      const o = e.ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = pent(deg, 73.42);
      o.detune.setValueAtTime(start, t);
      o.detune.linearRampToValueAtTime(0, t + seconds);
      o.connect(f);
      o.start(t);
      o.stop(t + seconds + 5);
    }
  }
}

// --- Crossings and the UI ----------------------------------------------------------------------------------------

// A rush through to another realm, the whole mix closing down and opening again.
export function crossing(seconds: number) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  hiss(e, { decay: seconds, attack: seconds * 0.45, gain: 0.22, freq: 300, sweep: 9, q: 1.2, verb: 0.5 });
  tone(e, { freq: pent(5), type: 'sine', attack: seconds * 0.4, decay: seconds, gain: 0.05, glide: 2, bus: 'music', verb: 0.7 });
  e.tone.frequency.cancelScheduledValues(t);
  e.tone.frequency.setTargetAtTime(700, t, seconds * 0.15);
  e.tone.frequency.setTargetAtTime(9000, t + seconds * 0.55, seconds * 0.25);
}

// A soft pluck (a prompt appearing, a card opening).
export function pluck(degree: number, gain = 0.05, bus: Bus = 'sfx') {
  const e = live();
  if (!e) return;
  tone(e, { freq: pent(degree), type: 'triangle', decay: 0.35, gain, bus, verb: 0.35, cutoff: 3000 });
}

// Two notes, up (opening) or down (closing).
export function chime(up: boolean) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  const [a, b] = up ? [12, 14] : [14, 12];
  tone(e, { freq: pent(a), type: 'triangle', at: t, decay: 0.4, gain: 0.05, verb: 0.4, cutoff: 3200 });
  tone(e, { freq: pent(b), type: 'triangle', at: t + 0.09, decay: 0.5, gain: 0.05, verb: 0.4, cutoff: 3200 });
}

// A line of dialog: a few quick, soft blips, like a voice.
export function voice() {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  for (let i = 0; i < 3; i++) {
    tone(e, { freq: pent(9 + Math.floor(Math.random() * 4)), type: 'square', at: t + i * 0.065, decay: 0.05, gain: 0.018, cutoff: 1800, verb: 0.15 });
  }
}

// A leaf of the book turning: a papery swish and the soft slap of the page landing.
export function page(forward: boolean) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  hiss(e, { at: t, attack: 0.08, decay: 0.22, gain: 0.1, freq: forward ? 1800 : 2600, sweep: forward ? 1.8 : 0.6, q: 0.8, pan: forward ? -0.3 : 0.3, verb: 0.2 });
  hiss(e, { at: t + 0.28, decay: 0.05, gain: 0.08, type: 'lowpass', freq: 900, pan: forward ? -0.5 : 0.5, verb: 0.1 });
}

// The book opening or closing: a leathery thump.
export function bookThump(open: boolean) {
  const e = live();
  if (!e) return;
  tone(e, { freq: open ? 120 : 90, type: 'sine', decay: 0.2, gain: 0.18, glide: 0.6, verb: 0.2 });
  hiss(e, { decay: 0.12, gain: 0.08, type: 'lowpass', freq: 1200, verb: 0.15 });
  if (open) hiss(e, { at: e.ctx.currentTime + 0.05, attack: 0.1, decay: 0.3, gain: 0.06, freq: 2200, q: 0.7, verb: 0.3 });
}

// Ink flowing into a chapter: a quill's scratching, in little strokes.
export function ink(seconds = 1.6) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  for (let at = 0; at < seconds; at += 0.06 + Math.random() * 0.12) {
    hiss(e, { at: t + at, attack: 0.01, decay: 0.04 + Math.random() * 0.05, gain: 0.03 + Math.random() * 0.03, type: 'highpass', freq: 3500 + Math.random() * 3000, pan: Math.random() * 0.6 - 0.3, verb: 0.1 });
  }
  tone(e, { freq: pent(14), type: 'sine', at: t + seconds, decay: 1.2, gain: 0.04, bus: 'music', verb: 0.8 });
}

// Lower the ambience under dialog and cards, and bring it back.
export function duck(on: boolean) {
  const e = getEngine();
  if (!e) return;
  e.buses.amb.gain.setTargetAtTime(on ? 0.45 : 0.9, e.ctx.currentTime, 0.25);
}

// --- The worlds behind the gates ------------------------------------------------------------------------------------

// Thunder after the lightning, `delay` s later (the further off, the later and the duller): a splitting crack, a
// blow you feel in the chest, then the long roll of it, swelling again and again as it goes round the sky.
export function thunder(delay: number) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime + delay;
  const near = 1 - Math.min(1, delay / 2);
  const pan = Math.random() - 0.5;
  // The crack: a tearing burst of bright noise, its edges flickering.
  for (let i = 0; i < 5; i++)
    hiss(e, { at: t + i * 0.025 * Math.random(), attack: 0.003, decay: 0.08 + Math.random() * 0.12, gain: (0.25 + near * 0.35) * (1 - i * 0.12), type: 'bandpass', freq: 900 + near * 2200 + Math.random() * 800, q: 0.7, sweep: 0.5, pan: pan + (Math.random() - 0.5) * 0.3, verb: 0.6 });
  // The blow.
  tone(e, { at: t + 0.02, freq: 70, type: 'sine', decay: 1.6, gain: 0.5 + near * 0.4, glide: 0.45, pan: pan * 0.4, verb: 0.4 });
  tone(e, { at: t + 0.02, freq: 38, type: 'sine', attack: 0.04, decay: 2.6, gain: 0.45 + near * 0.25, glide: 0.75, verb: 0.3 });
  hiss(e, { at: t + 0.03, attack: 0.02, decay: 1.4, gain: 0.45 + near * 0.2, type: 'lowpass', freq: 900, sweep: 0.2, pan, verb: 0.6 });
  // The roll: swell after swell of low rumble moving across the sky, each a little further and duller.
  let at = t + 0.35;
  for (let i = 0; i < 6; i++) {
    const k = i / 5;
    hiss(e, { at, attack: 0.25 + Math.random() * 0.3, decay: 1.2 + Math.random() * 1.4, gain: (0.42 - k * 0.22) * (0.8 + Math.random() * 0.4), type: 'lowpass', freq: 260 - k * 120, q: 0.8, sweep: 0.6, pan: pan + (k - 0.5) * (Math.random() < 0.5 ? -1.2 : 1.2), verb: 0.8 });
    tone(e, { at, freq: 34 + Math.random() * 10, type: 'sine', attack: 0.3, decay: 1.4, gain: 0.22 - k * 0.1, glide: 0.8, verb: 0.5 });
    at += 0.45 + Math.random() * 0.7;
  }
}

// A monkey's chatter as it bolts.
export function monkey(pan = 0) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  for (let i = 0; i < 4; i++)
    tone(e, { freq: 900 + Math.random() * 400, type: 'square', at: t + i * 0.09, attack: 0.005, decay: 0.06, gain: 0.012, glide: 1.6, cutoff: 2200, pan, verb: 0.4 });
}

// Old timber under strain: a ship's wheel turning, a beam taking the weight. `len` seconds.
export function creak(pan = 0, len = 0.8) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  const n = 3 + Math.floor(Math.random() * 3);
  for (let i = 0; i < n; i++) {
    const at = t + (i / n) * len + Math.random() * 0.05;
    hiss(e, { at, attack: 0.03, decay: 0.12 + Math.random() * 0.1, gain: 0.05, freq: 180 + Math.random() * 120, sweep: 1.3 + Math.random() * 0.4, q: 18, pan, verb: 0.25 });
  }
}

// Something heavy and wooden knocking up against something (a barrel at the end of its slide). `hard` 0..1.
export function thud(pan = 0, hard = 0.6) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  tone(e, { at: t, freq: 95 + Math.random() * 20, type: 'sine', decay: 0.25, gain: 0.08 + hard * 0.12, glide: 0.5, pan, verb: 0.25 });
  hiss(e, { at: t, attack: 0.005, decay: 0.08, gain: 0.04 + hard * 0.05, type: 'lowpass', freq: 700, pan, verb: 0.2 });
}

// A giant's footfall (`k` 0..1, how near): the ground taking its weight, a blow felt in the floor, stone cracking
// under it, the rumble running off through the rock and grit pattering down after.
export function stomp(pan = 0, k = 1) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  const g = 0.45 + k * 0.55;
  tone(e, { at: t, freq: 64, type: 'sine', decay: 0.9, gain: 0.95 * g, glide: 0.42, pan: pan * 0.4, verb: 0.35 });
  tone(e, { at: t, freq: 118, type: 'triangle', decay: 0.32, gain: 0.45 * g, glide: 0.35, cutoff: 500, pan, verb: 0.3 });
  hiss(e, { at: t, attack: 0.004, decay: 0.12, gain: 0.32 * g, type: 'lowpass', freq: 1300, sweep: 0.3, pan, verb: 0.3 });
  hiss(e, { at: t + 0.01, attack: 0.01, decay: 0.45, gain: 0.2 * g, type: 'bandpass', freq: 380, q: 1.6, sweep: 0.6, pan, verb: 0.4 });
  hiss(e, { at: t + 0.04, attack: 0.03, decay: 1.5, gain: 0.38 * g, type: 'lowpass', freq: 120, sweep: 0.7, pan: pan * 0.5, verb: 0.7 });
  for (let i = 0; i < 5; i++)
    tone(e, { at: t + 0.12 + Math.random() * 0.6, freq: 700 + Math.random() * 1500, type: 'triangle', decay: 0.035, gain: 0.012 * g, pan: pan + Math.random() * 0.6 - 0.3, verb: 0.5 });
}

// A whole place coming apart and pouring away (over `seconds`): a deep groan giving way, and a rushing, rattling fall
// of countless grains, thinning to nothing.
export function collapse(seconds: number) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  tone(e, { at: t, freq: 46, type: 'sawtooth', attack: 0.2, decay: seconds + 0.8, gain: 0.18, cutoff: 160, glide: 0.5, verb: 0.6 });
  tone(e, { at: t, freq: 30, type: 'sine', attack: 0.15, decay: seconds + 1, gain: 0.5, glide: 0.7, verb: 0.4 });
  hiss(e, { at: t, attack: seconds * 0.35, decay: seconds * 0.9, gain: 0.3, type: 'bandpass', freq: 2400, q: 0.6, sweep: 0.3, verb: 0.5 });
  hiss(e, { at: t, attack: 0.3, decay: seconds + 0.6, gain: 0.35, type: 'lowpass', freq: 260, sweep: 0.4, verb: 0.6 });
  for (let i = 0; i < 40; i++) {
    const at = Math.pow(Math.random(), 0.8) * seconds;
    tone(e, { at: t + at, freq: 500 + Math.random() * 2200, type: 'triangle', decay: 0.03, gain: 0.014 * (1 - at / (seconds * 1.2)), pan: Math.random() * 1.8 - 0.9, verb: 0.5 });
  }
}

// The ground shaking: a deep roar that swells and dies over `seconds`, stones cracking in it.
export function quake(seconds: number) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  hiss(e, { at: t, attack: seconds * 0.3, decay: seconds * 0.8, gain: 0.3, type: 'lowpass', freq: 110, pan: 0, verb: 0.6 });
  tone(e, { at: t, freq: 34, type: 'sawtooth', attack: seconds * 0.3, decay: seconds * 0.8, gain: 0.08, cutoff: 120, glide: 0.8, verb: 0.5 });
  for (let i = 0; i < 6; i++)
    hiss(e, { at: t + Math.random() * seconds * 0.8, attack: 0.005, decay: 0.15, gain: 0.06, type: 'bandpass', freq: 600 + Math.random() * 900, q: 3, pan: Math.random() * 1.6 - 0.8, verb: 0.5 });
}

// Pebbles and dust coming down after a quake.
export function rubble(pan = 0) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  for (let i = 0; i < 8; i++)
    tone(e, { at: t + Math.random() * 1.2, freq: 900 + Math.random() * 1600, type: 'triangle', decay: 0.04, gain: 0.012, pan: pan + Math.random() * 0.4 - 0.2, verb: 0.5 });
}

// A wave running up the sand and drawing back, as loud as it is big (`size` 0..1): the break, the wash, the hiss
// of it going back out through the shingle.
export function surf(size: number, pan = 0) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  const k = 0.35 + size * 0.65;
  hiss(e, { at: t, attack: 0.12, decay: 0.7, gain: 0.12 * k, type: 'lowpass', freq: 900 + size * 900, sweep: 0.5, pan, verb: 0.4 });
  tone(e, { at: t, freq: 60, type: 'sine', attack: 0.05, decay: 0.5, gain: 0.07 * k, glide: 0.7, pan, verb: 0.3 });
  hiss(e, { at: t + 0.5, attack: 0.5, decay: 1.6 + size, gain: 0.05 * k, type: 'highpass', freq: 3000, sweep: 0.8, pan: -pan * 0.5, verb: 0.4 });
}

// A bat's squeak, high and short.
export function squeak(pan = 0) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  for (let i = 0; i < 2; i++)
    tone(e, { at: t + i * 0.07, freq: 3800 + Math.random() * 900, type: 'sine', attack: 0.004, decay: 0.035, gain: 0.006, glide: 0.8, pan, verb: 0.6 });
}

// A gull's cry overhead.
export function gull(pan = 0) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  for (let i = 0; i < 2 + Math.floor(Math.random() * 2); i++)
    tone(e, { freq: 1300 + Math.random() * 400, type: 'sawtooth', at: t + i * 0.3, attack: 0.04, decay: 0.22, gain: 0.006, glide: 0.65, cutoff: 2600, pan, verb: 0.5 });
}

// Cloth in a gust: a flutter of soft slaps.
export function flap(pan = 0, strength = 0.5) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  const n = 4 + Math.floor(strength * 6);
  for (let i = 0; i < n; i++)
    hiss(e, { at: t + i * (0.07 + Math.random() * 0.05), attack: 0.004, decay: 0.05, gain: 0.02 * (0.4 + strength), type: 'bandpass', freq: 500 + Math.random() * 500, q: 1.5, pan, verb: 0.2 });
}

// A sleeper's snore: a slow rasp in, a breath out.
export function snore(pan = 0) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  hiss(e, { at: t, attack: 0.5, decay: 0.5, gain: 0.025, type: 'bandpass', freq: 140, q: 4, pan, verb: 0.15 });
  tone(e, { at: t, freq: 62, type: 'sawtooth', attack: 0.5, decay: 0.45, gain: 0.012, cutoff: 260, pan, verb: 0.15 });
  hiss(e, { at: t + 1.2, attack: 0.3, decay: 0.7, gain: 0.012, type: 'highpass', freq: 1600, pan, verb: 0.15 });
}

// The tinny beat leaking out of someone's headphones: a little loop of ticks and a bass blip, quiet.
export function headphones(pan = 0, beats = 8) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  const step = 0.28;
  for (let i = 0; i < beats; i++) {
    hiss(e, { at: t + i * step, attack: 0.002, decay: 0.03, gain: 0.006, type: 'highpass', freq: 6000, pan, verb: 0.05 });
    if (i % 2 === 0) tone(e, { at: t + i * step, freq: i % 4 === 0 ? 880 : 660, type: 'square', decay: 0.06, gain: 0.0025, cutoff: 3000, pan, verb: 0.05 });
  }
}

// A page turned.
export function leaf(pan = 0) {
  const e = live();
  if (!e) return;
  hiss(e, { at: e.ctx.currentTime, attack: 0.06, decay: 0.18, gain: 0.02, type: 'bandpass', freq: 2600, q: 0.8, sweep: 0.6, pan, verb: 0.15 });
}

// A cup set down on its saucer.
export function cup(pan = 0) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  tone(e, { at: t, freq: 2900 + Math.random() * 500, type: 'sine', decay: 0.1, gain: 0.012, pan, verb: 0.2 });
  tone(e, { at: t + 0.05, freq: 3700 + Math.random() * 400, type: 'sine', decay: 0.06, gain: 0.006, pan, verb: 0.2 });
}

// A monkey's leap through the leaves: the rustle as it pushes off and as it lands.
export function rustle(pan = 0) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  hiss(e, { at: t, attack: 0.02, decay: 0.25, gain: 0.05, type: 'bandpass', freq: 2200, q: 0.7, pan, verb: 0.3 });
  hiss(e, { at: t + 0.55, attack: 0.02, decay: 0.35, gain: 0.04, type: 'bandpass', freq: 1800, q: 0.7, pan: pan * 1.2, verb: 0.3 });
}

// The train on the bridge: its wheels ring hollow on the girders.
export function girders(pan = 0) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  for (const at of [0, 0.12])
    tone(e, { at: t + at, freq: 180 + Math.random() * 30, type: 'triangle', decay: 0.3, gain: 0.02, cutoff: 900, pan, verb: 0.6 });
}

// The demon's roar: a huge, low bellow, the floor shaking with it. Sub sines under driven saws, a throat of filtered
// breath, a long fall in pitch. `power` 1 is its first roar; 2 its fury, longer, lower and far louder.
export function roar(pan = 0.6, power = 1) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  const p = power;
  const len = 2.6 + (p - 1) * 1.4;
  const low = e.ctx.createBiquadFilter();
  low.type = 'lowpass';
  low.Q.value = 1.2;
  low.frequency.setValueAtTime(320 + p * 80, t);
  low.frequency.exponentialRampToValueAtTime(140, t + len);
  const drive = e.ctx.createWaveShaper();
  const curve = new Float32Array(512);
  for (let i = 0; i < 512; i++) curve[i] = Math.tanh(((i / 511) * 2 - 1) * (2 + p));
  drive.curve = curve;
  const body = e.ctx.createGain();
  body.gain.value = 0.55 + p * 0.25;
  drive.connect(low).connect(body);
  body.connect(outlet(e, 'sfx', pan * 0.6, 0.6));
  for (const [freq, gain] of [
    [33, 0.32],
    [34.6, 0.26],
    [41, 0.2],
    [49, 0.12],
    [66, 0.07],
  ] as const)
    tone(e, { at: t, freq: freq / (1 + (p - 1) * 0.12), type: 'sawtooth', attack: 0.3, decay: len, gain, glide: 0.6, verb: 0, dest: drive });
  // The sub under it all: felt more than heard.
  tone(e, { at: t, freq: 27, type: 'sine', attack: 0.25, decay: len + 0.4, gain: 0.55 * Math.min(1.6, p), glide: 0.75, pan: 0, verb: 0.2 });
  tone(e, { at: t, freq: 36, type: 'sine', attack: 0.2, decay: len, gain: 0.4 * Math.min(1.6, p), glide: 0.6, pan: pan * 0.3, verb: 0.3 });
  // A thump at its start, like the air being knocked out of the cave.
  tone(e, { at: t, freq: 70, type: 'sine', decay: 0.9, gain: 0.5 * p, glide: 0.3, verb: 0.4 });
  // The throat: low breath, then a rasp.
  hiss(e, { at: t + 0.05, attack: 0.3, decay: len * 0.85, gain: 0.3 * p, type: 'lowpass', freq: 260, q: 2, sweep: 0.5, pan, verb: 0.7 });
  hiss(e, { at: t + 0.1, attack: 0.4, decay: len * 0.7, gain: 0.07 * p, type: 'bandpass', freq: 420, q: 3, sweep: 0.55, pan, verb: 0.8 });
  // In fury its echo comes back off the walls, a beat late and lower.
  if (p > 1.2) {
    tone(e, { at: t + 0.9, freq: 30, type: 'sine', attack: 0.4, decay: len, gain: 0.35, glide: 0.7, pan: -pan, verb: 0.9 });
    hiss(e, { at: t + 1, attack: 0.5, decay: len, gain: 0.22, type: 'lowpass', freq: 180, sweep: 0.5, pan: -pan, verb: 1 });
  }
}

// A shock wave of a demon's roar going past: the air knocked out of the room. A driven sub blow dropping through the
// floor, a dark braam under it, and a wall of air rushing by (`k` how hard).
export function shockwave(pan = 0.4, k = 1) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  const drive = e.ctx.createWaveShaper();
  const curve = new Float32Array(512);
  for (let i = 0; i < 512; i++) curve[i] = Math.tanh(((i / 511) * 2 - 1) * 3) / Math.tanh(3);
  drive.curve = curve;
  const low = e.ctx.createBiquadFilter();
  low.type = 'lowpass';
  low.frequency.setValueAtTime(900, t);
  low.frequency.exponentialRampToValueAtTime(160, t + 1.2);
  const g = e.ctx.createGain();
  g.gain.value = 0.8 * k;
  drive.connect(low).connect(g);
  g.connect(outlet(e, 'sfx', pan * 0.5, 0.5));
  tone(e, { at: t, freq: 95, type: 'sine', decay: 1.3, gain: 1, glide: 0.3, verb: 0, dest: drive });
  for (const f of [41, 41.9, 61.5])
    tone(e, { at: t, freq: f, type: 'sawtooth', attack: 0.02, decay: 1.5, gain: 0.22, glide: 0.8, verb: 0, dest: drive });
  hiss(e, { at: t, attack: 0.01, decay: 1.1, gain: 0.5, type: 'lowpass', freq: 1400, sweep: 0.12, verb: 0, dest: drive });
  // The air rushing past him, from the demon's side to the other.
  hiss(e, { at: t + 0.05, attack: 0.08, decay: 0.9, gain: 0.18 * k, type: 'bandpass', freq: 700, q: 0.8, sweep: 0.3, pan: -pan, verb: 0.6 });
}

// A body coming apart as ash: a dry crackle, a breath of it on the air.
export function crumble(k: number, pan = 0) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  for (let i = 0; i < 3 + Math.floor(k * 5); i++)
    hiss(e, { at: t + Math.random() * 0.3, attack: 0.002, decay: 0.03 + Math.random() * 0.05, gain: 0.02 + k * 0.03, type: 'bandpass', freq: 1800 + Math.random() * 3000, q: 6, pan: pan + Math.random() * 0.3 - 0.15, verb: 0.4 });
  hiss(e, { at: t, attack: 0.15, decay: 0.6, gain: 0.03 + k * 0.05, type: 'highpass', freq: 2500, sweep: 0.6, pan, verb: 0.5 });
}

// --- Around him: people, things he uses, what happens now and then ---------------------------------------------

// Someone on the street saying hello as he passes: a rising two-note murmur, lower for a man.
export function greet(pan: number, low: boolean) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  const base = low ? 150 : 230;
  [0, 0.14].forEach((at, i) =>
    hiss(e, { at: t + at, attack: 0.03, decay: 0.12, gain: 0.025, freq: base * (i ? 3.6 : 3) * (0.95 + Math.random() * 0.1), q: 7, sweep: i ? 1.25 : 1.05, pan, verb: 0.25 }),
  );
  tone(e, { freq: base, type: 'triangle', at: t, attack: 0.03, decay: 0.12, gain: 0.012, glide: 1.15, cutoff: 900, pan, verb: 0.2 });
  tone(e, { freq: base * 1.2, type: 'triangle', at: t + 0.14, attack: 0.03, decay: 0.16, gain: 0.012, glide: 1.2, cutoff: 900, pan, verb: 0.2 });
}

// A ship's horn far out at sea: a long low chord, swelling and fading, with a late echo off the shore.
export function horn(pan: number, far = 1) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  for (const [f, g] of [
    [87.31, 0.05],
    [110, 0.035],
    [130.81, 0.02],
  ] as const) {
    tone(e, { freq: f, type: 'sawtooth', at: t, attack: 0.5, decay: 2.6, gain: g * far, cutoff: 420, pan, verb: 0.9 });
    tone(e, { freq: f, type: 'sawtooth', at: t + 1.1, attack: 0.6, decay: 2, gain: g * far * 0.25, cutoff: 300, pan: -pan * 0.5, verb: 1 });
  }
}

// Into a tunnel: the train's roar shut in around it, rising and holding, then opening out again.
export function tunnel(seconds: number) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  hiss(e, { at: t, attack: 0.25, decay: seconds, gain: 0.16, type: 'lowpass', freq: 320, pan: 0, verb: 0.05 });
  hiss(e, { at: t, attack: 0.3, decay: seconds * 0.9, gain: 0.06, type: 'bandpass', freq: 1100, q: 0.8, pan: 0, verb: 0.05 });
  hiss(e, { at: t, attack: 0.05, decay: 0.5, gain: 0.08, type: 'highpass', freq: 1800, sweep: 0.5, pan: 0.3, verb: 0.1 });
}

// A small bird landing on the glass and tapping at it.
export function birdTap(pan: number) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  for (let i = 0; i < 3; i++) hiss(e, { at: t + 0.4 + i * 0.13, decay: 0.025, gain: 0.05, type: 'bandpass', freq: 3800, q: 6, pan, verb: 0.15 });
  tone(e, { freq: pent(14), type: 'sine', at: t, attack: 0.01, decay: 0.08, gain: 0.012, glide: 1.4, pan, verb: 0.3 });
}

// A kicked ball: the thump of the foot, and its bounces dying away.
export function kick(pan: number, power = 1) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  tone(e, { freq: 140, type: 'sine', at: t, decay: 0.09, gain: 0.12 * power, glide: 0.5, pan, verb: 0.1 });
  hiss(e, { at: t, decay: 0.04, gain: 0.08 * power, type: 'lowpass', freq: 900, pan, verb: 0.1 });
  let at = 0.55 * power;
  for (let i = 0; i < 3; i++) {
    tone(e, { freq: 120, type: 'sine', at: t + at, decay: 0.06, gain: 0.07 * power * (1 - i * 0.3), glide: 0.6, pan, verb: 0.1 });
    hiss(e, { at: t + at, decay: 0.03, gain: 0.03 * power * (1 - i * 0.3), type: 'lowpass', freq: 600, pan, verb: 0.05 });
    at += 0.35 * power * (1 - i * 0.3);
  }
}

// The ship's wheel spun by hand: its spokes clacking past, fast and then slower, and the rudder's groan.
export function wheelSpin(pan: number) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  let at = 0;
  for (let i = 0; i < 9; i++) {
    hiss(e, { at: t + at, decay: 0.03, gain: 0.05, type: 'bandpass', freq: 1300, q: 4, pan, verb: 0.15 });
    at += 0.07 + i * 0.025;
  }
  hiss(e, { at: t, attack: 0.15, decay: 0.9, gain: 0.05, freq: 180, q: 14, sweep: 1.4, pan, verb: 0.2 });
}

// A coffee at the counter: the machine's hiss, the pour, the cup set down on its saucer.
export function coffee(pan: number) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  hiss(e, { at: t, attack: 0.1, decay: 1.1, gain: 0.05, type: 'highpass', freq: 3000, pan, verb: 0.15 });
  hiss(e, { at: t + 1, attack: 0.1, decay: 0.8, gain: 0.04, type: 'bandpass', freq: 700, q: 2, sweep: 1.5, pan, verb: 0.1 });
  tone(e, { freq: 2900, type: 'sine', at: t + 1.9, decay: 0.1, gain: 0.03, pan, verb: 0.2 });
  tone(e, { freq: 4100, type: 'sine', at: t + 1.95, decay: 0.07, gain: 0.015, pan, verb: 0.2 });
}

// A sip of hot coffee: a careful slurp, then a swallow.
export function sip() {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  hiss(e, { at: t, attack: 0.05, decay: 0.35, gain: 0.03, type: 'bandpass', freq: 1500, q: 2.5, sweep: 1.6, pan: 0, verb: 0.05 });
  tone(e, { freq: 190, type: 'sine', at: t + 0.55, attack: 0.02, decay: 0.12, gain: 0.025, glide: 0.7, pan: 0, verb: 0.05 });
}

// Sitting down on a sofa (a soft sink and a creak) or getting up.
export function sofa(down: boolean) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  hiss(e, { at: t, attack: 0.05, decay: 0.3, gain: 0.08, type: 'lowpass', freq: down ? 300 : 420, pan: 0, verb: 0.05 });
  hiss(e, { at: t + 0.1, attack: 0.1, decay: 0.25, gain: 0.03, freq: 220, q: 12, sweep: down ? 0.8 : 1.3, pan: 0, verb: 0.1 });
}

// A sleeper waking with a start: a sniff and a short low grunt.
export function wake(pan: number) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  hiss(e, { at: t, attack: 0.02, decay: 0.15, gain: 0.04, type: 'bandpass', freq: 2200, q: 2, sweep: 1.3, pan, verb: 0.1 });
  tone(e, { freq: 130, type: 'triangle', at: t + 0.2, attack: 0.03, decay: 0.2, gain: 0.02, glide: 0.85, cutoff: 700, pan, verb: 0.1 });
}

// Gulls taking off: wingbeats and an alarmed cry.
export function takeoff(pan: number) {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  for (let i = 0; i < 6; i++) hiss(e, { at: t + i * 0.09, decay: 0.05, gain: 0.04 * (1 - i * 0.12), type: 'bandpass', freq: 900, q: 1.5, pan, verb: 0.15 });
  gull(pan);
}
