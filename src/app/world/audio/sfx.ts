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

// Ignition: the sun's birth, deep and cosmic, its weight low but with some warmth above it. A sub-bass swell rises
// out of the silence and blooms; an open chord (D, A, D, F#, A) opens slowly under a filter that keeps it warm, its pairs of voices drifting against each other; a saturated growl carries the weight on small
// speakers; and a slow pressure breath washes out from it into the hall and fades over several seconds.
export function ignite() {
  const e = live();
  if (!e) return;
  const t = e.ctx.currentTime;
  const low = e.ctx.createBiquadFilter();
  low.type = 'lowpass';
  low.Q.value = 0.6;
  low.frequency.setValueAtTime(180, t);
  low.frequency.exponentialRampToValueAtTime(1900, t + 0.6);
  low.frequency.exponentialRampToValueAtTime(650, t + 6);
  const level = e.ctx.createGain();
  level.gain.value = 0.6;
  low.connect(level).connect(e.buses.music);
  const send = e.ctx.createGain();
  send.gain.value = 0.7;
  level.connect(send).connect(e.verbIn);
  const into = (pan = 0) => {
    const pn = e.ctx.createStereoPanner();
    pn.pan.value = pan;
    pn.connect(low);
    return pn;
  };
  // The swell: a sub rising out of nothing and settling.
  const sub = e.ctx.createOscillator();
  sub.type = 'sine';
  sub.frequency.setValueAtTime(30, t);
  sub.frequency.exponentialRampToValueAtTime(55, t + 0.5);
  sub.frequency.exponentialRampToValueAtTime(36.71, t + 5);
  const sg = e.ctx.createGain();
  sg.gain.setValueAtTime(0.0001, t);
  sg.gain.exponentialRampToValueAtTime(0.55, t + 0.35);
  sg.gain.setTargetAtTime(0.0001, t + 1.5, 1.6);
  sub.connect(sg).connect(into());
  sub.start(t);
  sub.stop(t + 9);
  // The chord, opening slowly, its voices drifting against each other.
  const cg = e.ctx.createGain();
  cg.gain.setValueAtTime(0.0001, t);
  cg.gain.exponentialRampToValueAtTime(0.18, t + 0.9);
  cg.gain.setTargetAtTime(0.1, t + 1.2, 1);
  cg.gain.setTargetAtTime(0.0001, t + 4, 1.8);
  cg.connect(into());
  [73.42, 110, 146.83, 185, 220].forEach((freq, i) => {
    for (const d of [-9, 9]) {
      const o = e.ctx.createOscillator();
      o.type = i === 0 ? 'triangle' : 'sawtooth';
      o.frequency.value = freq;
      o.detune.setValueAtTime(d * 2, t);
      o.detune.linearRampToValueAtTime(d * 0.4, t + 4);
      o.connect(cg);
      o.start(t);
      o.stop(t + 11);
    }
  });
  // A warm glow above it, still in the middle of the range.
  tone(e, { at: t + 0.25, freq: pent(10), type: 'triangle', attack: 0.4, decay: 3.5, gain: 0.05, bus: 'music', verb: 0.8, cutoff: 1400 });
  tone(e, { at: t + 0.4, freq: pent(12), type: 'sine', attack: 0.5, decay: 3, gain: 0.035, bus: 'music', verb: 0.8 });
  // The growl, for small speakers.
  const growl = e.ctx.createOscillator();
  growl.type = 'sawtooth';
  growl.frequency.setValueAtTime(55, t);
  growl.frequency.exponentialRampToValueAtTime(36.71, t + 4);
  const drive = e.ctx.createWaveShaper();
  const curve = new Float32Array(512);
  for (let i = 0; i < 512; i++) curve[i] = Math.tanh(((i / 511) * 2 - 1) * 2.5);
  drive.curve = curve;
  const gg = e.ctx.createGain();
  gg.gain.setValueAtTime(0.0001, t);
  gg.gain.exponentialRampToValueAtTime(0.2, t + 0.3);
  gg.gain.setTargetAtTime(0.0001, t + 1, 1.4);
  growl.connect(drive).connect(gg).connect(into());
  growl.start(t);
  growl.stop(t + 8);
  // The breath washing out: low noise swelling and ebbing, wide.
  for (const pan of [-0.6, 0.6]) {
    hiss(e, { at: t + 0.1, attack: 0.6, decay: 3.5, gain: 0.2, type: 'lowpass', freq: 520, sweep: 0.5, verb: 0, dest: into(pan) });
  }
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
