'use client';

import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import * as THREE from 'three';

// The first moments of the scene are its heaviest: every shader compiles and every texture goes up to the GPU the
// first time it is drawn, and much of the world is still hidden in the dark then, so that cost would land later, in
// the middle of the opening. This does it all at once, right after the scene has mounted and while the page is still
// dark, and only then says the scene is warm: the name prompt waits for it, so typing a name never stutters.

export const sceneWarm = { value: false };

// Frames to let pass after the work, so whatever it queued is done before the prompt shows.
const SETTLE = 2;

export default function WarmUp() {
  const { gl, scene, camera } = useThree();
  const frame = useRef(0);

  useEffect(() => {
    sceneWarm.value = false;
    return () => {
      sceneWarm.value = false;
    };
  }, []);

  useFrame(() => {
    frame.current += 1;
    if (frame.current === 1) {
      gl.compile(scene, camera);
      const seen = new Set<THREE.Texture>();
      const take = (v: unknown) => {
        if (v instanceof THREE.Texture && !seen.has(v)) {
          seen.add(v);
          gl.initTexture(v);
        }
      };
      scene.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        if (!m) return;
        for (const mat of Array.isArray(m) ? m : [m]) {
          take((mat as THREE.MeshBasicMaterial).map);
          const uniforms = (mat as THREE.ShaderMaterial).uniforms;
          if (uniforms) for (const u of Object.values(uniforms)) take(u.value);
        }
      });
    } else if (frame.current === 1 + SETTLE) sceneWarm.value = true;
  });

  return null;
}
