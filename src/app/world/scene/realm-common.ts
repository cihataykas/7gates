import { useEffect, useRef } from 'react';
import type * as THREE from 'three';
import { controls, stick } from './controls';
import { useDialog } from './dialog-store';
import { REALM } from './realms.generated';
import type { Point } from './world-map';

// Shared by the full-screen realms: their space is REALM (1672×941, y down), fitted to cover the viewport.

export const HERO_SCALE = 0.85; // the wanderer is closer here than in the sky world, but not that much bigger

export const realmLocal = (x: number, y: number) => [x - REALM.width / 2, REALM.height / 2 - y] as const;

export function realmToScreen(p: Point, g: THREE.Group): Point {
  const [x, y] = realmLocal(p.x, p.y);
  return { x: g.position.x + x * g.scale.x, y: g.position.y + y * g.scale.y };
}

export function screenToRealm(x: number, y: number, g: THREE.Group): Point {
  return {
    x: (x - g.position.x) / g.scale.x + REALM.width / 2,
    y: REALM.height / 2 - (y - g.position.y) / g.scale.y,
  };
}

export const fitScale = (size: { width: number; height: number }) =>
  Math.max(size.width / REALM.width, size.height / REALM.height) * 1.02;

const MOVE: Record<string, Point> = {
  w: { x: 0, y: -1 },
  arrowup: { x: 0, y: -1 },
  s: { x: 0, y: 1 },
  arrowdown: { x: 0, y: 1 },
  a: { x: -1, y: 0 },
  arrowleft: { x: -1, y: 0 },
  d: { x: 1, y: 0 },
  arrowright: { x: 1, y: 0 },
};

export type RealmInput = {
  keys: Set<string>;
  x: number;
  y: number;
  inside: boolean;
  down: boolean;
  leave: boolean;
  space: boolean;
  // E: the light form's next shape.
  shift: boolean;
  escape: boolean;
  // Keyboard (or joystick) direction this frame (-1..1 per axis; the joystick's partial tilt walks slower).
  dir: () => Point;
};

// Pointer and keys for a realm: click to walk, WASD/arrows, Space, E, Escape, and the Return button (`leave`).
// `enabled` keeps a realm deaf while something else (the open book) owns the keyboard.
export function useRealmInput(enabled: () => boolean = () => true) {
  const ref = useRef<RealmInput>({
    keys: new Set(),
    x: 0,
    y: 0,
    inside: false,
    down: false,
    leave: false,
    space: false,
    shift: false,
    escape: false,
    dir() {
      const d = { x: stick.x, y: stick.y };
      this.keys.forEach((k) => {
        d.x += MOVE[k]?.x ?? 0;
        d.y += MOVE[k]?.y ?? 0;
      });
      return d;
    },
  });
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  useEffect(() => {
    const p = ref.current;
    controls.leave = false;
    const onUi = (e: Event) => e.target instanceof Element && !!e.target.closest('a, button, .dialog-box, .exhibit-card, .touch-ui');
    const move = (e: PointerEvent) => {
      p.x = e.clientX - window.innerWidth / 2;
      p.y = window.innerHeight / 2 - e.clientY;
      p.inside = true;
    };
    const down = (e: PointerEvent) => {
      move(e);
      if (!onUi(e) && enabledRef.current()) p.down = true;
    };
    const keydown = (e: KeyboardEvent) => {
      // A key the open book (or the dialog) already handled is not the realm's.
      if (e.defaultPrevented || !enabledRef.current() || useDialog.getState().dialog) return;
      // Typing (a name, later chat) is nobody's.
      if (e.target instanceof Element && e.target.closest('input, textarea, [contenteditable]')) return;
      const k = e.key.toLowerCase();
      if (k === ' ') {
        if (!e.repeat) p.space = true;
        e.preventDefault();
      }
      if (k === 'e' && !e.repeat) p.shift = true;
      if (k === 'escape') p.escape = true;
      if (MOVE[k]) {
        p.keys.add(k);
        e.preventDefault();
      }
    };
    const keyup = (e: KeyboardEvent) => p.keys.delete(e.key.toLowerCase());
    const blur = () => p.keys.clear();
    const leaveWindow = () => {
      p.inside = false;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerdown', down);
    window.addEventListener('keydown', keydown);
    window.addEventListener('keyup', keyup);
    window.addEventListener('blur', blur);
    document.documentElement.addEventListener('pointerleave', leaveWindow);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerdown', down);
      window.removeEventListener('keydown', keydown);
      window.removeEventListener('keyup', keyup);
      window.removeEventListener('blur', blur);
      document.documentElement.removeEventListener('pointerleave', leaveWindow);
      document.body.style.cursor = '';
    };
  }, []);

  return ref;
}

// The Return button (DOM) asks through `controls.leave`; fold it into the realm's own input.
export function takeLeave(input: RealmInput) {
  const asked = input.leave || controls.leave;
  input.leave = false;
  controls.leave = false;
  return asked;
}
