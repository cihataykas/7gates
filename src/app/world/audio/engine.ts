// The world's sound, all of it made in code with Web Audio: no files. One context, opened on the visitor's first
// click or key (browsers allow sound only after one; the opening's first click is it). Three buses (ambience, music,
// effects) meet in a master that is gently low-passed and saturated, so everything shares one warm, slightly lo-fi
// color, like the pixel pass does for the picture; a shared hall reverb gives it space. Muting is remembered.

const STORAGE_KEY = 'cihataykas.world.sound';

export type Bus = 'amb' | 'music' | 'sfx';

export type Engine = {
  ctx: AudioContext;
  master: GainNode;
  tone: BiquadFilterNode;
  buses: Record<Bus, GainNode>;
  reverb: ConvolverNode;
  verbIn: GainNode;
  // The room the reverb sounds like: how long before it answers, how bright, how much of it.
  room: { pre: DelayNode; damp: BiquadFilterNode; wet: GainNode };
  noise: AudioBuffer;
};

let engine: Engine | null = null;
const listeners = new Set<() => void>();

export const sound = {
  muted: typeof window !== 'undefined' && window.localStorage.getItem(STORAGE_KEY) === 'off',
};

// What the scenes tell the sound each frame: whether the wanderer is light, whether the sage is observed, and what
// the ground under his feet is.
// `pull`: how hard an island is drawing the light in (0..1).
export const soundState = {
  light: false,
  observed: false,
  pull: 0,
  surface: 'grass' as 'grass' | 'stone' | 'wood' | 'carpet' | 'void' | 'snow' | 'sand',
  // In a gate's world: the room he is in and where he stands there (realm px), for sounds that come from a place.
  room: '',
  hero: null as { x: number; y: number } | null,
};

// How a place answers: `wet` how much reverb, `damp` how bright it stays (Hz), `pre` how far the walls are (s).
export type Acoustics = { wet: number; damp: number; pre: number };
export function setRoom(e: Engine, a: Acoustics, seconds = 1.2) {
  glideTo(e.room.wet.gain, a.wet, e, seconds);
  glideTo(e.room.damp.frequency, a.damp, e, seconds);
  glideTo(e.room.pre.delayTime, a.pre, e, seconds);
}

export function getEngine() {
  return engine;
}

// Whether one-shots are worth making right now.
export function live(): Engine | null {
  return engine && !sound.muted && engine.ctx.state !== 'closed' ? engine : null;
}

export function onSoundChange(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function setMuted(muted: boolean) {
  sound.muted = muted;
  window.localStorage.setItem(STORAGE_KEY, muted ? 'off' : 'on');
  if (engine) engine.master.gain.setTargetAtTime(muted ? 0 : 1, engine.ctx.currentTime, 0.08);
  listeners.forEach((fn) => fn());
}

// A soft-clipping curve: the master's gentle saturation.
function saturation(amount: number) {
  const n = 1024;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * amount) / Math.tanh(amount);
  }
  return curve;
}

// A hall: two channels of decaying noise, darker as it fades.
function impulse(ctx: AudioContext, seconds: number) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const k = i / len;
      const white = Math.random() * 2 - 1;
      lp += (white - lp) * (0.9 - k * 0.75);
      d[i] = lp * Math.pow(1 - k, 2.6);
    }
  }
  return buf;
}

// Builds the sound engine ahead of time, while nothing is happening yet (before the name prompt shows): making it is
// heavy (the hall's impulse, the convolver taking it in), and done on the first key or click it stalls that key. Made
// without a gesture the context waits, suspended, and the first gesture only has to resume it.
export function prepareAudio() {
  if (!engine) unlock();
}

// Opens the context (from a user gesture). Safe to call often.
export function unlock() {
  if (typeof window === 'undefined') return null;
  if (engine) {
    if (engine.ctx.state === 'suspended' && document.visibilityState === 'visible') void engine.ctx.resume();
    return engine;
  }
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  const ctx = new Ctx({ latencyHint: 'interactive' });

  const master = ctx.createGain();
  master.gain.value = sound.muted ? 0 : 1;
  const tone = ctx.createBiquadFilter();
  tone.type = 'lowpass';
  tone.frequency.value = 9000;
  tone.Q.value = 0.5;
  const warm = ctx.createWaveShaper();
  warm.curve = saturation(1.6);
  warm.oversample = '2x';
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -16;
  comp.ratio.value = 3;
  comp.attack.value = 0.01;
  comp.release.value = 0.25;
  const out = ctx.createGain();
  out.gain.value = 0.8;
  master.connect(tone).connect(warm).connect(comp).connect(out).connect(ctx.destination);

  const reverb = ctx.createConvolver();
  reverb.buffer = impulse(ctx, 3.2);
  const verbIn = ctx.createGain();
  const verbOut = ctx.createGain();
  verbOut.gain.value = 0.55;
  const pre = ctx.createDelay(0.3);
  pre.delayTime.value = 0.02;
  const damp = ctx.createBiquadFilter();
  damp.type = 'lowpass';
  damp.frequency.value = 9000;
  verbIn.connect(pre).connect(reverb).connect(damp).connect(verbOut).connect(master);

  const buses = {} as Record<Bus, GainNode>;
  (['amb', 'music', 'sfx'] as Bus[]).forEach((b) => {
    const g = ctx.createGain();
    g.gain.value = b === 'amb' ? 0.9 : 1;
    g.connect(master);
    buses[b] = g;
  });

  const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const nd = noise.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

  engine = { ctx, master, tone, buses, reverb, verbIn, noise, room: { pre, damp, wet: verbOut } };
  listeners.forEach((fn) => fn());
  return engine;
}

