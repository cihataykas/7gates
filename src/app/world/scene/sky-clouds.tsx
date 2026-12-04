'use client';

import { useTexture } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import type * as THREE from 'three';
import { spriteMaterial } from './materials';
import { SKY_CLOUDS } from './sky-clouds.generated';
import { wind } from './wind';

// The small clouds of the sky painting (lifted off it, see tools/world/build_sky_clouds.py), drifting slowly across
// it with the wind (faster in a gust) and a gentle rise and fall, each at its own pace, coming back in on the other
// side. Drawn inside a group whose local space is the sky's: `width`×`height` units, centered, y up.

const SKY_W = 1672;
const SKY_H = 941;
const PACE = 9; // sky px per second of average wind, for the slowest (highest) cloud

export const SKY_CLEAR_SRC = '/world/sprites/sky_clear.webp';
// How fast the sky's cloud sea and the near clouds drift with the wind (toward +x), in UV per unit of wind travel
// (about a second of average wind) of a world-wide (twice the painting) sprite.
export const CLOUD_DRIFT = { sea: 0.0035, near: 0.006 };
// UV y below which the sky's cloud sea drifts and billows. Its top edge is at sky y 575 of 941 (UV 0.39); the
// fade-in band sits in open sky above that, so every row of the sea moves together.
export const SEA_TOP = 0.46;

// `reveal` (0..1, read every frame) fades them in, each cloud at its own moment, while the opening condenses the sky.
export default function DriftingClouds({
  width,
  height,
  renderOrder = 0.5,
  reveal,
}: {
  width: number;
  height: number;
  renderOrder?: number;
  reveal?: { value: number };
}) {
  const textures = useTexture(SKY_CLOUDS.map((c) => c.src));
  const mats = useMemo(() => textures.map((t) => spriteMaterial(t)), [textures]);
  useEffect(() => () => mats.forEach((m) => m.dispose()), [mats]);
  const meshes = useRef<(THREE.Mesh | null)[]>([]);
  const sx = width / SKY_W;
  const sy = height / SKY_H;

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    SKY_CLOUDS.forEach((c, i) => {
      const mesh = meshes.current[i];
      if (!mesh) return;
      // Lower clouds are nearer the horizon's wind: a little faster. Each has its own phase too.
      const pace = PACE * (1 + (c.y / SKY_H) * 1.6) * (0.8 + ((i * 37) % 10) / 25);
      const span = SKY_W + c.w * 2;
      const x = ((((c.x + c.w + pace * wind.travel) % span) + span) % span) - c.w;
      const y = c.y + Math.sin(t * 0.21 + i * 1.7) * 3;
      mesh.position.set((x + c.w / 2) * sx - width / 2, height / 2 - (y + c.h / 2) * sy, 0);
      const r = reveal ? Math.min(1, Math.max(0, (reveal.value * 1.6 - ((i * 0.37) % 0.6)) / 0.4)) : 1;
      mats[i].uniforms.uOpacity.value = r;
    });
  });

  return (
    <>
      {SKY_CLOUDS.map((c, i) => (
        <mesh
          key={c.src}
          ref={(m) => {
            meshes.current[i] = m;
          }}
          material={mats[i]}
          renderOrder={renderOrder}
          scale={[c.w * sx, c.h * sy, 1]}
        >
          <planeGeometry />
        </mesh>
      ))}
    </>
  );
}
