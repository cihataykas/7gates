'use client';

import { useEffect, useState } from 'react';
import { shapeOffset } from '../../particles/engine/shape-offset';
import PixelIcon from '../pixel-icon';
import { keyHint } from '../scene/controls';
import { useDialog } from '../scene/dialog-store';
import { genesis, genesisSince, GENESIS } from '../scene/genesis';
import { CROSS_IN, CROSS_OUT, useRealm, type RealmId } from '../scene/realm-store';
import { wind } from '../scene/wind';
import { makeScene, type Scene } from './ambience';
import { getEngine, glideTo, onSoundChange, setMuted, sound, soundState, unlock } from './engine';
import * as sfx from './sfx';

// The ground under the wanderer's feet in each realm.
const SURFACE: Record<RealmId, typeof soundState.surface> = {
  world: 'grass',
  fountain: 'stone',
  terrace: 'carpet',
  pier: 'wood',
  meadow: 'grass',
  glade: 'grass',
  court: 'stone',
  shrine: 'stone',
  moongate: 'stone',
  quantum: 'void',
};

// Runs the world's sound: opens it on the first gesture, keeps each realm's ambience playing (crossfading as the
// visitor crosses), carries the opening's continuous sounds, and turns what happens in the stores (crossings, cards,
// dialog, the book) into sounds. The scenes themselves only call the one-shots in sfx.ts.
export default function WorldAudio() {
  useEffect(() => {
    const open = () => unlock();
    const opts = { capture: true };
    window.addEventListener('pointerdown', open, opts);
    window.addEventListener('keydown', open, opts);
    const key = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target instanceof HTMLElement && e.target.closest('input, textarea, [contenteditable]')) return;
      if (e.key === 'm' || e.key === 'M') setMuted(!sound.muted);
    };
    window.addEventListener('keydown', key);
    const visibility = () => {
      const e = getEngine();
      if (!e) return;
      if (document.visibilityState === 'hidden') void e.ctx.suspend();
      else void e.ctx.resume();
    };
    document.addEventListener('visibilitychange', visibility);

    // --- What happens in the stores ---
    const offRealm = useRealm.subscribe((s, prev) => {
      if (s.crossing && !prev.crossing) sfx.crossing(s.crossing.tone === 'seamless' ? 1.3 : CROSS_OUT + CROSS_IN);
      if (s.exhibit !== prev.exhibit) {
        if (s.exhibit) sfx.chime(true);
        else if (prev.exhibit) sfx.chime(false);
      }
      if (s.book.open !== prev.book.open) sfx.bookThump(s.book.open);
      if (s.inked.length > prev.inked.length) sfx.ink();
    });
    const offDialog = useDialog.subscribe((s, prev) => {
      if (!!s.dialog !== !!prev.dialog) sfx.duck(!!s.dialog);
      if (s.dialog && (!prev.dialog || s.dialog.index !== prev.dialog.index)) sfx.voice();
    });

    // --- Every frame ---
    const scenes = new Map<RealmId, { scene: Scene; quietSince: number }>();
    let frame = 0;
    let last = performance.now() / 1000;
    let hintShown = false;
    let observed = 0;
    let wasLight = soundState.light;
    const orb = { x: shapeOffset.x, y: shapeOffset.y, speed: 0 };
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const now = performance.now() / 1000;
      const dt = Math.min(0.1, now - last);
      last = now;
      const e = getEngine();
      if (!e || sound.muted || e.ctx.state !== 'running') return;
      const realm = useRealm.getState().realm;
      soundState.surface = SURFACE[realm];
      const since = genesisSince();
      const opening = genesis.mode !== 'off' && (since === null || since < GENESIS.skip * 0.5);

      // The opening: the light's hum while it charges, embers crackling in the dark, the gathering rising.
      sfx.chargeHum(genesis.charge, genesis.mode === 'wait');
      if (opening && since !== null) {
        if (since > 0.35 && since < GENESIS.ignite - GENESIS.hold && Math.random() < dt * (since < GENESIS.accrete ? 9 : 4)) sfx.ember();
        const gathering = since >= GENESIS.accrete && since < GENESIS.ignite - GENESIS.hold;
        const k = (since - GENESIS.accrete) / (GENESIS.ignite - GENESIS.hold - GENESIS.accrete);
        const kk = Math.pow(Math.max(0, Math.min(1, k)), 1.6);
        sfx.gathering(kk, gathering);
        // Grains of it falling in, ever more and ever higher.
        if (gathering && Math.random() < dt * (3 + kk * 40)) sfx.infall(kk);
      } else sfx.gathering(0, false);

      // The realms' ambiences: the one on screen fades in (the sky's only once its sun has lit), the rest fade out
      // and are let go once silent.
      let worldLevel = 1;
      if (opening) worldLevel = since === null || since < GENESIS.ignite ? 0 : 1;
      if (!scenes.has(realm)) scenes.set(realm, { scene: makeScene(e, realm), quietSince: -1 });
      observed += ((soundState.observed ? 1 : 0) - observed) * Math.min(1, dt * 1.5);
      const f = { t: now, dt, wind: Math.min(1.5, wind.strength), observed };
      scenes.forEach((v, id) => {
        const target = id === realm ? (id === 'world' ? worldLevel : 1) : 0;
        glideTo(v.scene.gain.gain, target, e, target > 0 ? (opening ? 4 : 2.2) : 1.2);
        if (target > 0 || v.scene.gain.gain.value > 0.01) {
          v.quietSince = -1;
          v.scene.tick(f);
        } else if (v.quietSince < 0) v.quietSince = now;
        else if (now - v.quietSince > 2) {
          v.scene.stop();
          scenes.delete(id);
        }
      });

      // The light form's voice follows how fast it flies.
      const moved = Math.hypot(shapeOffset.x - orb.x, shapeOffset.y - orb.y) / Math.max(dt, 1e-3);
      orb.x = shapeOffset.x;
      orb.y = shapeOffset.y;
      orb.speed += (Math.min(1, moved / 900) - orb.speed) * Math.min(1, dt * 6);
      const flying = soundState.light && !opening;
      sfx.lightVoice(flying, orb.speed);
      if (flying && orb.speed > 0.08 && Math.random() < dt * orb.speed * 14) sfx.sparkle(orb.speed, Math.max(-1, Math.min(1, orb.x / 600)));
      // Becoming light and back.
      if (!opening && soundState.light !== wasLight) {
        if (soundState.light) sfx.toLight();
        else sfx.toBody();
      }
      wasLight = soundState.light;
      // An island drawing the light in.
      sfx.pullVoice(realm === 'world' && !opening ? soundState.pull : 0);

      // A prompt appearing.
      if (keyHint.visible && !hintShown) sfx.pluck(12, 0.03);
      hintShown = keyHint.visible;
    };
    frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointerdown', open, opts);
      window.removeEventListener('keydown', open, opts);
      window.removeEventListener('keydown', key);
      document.removeEventListener('visibilitychange', visibility);
      offRealm();
      offDialog();
      sfx.chargeHum(0, false);
      sfx.gathering(0, false);
      sfx.lightVoice(false, 0);
      sfx.pullVoice(0);
      scenes.forEach((v) => v.scene.stop());
    };
  }, []);

  return null;
}

// The nav's sound switch (M does the same).
export function SoundToggle({ px }: { px: number }) {
  const [muted, setState] = useState(false);
  useEffect(() => {
    setState(sound.muted);
    return onSoundChange(() => setState(sound.muted));
  }, []);
  const label = muted ? 'Sound off (M)' : 'Sound on (M)';
  return (
    <button
      type="button"
      className="world-sound"
      aria-label={label}
      aria-pressed={!muted}
      title={label}
      onClick={() => {
        unlock();
        setMuted(!sound.muted);
      }}
    >
      <PixelIcon src={muted ? '/world/icons/sound-off.svg' : '/world/icons/sound-on.svg'} px={px} grid={11} />
    </button>
  );
}
