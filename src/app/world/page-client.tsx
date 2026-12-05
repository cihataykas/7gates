'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import { track } from '../analytics';
import { useParticles } from '../particles/engine/store';
import WorldAudio, { SoundToggle } from './audio/world-audio';
import DialogBox from './dialog-box';
import GenesisHint from './genesis-hint';
import KeyHint from './key-hint';
import MobileControls from './mobile-controls';
import NamePrompt from './name-prompt';
import NameTag from './name-tag';
import WorldNet from './net/world-net';
import PixelIcon from './pixel-icon';
import { BookTurns, ExhibitCard, FloatLabel, RealmBar } from './realm-ui';
import RotateGate from './rotate-gate';
import ScreenWeather from './screen-weather';
import { useRealm } from './scene/realm-store';
import { THIN_FRAME } from './scene/sprites.generated';

const WorldScene = dynamic(() => import('./world-scene'), { ssr: false });

const LINKS = [
  // The full address: on 7gates.cihataykas.com, "/" is the world itself.
  { href: 'https://cihataykas.com/', label: 'Lab', icon: '/world/icons/lab.svg', external: false },
  { href: 'https://github.com/cihataykas', label: 'GitHub', icon: '/github.svg', external: true },
  { href: 'https://www.linkedin.com/in/mustafacihataykas', label: 'LinkedIn', icon: '/linkedin.svg', external: true },
];

// Same rule as the pixel pass: one art pixel is this many CSS pixels.
const pixelSize = () => Math.max(2, Math.round(window.innerHeight / 450));

export default function PageClient() {
  const [px, setPx] = useState(3);

  useEffect(() => {
    // Nothing to form yet: publish an empty stage so the field settles (invisible until the wanderer jumps).
    const { version, setStage } = useParticles.getState();
    setStage(version, null);

    const update = () => setPx(pixelSize());
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  // PostHog (../analytics.tsx): each realm the wanderer goes into.
  useEffect(
    () =>
      useRealm.subscribe((now, before) => {
        if (now.realm !== before.realm) track('realm_entered', { realm: now.realm, from: before.realm });
      }),
    [],
  );

  return (
    <main className="particles-page world-page" data-genesis="true">
      <h1 className="sr-only">7 Gates — Cihat Aykaş</h1>
      <WorldScene />
      <ScreenWeather />
      {/* Thin tezhip border: a 9-slice with whole corners and repeating edges, drawn at 2× with hard pixels. */}
      <div
        className="world-frame"
        aria-hidden="true"
        style={{
          borderImageSource: `url(${THIN_FRAME.src})`,
          borderImageSlice: `${THIN_FRAME.top} ${THIN_FRAME.side} ${THIN_FRAME.bottom}`,
          borderWidth: `${THIN_FRAME.top * 2}px ${THIN_FRAME.side * 2}px ${THIN_FRAME.bottom * 2}px`,
        }}
      />
      {/* Links sit inside the frame's top-right corner, clear of the border. */}
      <nav
        className="world-nav"
        aria-label="Primary"
        style={{ top: THIN_FRAME.top * 2 + 10, right: THIN_FRAME.side * 2 + 12 }}
      >
        {LINKS.map((link) => (
          <a
            key={link.label}
            href={link.href}
            aria-label={link.label}
            title={link.label}
            {...(link.external ? { target: '_blank', rel: 'noreferrer' } : {})}
          >
            <PixelIcon src={link.icon} px={px} grid={11} />
          </a>
        ))}
        <SoundToggle px={px} />
      </nav>
      <WorldNet />
      <NameTag />
      <KeyHint />
      <FloatLabel />
      <ExhibitCard />
      <RealmBar />
      <BookTurns />
      <DialogBox />
      <GenesisHint />
      <NamePrompt />
      <MobileControls />
      <RotateGate />
      <WorldAudio />
    </main>
  );
}
