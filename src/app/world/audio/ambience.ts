import type { RealmId } from '../scene/realm-store';
import { glideTo, hiss, noiseBed, pent, tone, type Engine } from './engine';

// Each realm's ambience: a scene of a few beds (wind, water, waves) and voices that come and go, under a quiet pad,
// all in the one pentatonic scale. A scene plays into its own gain, so realms crossfade as the visitor crosses.

export type Frame = { t: number; dt: number; wind: number; observed: number };

export type Scene = {
  gain: GainNode;
  tick: (f: Frame) => void;
  stop: () => void;
};

// A quiet, slowly breathing pad: each note a detuned pair of soft oscillators under a low filter.
function pad(e: Engine, dest: AudioNode, notes: number[], level = 0.016, cutoff = 900) {
  const filter = e.ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = cutoff;
  const gain = e.ctx.createGain();
  gain.gain.value = level;
  filter.connect(gain).connect(dest);
  const send = e.ctx.createGain();
  send.gain.value = 0.5;
  gain.connect(send).connect(e.verbIn);
  const oscs = notes.flatMap((f) =>
    [-5, 5].map((d) => {
      const o = e.ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = f;
      o.detune.value = d;
      o.connect(filter);
      o.start();
      return o;
    }),
  );
  return {
    breathe: (t: number) => glideTo(filter.frequency, cutoff * (0.8 + 0.25 * Math.sin(t * 0.13)), e, 1),
    stop: () => oscs.forEach((o) => o.stop()),
  };
}

// Something that happens now and then: `every` gives the next wait in seconds.
function every(wait: () => number) {
  let next = -1;
  return (t: number, fire: () => void) => {
    if (next < 0) next = t + wait() * Math.random();
    if (t >= next) {
      fire();
      next = t + wait();
    }
  };
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];

function scene(e: Engine, build: (dest: GainNode) => { tick?: (f: Frame) => void; stop: () => void }): Scene {
  const gain = e.ctx.createGain();
  gain.gain.value = 0;
  gain.connect(e.buses.amb);
  const s = build(gain);
  return {
    gain,
    tick: (f) => s.tick?.(f),
    stop: () => {
      s.stop();
      gain.disconnect();
    },
  };
}

// --- The pieces --------------------------------------------------------------------------------------------------

function wind(e: Engine, dest: AudioNode, base: number) {
  const bed = noiseBed(e, 'bandpass', 500, 0.6, dest, 0.15);
  const high = noiseBed(e, 'highpass', 3000, 0.5, dest, 0.1);
  return {
    tick: (f: Frame) => {
      const w = base * (0.55 + f.wind * 0.9) * (0.85 + 0.15 * Math.sin(f.t * 0.37) * Math.sin(f.t * 0.23));
      glideTo(bed.gain.gain, w * 0.035, e, 0.6);
      glideTo(bed.filter.frequency, 320 + f.wind * 520 + 80 * Math.sin(f.t * 0.3), e, 0.6);
      glideTo(high.gain.gain, w * f.wind * 0.004, e, 0.6);
      glideTo(bed.pan.pan, 0.4 * Math.sin(f.t * 0.11), e, 1);
    },
    stop: () => {
      bed.stop();
      high.stop();
    },
  };
}

function birds(e: Engine, dest: AudioNode) {
  const when = every(() => rnd(3, 9));
  return (f: Frame) =>
    when(f.t, () => {
      const t = e.ctx.currentTime;
      const base = rnd(2200, 3400);
      const pan = rnd(-0.8, 0.8);
      const n = 2 + Math.floor(Math.random() * 3);
      for (let i = 0; i < n; i++) {
        tone(e, { freq: base * rnd(0.9, 1.15), type: 'sine', at: t + i * rnd(0.08, 0.14), decay: 0.07, gain: 0.012, glide: rnd(1.2, 1.5), pan, verb: 0.4, dest });
      }
    });
}