// --- Building blocks ---------------------------------------------------------------------------------------------

// D major pentatonic: every note the world plays comes from it, so nothing clashes.
const STEPS = [0, 2, 4, 7, 9];
export function pent(degree: number, base = 146.83) {
  const o = Math.floor(degree / 5);
  const s = STEPS[((degree % 5) + 5) % 5];
  return base * Math.pow(2, o + s / 12);
}

// An output for a voice: into a bus, panned, with some of it sent to the hall.
// `dest` (a scene's own gain, say) takes the place of the bus.
export function outlet(e: Engine, bus: Bus, pan = 0, verb = 0.2, dest?: AudioNode) {
  const g = e.ctx.createGain();
  const p = e.ctx.createStereoPanner();
  p.pan.value = Math.max(-1, Math.min(1, pan));
  g.connect(p).connect(dest ?? e.buses[bus]);
  if (verb > 0) {
    const send = e.ctx.createGain();
    send.gain.value = verb;
    g.connect(send).connect(e.verbIn);
  }
  return g;
}

// An attack/decay envelope on a gain param.
export function envelope(param: AudioParam, t: number, peak: number, attack: number, decay: number) {
  param.cancelScheduledValues(t);
  param.setValueAtTime(0.0001, t);
  param.linearRampToValueAtTime(peak, t + attack);
  param.exponentialRampToValueAtTime(0.0001, t + attack + decay);
}

// A plain tone with an envelope.
export function tone(
  e: Engine,
  o: { freq: number; type?: OscillatorType; at?: number; attack?: number; decay: number; gain: number; bus?: Bus; pan?: number; verb?: number; glide?: number; cutoff?: number; dest?: AudioNode },
) {
  const t = o.at ?? e.ctx.currentTime;
  const osc = e.ctx.createOscillator();
  osc.type = o.type ?? 'triangle';
  osc.frequency.setValueAtTime(o.freq, t);
  if (o.glide) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.freq * o.glide), t + (o.attack ?? 0.005) + o.decay);
  const g = e.ctx.createGain();
  envelope(g.gain, t, o.gain, o.attack ?? 0.005, o.decay);
  let node: AudioNode = osc.connect(g);
  if (o.cutoff) {
    const f = e.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = o.cutoff;
    node = node.connect(f);
  }
  node.connect(outlet(e, o.bus ?? 'sfx', o.pan, o.verb ?? 0.2, o.dest));
  osc.start(t);
  osc.stop(t + (o.attack ?? 0.005) + o.decay + 0.05);
}

// A burst of filtered noise with an envelope.
export function hiss(
  e: Engine,
  o: { at?: number; attack?: number; decay: number; gain: number; type?: BiquadFilterType; freq: number; q?: number; sweep?: number; bus?: Bus; pan?: number; verb?: number; dest?: AudioNode },
) {
  const t = o.at ?? e.ctx.currentTime;
  const src = e.ctx.createBufferSource();
  src.buffer = e.noise;
  src.loop = true;
  const f = e.ctx.createBiquadFilter();
  f.type = o.type ?? 'bandpass';
  f.frequency.setValueAtTime(o.freq, t);
  if (o.sweep) f.frequency.exponentialRampToValueAtTime(Math.max(30, o.freq * o.sweep), t + (o.attack ?? 0.005) + o.decay);
  f.Q.value = o.q ?? 1;
  const g = e.ctx.createGain();
  envelope(g.gain, t, o.gain, o.attack ?? 0.005, o.decay);
  src.connect(f).connect(g).connect(outlet(e, o.bus ?? 'sfx', o.pan, o.verb ?? 0.15, o.dest));
  src.start(t, Math.random() * 1.5);
  src.stop(t + (o.attack ?? 0.005) + o.decay + 0.05);
}

// A looping noise source through a filter into a gain that stays: the body of winds, water and waves.
export function noiseBed(e: Engine, type: BiquadFilterType, freq: number, q: number, dest: AudioNode, verb = 0.1) {
  const src = e.ctx.createBufferSource();
  src.buffer = e.noise;
  src.loop = true;
  const filter = e.ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = freq;
  filter.Q.value = q;
  const gain = e.ctx.createGain();
  gain.gain.value = 0;
  const pan = e.ctx.createStereoPanner();
  src.connect(filter).connect(gain).connect(pan);
  pan.connect(dest);
  if (verb > 0) {
    const send = e.ctx.createGain();
    send.gain.value = verb;
    pan.connect(send).connect(e.verbIn);
  }
  src.start(0, Math.random() * 1.5);
  return { src, filter, gain, pan, stop: () => src.stop() };
}

// Ease a param to a value (no ramps that overshoot: an exponential approach).
export function glideTo(param: AudioParam, value: number, e: Engine, seconds = 0.1) {
  param.setTargetAtTime(value, e.ctx.currentTime, seconds / 3);
}
