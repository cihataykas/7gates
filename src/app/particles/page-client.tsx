'use client';

import dynamic from 'next/dynamic';
import { useEffect } from 'react';
import AskBar from './ask-bar';
import { useParticles } from './engine/store';
import { PRESETS } from './presets';
import StageOverlay from './stage-overlay';

const ParticleScene = dynamic(() => import('./engine/particle-scene'), { ssr: false });

export default function PageClient({ fontClass }: { fontClass: string }) {
  useEffect(() => {
    const timer = window.setTimeout(() => useParticles.getState().morph(PRESETS.name), 500);
    return () => clearTimeout(timer);
  }, []);

  return (
    <main className={`particles-page ${fontClass}`}>
      <ParticleScene />
      <StageOverlay />
      <AskBar />
    </main>
  );
}