function water(e: Engine, dest: AudioNode) {
  const bed = noiseBed(e, 'bandpass', 2400, 0.5, dest, 0.2);
  const drop = every(() => rnd(0.12, 0.5));
  return {
    tick: (f: Frame) => {
      glideTo(bed.gain.gain, 0.035 + 0.012 * Math.random(), e, 0.08);
      drop(f.t, () => tone(e, { freq: rnd(900, 2200), type: 'sine', decay: 0.06, gain: rnd(0.008, 0.022), glide: 0.55, pan: rnd(-0.5, 0.5), verb: 0.35, dest }));
    },
    stop: () => bed.stop(),
  };
}

function chimes(e: Engine, dest: AudioNode) {
  const when = every(() => rnd(1.2, 4));
  return (f: Frame) =>
    when(f.t, () => {
      const t = e.ctx.currentTime;
      const n = 1 + Math.floor(Math.random() * 3);
      for (let i = 0; i < n; i++) {
        const freq = pent(12 + Math.floor(Math.random() * 6));
        const at = t + i * rnd(0.15, 0.4);
        const pan = rnd(-0.7, 0.7);
        tone(e, { freq, type: 'sine', at, decay: 2.2, gain: 0.016, pan, verb: 0.5, dest });
        tone(e, { freq: freq * 2.76, type: 'sine', at, decay: 0.8, gain: 0.006, pan, verb: 0.5, dest });
      }
    });
}

function waves(e: Engine, dest: AudioNode) {
  const a = noiseBed(e, 'lowpass', 520, 0.4, dest, 0.15);
  const b = noiseBed(e, 'lowpass', 900, 0.4, dest, 0.15);
  const creak = every(() => rnd(6, 14));
  return {
    tick: (f: Frame) => {
      const swell = (p: number, off: number) => Math.pow(0.5 + 0.5 * Math.sin((f.t + off) * ((Math.PI * 2) / p)), 2);
      glideTo(a.gain.gain, 0.02 + 0.1 * swell(7, 0), e, 0.3);
      glideTo(b.gain.gain, 0.01 + 0.05 * swell(11, 3), e, 0.3);
      glideTo(a.pan.pan, -0.3, e, 1);
      glideTo(b.pan.pan, 0.35, e, 1);
      creak(f.t, () => hiss(e, { attack: 0.15, decay: 0.35, gain: 0.03, freq: rnd(180, 260), sweep: rnd(1.2, 1.5), q: 14, pan: rnd(-0.6, 0.6), verb: 0.2, dest }));
    },
    stop: () => {
      a.stop();
      b.stop();
    },
  };
}

// A low hum of lanterns.
function lanterns(e: Engine, dest: AudioNode, level = 0.008) {
  const oscs = [110, 165, 220.5].map((f, i) => {
    const o = e.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = f;
    const g = e.ctx.createGain();
    g.gain.value = level / (i + 1);
    o.connect(g).connect(dest);
    o.start();
    return o;
  });
  return { stop: () => oscs.forEach((o) => o.stop()) };
}

function bells(e: Engine, dest: AudioNode) {
  const when = every(() => rnd(7, 13));
  return (f: Frame) =>
    when(f.t, () => {
      const freq = pick([pent(5), pent(7), pent(10)]);
      tone(e, { freq, type: 'sine', decay: 3.5, gain: 0.03, verb: 0.7, dest });
      tone(e, { freq: freq * 2.4, type: 'sine', decay: 1.4, gain: 0.008, verb: 0.7, dest });
    });
}

// The moon gate: notes that swell up slowly and stop short, as if played backwards.
function reversed(e: Engine, dest: AudioNode) {
  const when = every(() => rnd(4, 8));
  return (f: Frame) =>
    when(f.t, () => {
      const t = e.ctx.currentTime;
      const freq = pent(pick([5, 7, 9, 10, 12]));
      const o = e.ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = freq;
      const flt = e.ctx.createBiquadFilter();
      flt.type = 'lowpass';
      flt.frequency.setValueAtTime(300, t);
      flt.frequency.exponentialRampToValueAtTime(2400, t + 2.6);
      const g = e.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.045, t + 2.6);
      g.gain.linearRampToValueAtTime(0, t + 2.7);
      o.connect(flt).connect(g).connect(dest);
      const send = e.ctx.createGain();
      send.gain.value = 0.6;
      g.connect(send).connect(e.verbIn);
      o.start(t);
      o.stop(t + 2.8);
    });
}

