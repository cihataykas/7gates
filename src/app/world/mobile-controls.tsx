'use client';

import { useEffect, useRef, useState } from 'react';
import { controls, isTouch, stick } from './scene/controls';
import { goFull } from './scene/fullscreen';
import { genesis, GENESIS, genesisSince } from './scene/genesis';
import { buzz } from './scene/haptics';

// Fingers instead of keys: a joystick in the bottom-left corner walks (and steers the light), a double tap anywhere
// becomes light (or comes back down), a long press shapeshifts the light, and a plain tap uses what it lands on (only
// the joystick walks). Only on touch screens, once the world has made itself. Any touch, from the very
// first, also takes the whole screen if the browser allows it (scene/fullscreen.ts).

const RADIUS = 46; // CSS px the knob travels from the middle
const DEAD = 0.14; // tilt under this is no tilt
const DOUBLE = { ms: 320, px: 48 };
const HOLD = { ms: 480, px: 14 };

// A round thing drawn cell by cell (so it is round and still pixel art): `paint` picks each cell's color from its
// distance to the middle (in cells) and its position (-1..1 across, -1..1 down); null leaves it empty.
function pixelDisc(cells: number, paint: (d: number, x: number, y: number) => string | null) {
  const c = document.createElement('canvas');
  c.width = c.height = cells;
  const ctx = c.getContext('2d');
  if (!ctx) return '';
  const mid = cells / 2;
  for (let gy = 0; gy < cells; gy++)
    for (let gx = 0; gx < cells; gx++) {
      const x = gx + 0.5 - mid;
      const y = gy + 0.5 - mid;
      const color = paint(Math.hypot(x, y), x / mid, y / mid);
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(gx, gy, 1, 1);
    }
  return `url(${c.toDataURL()})`;
}

// The pad: a dark glassy disc in a gold ring, with a gold notch on each side.
const pad = () =>
  pixelDisc(29, (d, x, y) => {
    if (d > 14.5) return null;
    if (d > 13.5) return 'rgba(43, 31, 74, 0.7)';
    if (d > 12.4) return 'rgba(217, 166, 64, 0.75)';
    if (d > 11.4) return 'rgba(43, 31, 74, 0.9)';
    const axis = Math.min(Math.abs(x), Math.abs(y)) < 0.04;
    if (axis && d > 9 && d < 10.6) return 'rgba(217, 166, 64, 0.8)';
    return 'rgba(12, 8, 24, 0.42)';
  });
// The knob: cream, lit from the top left, outlined dark.
const knobArt = () =>
  pixelDisc(14, (d, x, y) => {
    if (d > 7) return null;
    if (d > 6) return '#2b1f4a';
    if (d > 4.4 && x + y > 0.35) return '#d9c39a';
    if (d > 4.4 && x + y < -0.35) return '#fff6de';
    return '#f4e4c1';
  });

export default function MobileControls() {
  const [on, setOn] = useState(false);
  const base = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLDivElement>(null);

  // The whole screen: asked for on a touch, since the browser only allows it then (again after leaving it).
  useEffect(() => {
    if (!isTouch()) return;
    window.addEventListener('pointerup', goFull);
    window.addEventListener('touchend', goFull);
    return () => {
      window.removeEventListener('pointerup', goFull);
      window.removeEventListener('touchend', goFull);
    };
  }, []);

  // Shown on touch screens once the opening is over.
  useEffect(() => {
    if (!isTouch()) return;
    const timer = window.setInterval(() => {
      const since = genesisSince();
      if (genesis.mode === 'off' || (genesis.mode === 'run' && (genesis.done || (since !== null && since > GENESIS.skip * 0.5)))) {
        setOn(true);
        window.clearInterval(timer);
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, []);

  // The joystick: follows the finger that pressed it until that finger lifts.
  useEffect(() => {
    const el = base.current;
    if (!on || !el) return;
    el.style.backgroundImage = pad();
    if (knob.current) knob.current.style.backgroundImage = knobArt();
    let finger: number | null = null;
    const set = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      let dx = (e.clientX - (r.left + r.width / 2)) / RADIUS;
      let dy = (e.clientY - (r.top + r.height / 2)) / RADIUS;
      const len = Math.hypot(dx, dy);
      if (len > 1) {
        dx /= len;
        dy /= len;
      }
      const tilt = Math.min(1, len);
      stick.x = tilt < DEAD ? 0 : dx;
      stick.y = tilt < DEAD ? 0 : dy;
      if (knob.current) knob.current.style.transform = `translate(${Math.round(dx * RADIUS)}px, ${Math.round(dy * RADIUS)}px)`;
    };
    const down = (e: PointerEvent) => {
      if (finger !== null) return;
      finger = e.pointerId;
      el.setPointerCapture(e.pointerId);
      el.dataset.held = 'true';
      set(e);
      e.preventDefault();
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId === finger) set(e);
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== finger) return;
      finger = null;
      stick.x = stick.y = 0;
      el.dataset.held = 'false';
      if (knob.current) knob.current.style.transform = '';
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    return () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      stick.x = stick.y = 0;
    };
  }, [on]);

  // Gestures anywhere else on the world (not on the joystick, the buttons or a card).
  useEffect(() => {
    if (!on) return;
    let last = { t: -1e9, x: 0, y: 0 };
    let hold: { id: number; x: number; y: number; timer: number } | null = null;
    const ours = (e: PointerEvent) =>
      e.pointerType !== 'mouse' &&
      !(e.target instanceof Element && e.target.closest('a, button, input, .dialog-box, .exhibit-card, .touch-ui, .rotate-gate'));
    const cancelHold = () => {
      if (hold) window.clearTimeout(hold.timer);
      hold = null;
    };
    const down = (e: PointerEvent) => {
      if (!ours(e)) return;
      const t = performance.now();
      if (t - last.t < DOUBLE.ms && Math.hypot(e.clientX - last.x, e.clientY - last.y) < DOUBLE.px) {
        controls.light = true;
        buzz(12);
        last = { t: -1e9, x: 0, y: 0 };
        cancelHold();
        return;
      }
      last = { t, x: e.clientX, y: e.clientY };
      cancelHold();
      const id = e.pointerId;
      hold = {
        id,
        x: e.clientX,
        y: e.clientY,
        timer: window.setTimeout(() => {
          controls.shift = true;
          buzz([10, 40, 18]);
          hold = null;
          // A hold is not the first half of a double tap.
          last = { t: -1e9, x: 0, y: 0 };
        }, HOLD.ms),
      };
    };
    const move = (e: PointerEvent) => {
      if (hold && e.pointerId === hold.id && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > HOLD.px) cancelHold();
    };
    const up = (e: PointerEvent) => {
      if (hold && e.pointerId === hold.id) cancelHold();
    };
    // The page itself never zooms or scrolls under the fingers.
    const still = (e: Event) => e.preventDefault();
    window.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    document.addEventListener('gesturestart', still);
    document.addEventListener('dblclick', still);
    return () => {
      cancelHold();
      window.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      document.removeEventListener('gesturestart', still);
      document.removeEventListener('dblclick', still);
    };
  }, [on]);

  if (!on) return null;
  return (
    <div className="touch-ui touch-stick" ref={base} data-held="false" aria-hidden="true">
      <div className="touch-knob" ref={knob} />
    </div>
  );
}
