'use client';

import { useTexture } from '@react-three/drei';
import { Suspense, useEffect } from 'react';
import { WORLD_LOOK } from '../particles/engine/look';
import ParticleScene from '../particles/engine/particle-scene';
import Crossing from './scene/crossing';
import Genesis from './scene/genesis';
import IslandRealm from './scene/island-realm';
import LivingMiniature from './scene/living-miniature';
import PixelPipeline from './scene/pixel-pipeline';
import QuantumRealm from './scene/quantum-realm';
import { isGateWorld, isIsland, useRealm } from './scene/realm-store';
import WorldRealm from './scene/world-realm';
import { WORLDS } from './scene/worlds';
import { LANDS } from './scene/realms.generated';
import WarmUp from './scene/warm-up';

// The realm you are in is mounted only while you are there; its art is fetched early so a crossing never waits.
function Realms() {
  const realm = useRealm((s) => s.realm);
  useEffect(() => {
    const t = window.setTimeout(() => Object.values(LANDS).forEach((l) => useTexture.preload(l.src)), 4000);
    return () => clearTimeout(t);
  }, []);
  return (
    <Suspense fallback={null}>
      {isIsland(realm) && <IslandRealm key={realm} id={realm} />}
      {realm === 'quantum' && <QuantumRealm />}
      {isGateWorld(realm) && <WorldRealm key={realm} def={WORLDS[realm]} />}
    </Suspense>
  );
}

export default function WorldScene() {
  return (
    <ParticleScene look={WORLD_LOOK} particleOrder={200}>
      <LivingMiniature />
      <Genesis />
      <Realms />
      <Crossing />
      <PixelPipeline />
      <WarmUp />
    </ParticleScene>
  );
}
