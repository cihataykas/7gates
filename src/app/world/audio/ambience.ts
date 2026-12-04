import type { RealmId } from '../scene/realm-store';
import { glideTo, hiss, noiseBed, pent, tone, type Engine } from './engine';

// Each realm's ambience: a scene of a few beds (wind, water, waves) and voices that come and go, under a quiet pad,
// all in the one pentatonic scale. A scene plays into its own gain, so realms crossfade as the visitor crosses.

// `room` and `hero`: where he is in a gate's world (realm px), for the sounds that come from a place.
export type Frame = { t: number; dt: number; wind: number; observed: number; room: string; hero: { x: number; y: number } | null };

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

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

// A part of a scene heard as if from somewhere: its own level and brightness (a wall between, a door, distance).
function zone(e: Engine, dest: AudioNode) {
  const input = e.ctx.createGain();
  const filter = e.ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 18000;
  input.connect(filter).connect(dest);
  return {
    input,
    set: (gain: number, cutoff: number, seconds = 0.4) => {
      glideTo(input.gain, gain, e, seconds);
      glideTo(filter.frequency, cutoff, e, seconds);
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

// --- The worlds behind the gates ---------------------------------------------------------------------------------

// A storm at sea: driving rain, the sea's roar swelling and breaking, timbers groaning (the thunder comes with the
// lightning, from the world itself).
function storm(e: Engine, dest: AudioNode) {
  // The rain: a hard hiss of it all around, its body on the water and the deck, and gusts of it lashing.
  const rain = noiseBed(e, 'highpass', 1500, 0.4, dest, 0.25);
  const body = noiseBed(e, 'bandpass', 900, 0.6, dest, 0.3);
  const lash = noiseBed(e, 'bandpass', 3200, 0.9, dest, 0.2);
  const roar = noiseBed(e, 'lowpass', 380, 0.5, dest, 0.25);
  const creak = every(() => rnd(3, 7));
  // Drops drumming on the deck and the rail close by.
  const drop = every(() => rnd(0.008, 0.05));
  return {
    tick: (f: Frame) => {
      const swell = Math.pow(0.5 + 0.5 * Math.sin(f.t * ((Math.PI * 2) / 6.5)), 2);
      const gust = Math.pow(0.5 + 0.5 * Math.sin(f.t * 0.31) * Math.sin(f.t * 0.17 + 1), 1.5);
      glideTo(rain.gain.gain, 0.16 + 0.06 * gust, e, 0.3);
      glideTo(body.gain.gain, 0.1 + 0.05 * gust, e, 0.3);
      glideTo(lash.gain.gain, 0.02 + 0.1 * gust * (0.6 + 0.4 * Math.sin(f.t * 5.3)), e, 0.12);
      glideTo(lash.pan.pan, 0.6 * Math.sin(f.t * 0.23), e, 0.8);
      drop(f.t, () => hiss(e, { decay: rnd(0.008, 0.025), gain: rnd(0.02, 0.07), freq: rnd(1800, 5200), q: rnd(2, 5), pan: rnd(-0.9, 0.9), verb: 0.15, dest }));
      glideTo(roar.gain.gain, 0.06 + 0.16 * swell, e, 0.3);
      glideTo(roar.pan.pan, 0.5 * Math.sin(f.t * 0.2), e, 1);
      creak(f.t, () => hiss(e, { attack: 0.2, decay: 0.5, gain: 0.04, freq: rnd(150, 230), sweep: rnd(1.2, 1.6), q: 16, pan: rnd(-0.6, 0.6), verb: 0.2, dest }));
    },
    stop: () => {
      rain.stop();
      body.stop();
      lash.stop();
      roar.stop();
    },
  };
}

// Low and steady under a world: a rumble, a hum, the noise of a city or a train's wheels.
function rumble(e: Engine, dest: AudioNode, freq: number, level: number) {
  const bed = noiseBed(e, 'lowpass', freq, 0.7, dest, 0.15);
  return {
    tick: (f: Frame) => glideTo(bed.gain.gain, level * (0.85 + 0.15 * Math.sin(f.t * 0.4)), e, 0.5),
    stop: () => bed.stop(),
  };
}

// Molten rock: slow fat bubbles bursting, and a breath far below.
function lava(e: Engine, dest: AudioNode) {
  const pop = every(() => rnd(0.3, 1.4));
  const groan = every(() => rnd(6, 12));
  return (f: Frame) => {
    pop(f.t, () => tone(e, { freq: rnd(60, 140), type: 'sine', decay: rnd(0.1, 0.25), gain: rnd(0.02, 0.05), glide: 1.8, pan: rnd(-0.7, 0.7), verb: 0.4, dest }));
    groan(f.t, () => tone(e, { freq: rnd(38, 52), type: 'sawtooth', attack: 1.2, decay: 2.5, gain: 0.02, glide: 0.8, cutoff: 200, pan: rnd(-0.4, 0.4), verb: 0.7, dest }));
  };
}

// Voices without words in a crowd (the street, the café): little murmurs coming and going.
function murmur(e: Engine, dest: AudioNode, busy: number) {
  const talk = every(() => rnd(0.15, 0.6) / busy);
  const cup = every(() => rnd(2, 6));
  return (f: Frame) => {
    talk(f.t, () => {
      const t = e.ctx.currentTime;
      const base = rnd(160, 320);
      const pan = rnd(-0.8, 0.8);
      for (let i = 0; i < 3; i++)
        hiss(e, { at: t + i * rnd(0.08, 0.16), attack: 0.03, decay: 0.09, gain: 0.006, freq: base * rnd(2.5, 4), q: 6, sweep: rnd(0.8, 1.2), pan, verb: 0.3, dest });
    });
    cup(f.t, () => tone(e, { freq: rnd(2400, 3600), type: 'sine', decay: 0.12, gain: 0.006, pan: rnd(-0.6, 0.6), verb: 0.3, dest }));
  };
}

// Monkeys somewhere up in the canopy.
function monkeys(e: Engine, dest: AudioNode) {
  const when = every(() => rnd(6, 14));
  return (f: Frame) =>
    when(f.t, () => {
      const t = e.ctx.currentTime;
      const pan = rnd(-0.9, 0.9);
      const n = 3 + Math.floor(Math.random() * 4);
      for (let i = 0; i < n; i++)
        tone(e, { freq: rnd(700, 1100), type: 'square', at: t + i * 0.13, attack: 0.01, decay: 0.08, gain: 0.004, glide: 1.5, cutoff: 1800, pan, verb: 0.6, dest });
    });
}

// The rails under the carriage: two knocks every length of rail, and the steady roll between.
function rails(e: Engine, dest: AudioNode) {
  const knock = every(() => 1.15);
  const whistle = every(() => rnd(25, 45));
  return (f: Frame) => {
    knock(f.t, () => {
      const t = e.ctx.currentTime;
      for (const at of [0, 0.16, 0.58, 0.74])
        hiss(e, { at: t + at, decay: 0.06, gain: 0.05, type: 'lowpass', freq: 260, pan: at < 0.4 ? -0.2 : 0.2, verb: 0.1, dest });
    });
    whistle(f.t, () => {
      const t = e.ctx.currentTime;
      [pent(7), pent(9)].forEach((freq) => tone(e, { freq, type: 'triangle', at: t, attack: 0.15, decay: 1.6, gain: 0.012, cutoff: 1800, pan: -0.5, verb: 0.8, dest }));
    });
  };
}

// The locomotive somewhere ahead, faint through the carriages: its steady chuff, now and then a breath of steam.
function locomotive(e: Engine, dest: AudioNode) {
  const beat = 0.36;
  let next = -1;
  let n = 0;
  const steam = every(() => rnd(9, 16));
  return (f: Frame) => {
    if (next < 0) next = f.t;
    if (f.t >= next) {
      next += beat;
      n++;
      const strong = n % 2 === 0;
      hiss(e, { attack: 0.01, decay: 0.16, gain: strong ? 0.03 : 0.018, type: 'bandpass', freq: strong ? 700 : 900, q: 1.2, sweep: 0.6, pan: -0.55, verb: 0.3, dest });
      hiss(e, { attack: 0.01, decay: 0.2, gain: strong ? 0.04 : 0.025, type: 'lowpass', freq: 220, pan: -0.5, verb: 0.2, dest });
    }
    steam(f.t, () => hiss(e, { attack: 0.3, decay: 1.4, gain: 0.02, type: 'highpass', freq: 2600, pan: -0.6, verb: 0.5, dest }));
  };
}

// The café's own small sounds: spoons on saucers, a cup set down, the machine hissing now and then.
function cafeClinks(e: Engine, dest: AudioNode) {
  const spoon = every(() => rnd(1.2, 3.5));
  const steam = every(() => rnd(10, 20));
  return (f: Frame) => {
    spoon(f.t, () => {
      const t = e.ctx.currentTime;
      const pan = rnd(-0.7, 0.7);
      for (let i = 0; i < 2 + Math.floor(Math.random() * 3); i++)
        tone(e, { freq: rnd(3200, 4600), type: 'sine', at: t + i * rnd(0.09, 0.15), decay: 0.07, gain: 0.008, pan, verb: 0.15, dest });
    });
    steam(f.t, () => hiss(e, { attack: 0.2, decay: 1.6, gain: 0.025, type: 'highpass', freq: 3400, pan: 0.4, verb: 0.1, dest }));
  };
}

// The lava's surface close by: a steady seething, a spit now and then.
function lavaHiss(e: Engine, dest: AudioNode) {
  const bed = noiseBed(e, 'bandpass', 1400, 0.4, dest, 0.1);
  const spit = every(() => rnd(1.5, 4));
  return {
    tick: (f: Frame) => {
      glideTo(bed.gain.gain, 0.03 * (0.8 + 0.2 * Math.sin(f.t * 0.7)), e, 0.4);
      spit(f.t, () => hiss(e, { decay: rnd(0.15, 0.3), gain: 0.03, type: 'bandpass', freq: rnd(2200, 3600), q: 3, sweep: 0.5, pan: rnd(-0.8, 0.8), verb: 0.4, dest }));
    },
    stop: () => bed.stop(),
  };
}

// Waves slapping the hull below the rail, each with its spray, in time with the swell.
function hullWaves(e: Engine, dest: AudioNode) {
  const slap = every(() => rnd(1.4, 3.2));
  return (f: Frame) =>
    slap(f.t, () => {
      const t = e.ctx.currentTime;
      hiss(e, { at: t, attack: 0.02, decay: 0.5, gain: 0.09, type: 'lowpass', freq: 420, pan: 0, verb: 0.2, dest });
      hiss(e, { at: t + 0.05, attack: 0.05, decay: 0.9, gain: 0.05, type: 'highpass', freq: 2200, sweep: 0.6, pan: 0, verb: 0.3, dest });
    });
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
    case 'storm':
      return compose(e, (d) => {
        // The sea breaking against the hull: loudest at the rails (the deck's edges), from that side.
        const sea = zone(e, d);
        const panner = e.ctx.createStereoPanner();
        panner.connect(sea.input);
        return [
          storm(e, d),
          (f: Frame) => {
            const x = f.hero?.x ?? 840;
            const left = clamp01((420 - x) / 360);
            const right = clamp01((x - 1260) / 360);
            const aft = f.hero ? clamp01((f.hero.y - 760) / 160) * 0.5 : 0;
            sea.set(0.35 + Math.max(left, right, aft) * 1.2, 1200 + Math.max(left, right, aft) * 4000, 0.5);
            glideTo(panner.pan, right - left, e, 0.6);
          },
          hullWaves(e, panner),
          wind(e, d, 1.8),
          withPad(e, d, [73.42, 110], 0.01),
        ];
      });
    case 'summit':
      return compose(e, (d) => [wind(e, d, 1.5), bells(e, d), withPad(e, d, [146.83, 220, 329.63], 0.01)]);
    case 'underworld':
      return compose(e, (d) => {
        // The lava runs along the back of the cavern: louder and brighter as he comes up to its edge.
        const fire = zone(e, d);
        return [
          rumble(e, d, 90, 0.09),
          (f: Frame) => {
            const near = f.hero ? clamp01(1 - (f.hero.y - 610) / 320) : 0.4;
            fire.set(0.45 + near * 1.1, 900 + near * 5000, 0.5);
          },
          lava(e, fire.input),
          lavaHiss(e, fire.input),
          reversed(e, d),
          withPad(e, d, [55, 82.41], 0.014),
        ];
      });
    case 'city':
      return compose(e, (d) => {
        const street = zone(e, d);
        const cafe = zone(e, d);
        return [
          rumble(e, street.input, 260, 0.03),
          murmur(e, street.input, 0.6),
          birds(e, street.input),
          // Inside, the street goes dull and far behind the glass; outside, the café is heard from its open door.
          (f: Frame) => {
            const inside = f.room === 'cafe';
            street.set(inside ? 0.45 : 1, inside ? 520 : 18000, 0.6);
            const door = f.hero ? clamp01(1 - Math.hypot(f.hero.x - 1360, (f.hero.y - 672) * 1.6) / 520) : 0;
            cafe.set(inside ? 1 : 0.08 + door * 0.9, inside ? 18000 : 900 + door * 3500, 0.5);
          },
          murmur(e, cafe.input, 1.4),
          cafeClinks(e, cafe.input),
          withPad(e, d, [123.47, 185, 293.66], 0.01),
        ];
      });
    case 'forest':
      return compose(e, (d) => [wind(e, d, 0.5), birds(e, d), birds(e, d), monkeys(e, d), withPad(e, d, [110, 164.81, 246.94], 0.012)]);
    case 'beach':
      // The waves on the sand and the gulls are the world's own (they sound as they happen); here only the sea far out.
      return compose(e, (d) => [rumble(e, d, 220, 0.025), wind(e, d, 0.3), withPad(e, d, [146.83, 220, 369.99], 0.012)]);
    case 'train':
      return compose(e, (d) => [rumble(e, d, 160, 0.07), rails(e, d), locomotive(e, d), withPad(e, d, [98, 146.83, 220], 0.012)]);
  }
}

