import type { NetDir, NetMode, NetRealm } from './protocol';

// Where the visitor is right now, as the realm on screen tells it each frame (like nameTag): the realm, a point in
// its art coordinates (the feet on foot, the light while flying), facing, what they are, and the creature form.
// The connection reads it and tells the others when it changes.
export const presence = {
  realm: 'world' as NetRealm,
  x: 0,
  y: 0,
  dir: 'down' as NetDir,
  mode: 'away' as NetMode,
  form: -1,
};

export function setPresence(realm: NetRealm, mode: NetMode, x: number, y: number, dir: NetDir, form = -1) {
  presence.realm = realm;
  presence.mode = mode;
  presence.x = x;
  presence.y = y;
  presence.dir = dir;
  presence.form = form;
}

// Where each peer's name goes on screen (CSS px from the middle, y up, like nameTag), written by the realm that draws
// them; `at` is when (performance ms): a tag not placed for a moment is hidden. `lift` (CSS px) is how far the tag was
// raised to keep clear of the names around it (world-net.tsx); their speech bubbles rise with it.
export const peerTags = new Map<string, { x: number; y: number; at: number; lift: number }>();