// The quantum world: one slow tune played twice at once, the second copy a little out of tune and out of step, as if
// in two states; observing the sage (`observed` 0..1) collapses them into one, clear voice. Tiny grains of sound
// glitter around it, and a deep, open fifth holds underneath.
function superposition(e: Engine, dest: AudioNode) {
  const TUNE = [5, 7, 9, 12, 10, 9, 7, 4];
  let i = 0;
  const beat = every(() => 0.78);
  const grain = every(() => rnd(0.06, 0.3));
  const drone = pad(e, dest, [73.42, 110], 0.02, 500);
  const air = noiseBed(e, 'lowpass', 320, 0.5, dest, 0.3);
  air.gain.gain.value = 0.02;
  return {
    tick: (f: Frame) => {
      drone.breathe(f.t);
      beat(f.t, () => {
        const deg = TUNE[i % TUNE.length];
        i++;
        const t = e.ctx.currentTime;
        const o = f.observed;
        tone(e, { freq: pent(deg), type: 'triangle', at: t, attack: 0.02, decay: 1.4, gain: 0.03 + o * 0.015, pan: -0.25 * (1 - o), verb: 0.6, cutoff: 2000 + o * 1500, dest });
        if (o < 0.98) {
          // The other state: a quarter-tone off, a little late, and now and then a different note altogether.
          const other = Math.random() < 0.3 ? TUNE[(i + 3) % TUNE.length] : deg;
          tone(e, { freq: pent(other) * Math.pow(2, 45 / 1200), type: 'sine', at: t + 0.11, attack: 0.03, decay: 1.4, gain: 0.03 * (1 - o), pan: 0.3, verb: 0.7, dest });
        }
      });
      grain(f.t, () => tone(e, { freq: pent(15 + Math.floor(Math.random() * 6)), type: 'sine', decay: rnd(0.03, 0.09), gain: 0.006 + 0.004 * (1 - f.observed), pan: rnd(-1, 1), verb: 0.8, dest }));
    },
    stop: () => {
      drone.stop();
      air.stop();
    },
  };
}

// --- Scenes ------------------------------------------------------------------------------------------------------

type Piece = { tick?: (f: Frame) => void; stop?: () => void } | ((f: Frame) => void);

function compose(e: Engine, make: (dest: GainNode) => Piece[]) {
  return scene(e, (dest) => {
    const parts = make(dest);
    return {
      tick: (f) => parts.forEach((p) => (typeof p === 'function' ? p(f) : p.tick?.(f))),
      stop: () => parts.forEach((p) => typeof p !== 'function' && p.stop?.()),
    };
  });
}

function withPad(e: Engine, dest: AudioNode, notes: number[], level?: number) {
  const p = pad(e, dest, notes, level);
  return { tick: (f: Frame) => p.breathe(f.t), stop: p.stop };
}

export function makeScene(e: Engine, realm: RealmId): Scene {
  switch (realm) {
    case 'world':
      return compose(e, (d) => [wind(e, d, 1), birds(e, d), withPad(e, d, [146.83, 220, 329.63])]);
    case 'fountain':
      return compose(e, (d) => [water(e, d), wind(e, d, 0.35), withPad(e, d, [110, 164.81, 246.94])]);
    case 'terrace':
      return compose(e, (d) => [chimes(e, d), wind(e, d, 0.6), withPad(e, d, [123.47, 185, 293.66])]);
    case 'pier':
      return compose(e, (d) => [waves(e, d), lanterns(e, d), wind(e, d, 0.4), withPad(e, d, [98, 146.83, 220], 0.012)]);
    case 'meadow':
    case 'glade':
      return compose(e, (d) => [wind(e, d, 0.7), birds(e, d), withPad(e, d, [146.83, 220, 369.99])]);
    case 'court':
    case 'shrine':
      return compose(e, (d) => [lanterns(e, d, 0.012), bells(e, d), wind(e, d, 0.3), withPad(e, d, [110, 164.81, 220], 0.012)]);
    case 'moongate':
      return compose(e, (d) => [reversed(e, d), wind(e, d, 0.25), withPad(e, d, [73.42, 110, 164.81], 0.014)]);
    case 'quantum':
      return compose(e, (d) => [superposition(e, d)]);
  }
}

