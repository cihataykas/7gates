'use client';

import { Canvas } from '@react-three/fiber';
import { Perf } from 'r3f-perf';
import { Suspense, useState, type ReactNode } from 'react';
import { DARK_LOOK, type FieldLook } from './look';
import ParticleField from './particle-field';

const BACKGROUND = '#07080b';

// Particle count is size², picked per device; `?n=512` overrides it for testing.
function detectTier() {
  const forced = Number(new URLSearchParams(window.location.search).get('n'));
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const cores = navigator.hardwareConcurrency ?? 4;
  const size = forced >= 32 && forced <= 1024 ? Math.round(forced) : coarse ? 128 : cores >= 8 ? 320 : 224;
  return { size, halfFloat: coarse, reduced };
}

type Props = {
  look?: FieldLook;
  // Render order of the particle layer, so scene layers can sit behind (lower) or in front (higher).
  particleOrder?: number;
  children?: ReactNode;
};

export default function ParticleScene({ look = DARK_LOOK, particleOrder = 0, children }: Props) {
  const [tier] = useState(detectTier);

  return (
    <div className="particles-canvas" aria-hidden="true">
      <Canvas
        orthographic
        camera={{ position: [0, 0, 100], zoom: 1, near: 0.1, far: 1000 }}
        dpr={[1, 2]}
        gl={{ antialias: false, alpha: false, powerPreference: 'high-performance' }}
        onCreated={({ gl }) => gl.setClearColor(BACKGROUND, 1)}
      >
        <Suspense fallback={null}>{children}</Suspense>
        <ParticleField
          size={tier.size}
          halfFloat={tier.halfFloat}
          reduced={tier.reduced}
          look={look}
          renderOrder={particleOrder}
        />
        {process.env.NODE_ENV === 'development' && <DevPerf />}
      </Canvas>
    </div>
  );
}

// The frame-time meter, in development only and only when asked for (?perf in the address).
function DevPerf() {
  return new URLSearchParams(window.location.search).has('perf') ? <Perf position="bottom-left" minimal /> : null;
}
