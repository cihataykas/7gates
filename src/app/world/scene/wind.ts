// One wind for the whole world. It always blows the same way (toward +x on screen), with slow swells and a gust
// every so often; the clouds, the cloud sea, the tree, the grass, his scarf and the dust he kicks up all read it,
// so a gust passes through everything at once.
//
// `strength` is about 0.6 in a lull and up to ~1.8 at the peak of a gust (averaging near 1). `travel` is its integral
// (how far the air has moved): anything that drifts with the wind moves by `travel`, so a gust speeds it up without
// a jump. The uniforms are shared objects: every material that holds them sees the new values at once.

export const wind = { strength: 1, travel: 0, time: 0 };

export const windUniforms = {
  uWind: { value: 1 },
  uWindTravel: { value: 0 },
  uWindTime: { value: 0 },
};

const hash = (n: number) => {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
};
// Smooth 1D value noise in -1..1.
const noise = (x: number) => {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return (hash(i) * (1 - u) + hash(i + 1) * u) * 2 - 1;
};

export function stepWind(delta: number) {
  const dt = Math.min(delta, 0.1);
  wind.time += dt;
  const t = wind.time;
  const swell = 0.82 + 0.22 * noise(t * 0.07);
  // Gusts: the noise's peaks only, sharpened, so most of the time it is a breeze and now and then the air surges.
  const gust = Math.pow(Math.max(0, noise(t * 0.13 + 7.3)), 2.2) * 1.1;
  wind.strength = swell + gust;
  wind.travel += wind.strength * dt;
  windUniforms.uWind.value = wind.strength;
  windUniforms.uWindTravel.value = wind.travel;
  windUniforms.uWindTime.value = t;
}
