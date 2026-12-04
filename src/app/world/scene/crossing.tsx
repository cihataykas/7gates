'use client';

import { useFrame, useThree } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { crossingProgress, useRealm } from './realm-store';

const vertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// Going out, light (or the void behind the moon gate) bursts from one point with ragged rays until it covers the
// screen. Coming in, it breaks up cell by cell, so the new realm shows through as it builds itself. 'black' is for a
// realm that has already gone dark by itself: it covers at once, with nothing to see, and clears the same way.
const fragmentShader = /* glsl */ `
uniform vec2 uFrom;
uniform vec2 uAspect;
uniform float uK;
uniform float uIn;
uniform float uVoid;
uniform float uBlack;
uniform float uTime;
varying vec2 vUv;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

void main() {
  vec2 d = (vUv - uFrom) * uAspect;
  float r = length(d);
  float a = atan(d.y, d.x);
  vec3 light = mix(vec3(1.0, 0.97, 0.88), vec3(1.0, 0.78, 0.36), smoothstep(0.0, 1.4, r));
  vec3 dark = mix(vec3(0.0), vec3(0.13, 0.06, 0.25), smoothstep(0.2, 1.6, r) * 0.6);
  vec3 col = mix(light, dark, uVoid);
  float alpha;
  if (uBlack > 0.5 && uIn < 0.5) {
    alpha = 1.0;
  } else if (uIn < 0.5) {
    // Rays run ahead of the disc; the disc swallows them as it grows.
    float k = pow(uK, 1.5);
    float rays = pow(abs(sin(a * 7.0 + uTime * 0.7)) * abs(sin(a * 11.0 - uTime * 0.4)), 3.0);
    float edge = k * 1.9 + rays * k * 0.5 + (hash(vec2(floor(a * 40.0), 1.0)) - 0.5) * 0.04 * k;
    alpha = step(r, edge);
    // A rim brighter than the inside.
    col = mix(col, uVoid > 0.5 ? vec3(0.55, 0.35, 0.95) : vec3(1.0, 1.0, 0.95), smoothstep(edge - 0.05, edge, r) * alpha);
  } else {
    // Cells drop out from the edges inward, the last ones near where the realm's light comes down.
    vec2 cell = floor(vUv * uAspect * 60.0);
    float n = hash(cell) * 0.55 + smoothstep(0.0, 1.3, r) * 0.45;
    alpha = step(uK * 1.05, 1.0 - n);
  }
  if (alpha < 0.5) discard;
  gl_FragColor = vec4(col * (1.0 - uBlack), 1.0);
}
`;

// Drives realm crossings: draws the cover and tells the store when the screen is covered and when it is clear.
export default function Crossing() {
  const size = useThree((s) => s.size);
  const mesh = useRef<THREE.Mesh>(null);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms: {
          uFrom: { value: new THREE.Vector2(0.5, 0.5) },
          uAspect: { value: new THREE.Vector2(1, 1) },
          uK: { value: 0 },
          uIn: { value: 0 },
          uVoid: { value: 0 },
          uBlack: { value: 0 },
          uTime: { value: 0 },
        },
        depthTest: false,
        depthWrite: false,
        transparent: true,
      }),
    [],
  );

  useFrame((state) => {
    const { crossing, advance } = useRealm.getState();
    // Seamless crossings draw nothing: the pixel pipeline hands one realm to the next.
    const covered = !!crossing && crossing.tone !== 'seamless';
    if (mesh.current) mesh.current.visible = covered;
    if (!crossing || !covered) return;
    const { k } = crossingProgress(crossing);
    const u = material.uniforms;
    u.uK.value = k;
    u.uIn.value = crossing.phase === 'in' ? 1 : 0;
    u.uVoid.value = crossing.tone === 'void' ? 1 : 0;
    u.uBlack.value = crossing.tone === 'black' ? 1 : 0;
    u.uTime.value = state.clock.elapsedTime;
    u.uFrom.value.set(0.5 + crossing.from.x / size.width, 0.5 + crossing.from.y / size.height);
    u.uAspect.value.set(size.width / size.height, 1);
    // Already dark: nothing to cover, go straight through.
    if (k >= 1 || (crossing.tone === 'black' && crossing.phase === 'out')) advance();
  });

  return (
    <mesh ref={mesh} material={material} renderOrder={1000} frustumCulled={false} visible={false}>
      <planeGeometry args={[2, 2]} />
    </mesh>
  );
}
