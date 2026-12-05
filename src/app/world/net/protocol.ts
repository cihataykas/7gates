// What the world's visitors and its server (worker/) say to each other over one WebSocket. Shared by both sides, so
// it imports nothing. JSON, short keys where a message goes out many times a second.
//
// Everyone joins the one room (the shared world, up to ROOM_CAP people) and from then on tells it where they are, in
// the art coordinates of the realm they are in, only when that changes. The room passes it on to those who can see that
// realm (`sees`: their own, and from the sky world every island too, drawn small on it), and tells everyone how many
// are in each realm. What they say is heard in their realm only.
// Things that happen in a realm for everyone in it (the demon waking in the underworld) are told as events: one
// visitor wakes it, the room tells everyone there how long ago, and each of them plays it from that moment.

export const PROTOCOL = 1;
export const ROOM_CAP = 200;
export const STATE_HZ = 8; // most states a visitor sends per second (only while something changes)
export const NAME_MAX = 16;
export const SAY_MAX = 120; // characters in one line of chat
export const SAY_GAP_MS = 900; // the least time between two lines from one visitor

export const REALM_IDS = [
  'world',
  'quantum',
  'fountain',
  'terrace',
  'pier',
  'meadow',
  'glade',
  'court',
  'shrine',
  'moongate',
  'storm',
  'summit',
  'underworld',
  'city',
  'forest',
  'beach',
  'train',
] as const;
export type NetRealm = (typeof REALM_IDS)[number];
// The islands floating in the sky world: what happens on them can be seen from it.
export const ISLAND_IDS = ['fountain', 'terrace', 'pier', 'meadow', 'glade', 'court', 'shrine', 'moongate'] as const;

// Whether someone in `viewer` sees those in `realm`: their own realm, and from the sky world, every island in it.
export const sees = (viewer: NetRealm, realm: NetRealm) =>
  viewer === realm || (viewer === 'world' && (ISLAND_IDS as readonly NetRealm[]).includes(realm));

export type NetDir = 'down' | 'up' | 'left' | 'right';
export const DIRS: readonly NetDir[] = ['down', 'up', 'left', 'right'];

// walk: on foot (moving or standing) · sit: sitting · light: flying as light (x, y is the orb) · caught: in the
// demon's grip, drawn by the underworld itself (x, y where he is drawn, v how much of him it has torn away) · away:
// between places (crossing, through a door): not drawn.
export type NetMode = 'walk' | 'sit' | 'light' | 'caught' | 'away';
export const MODES: readonly NetMode[] = ['walk', 'sit', 'light', 'caught', 'away'];

// A visitor's state: realm, position (realm art px), facing, mode, and the creature form while light (-1: plain light).
// Then, where they apply: the room of the realm they are in (the café, off the street), their coffee (1: in hand,
// 2: sipping it), and v, how far along what is happening to them is (0..1).
export type NetState = { r: NetRealm; x: number; y: number; d: NetDir; m: NetMode; f: number; o?: string; c?: number; v?: number };

export type Peer = { id: string; name: string; s: NetState };

// What can happen in a realm for everyone in it: in which realm, and how long one lasts at most (ms; it also ends
// once nobody is left in the realm). While one is going on, waking it again changes nothing.
export const EVENTS = { demon: { realm: 'underworld', life: 60_000 } } as const satisfies Record<string, { realm: NetRealm; life: number }>;
export type NetEvent = keyof typeof EVENTS;
export const isEvent = (k: unknown): k is NetEvent => typeof k === 'string' && Object.prototype.hasOwnProperty.call(EVENTS, k);

export type ClientMessage = { t: 'state'; s: NetState } | { t: 'say'; text: string } | { t: 'wake'; k: NetEvent };

export type ServerMessage =
  // On joining: who you are (your name as others see it, made unique in the room) and the headcounts.
  | { t: 'welcome'; id: string; name: string; counts: Partial<Record<NetRealm, number>> }
  // Everyone already in the realm you have just entered, and what is going on there (each event: ms since it began).
  | { t: 'peers'; peers: Peer[]; woke?: Partial<Record<NetEvent, number>> }
  // Someone came into your realm (or joined the world in it).
  | { t: 'join'; peer: Peer }
  // Someone in your realm moved.
  | { t: 'state'; id: string; s: NetState }
  // Someone left your realm (or the world).
  | { t: 'gone'; id: string }
  | { t: 'counts'; counts: Partial<Record<NetRealm, number>> }
  // Someone in your realm (you included) said something.
  | { t: 'said'; id: string; name: string; text: string }
  // Something has begun in your realm, `ago` ms ago (you may have woken it yourself).
  | { t: 'woke'; k: NetEvent; ago: number };

const COORD = 20000;

// A state from the wire, checked and tidied; null if it is not one.
export function readState(v: unknown): NetState | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (!REALM_IDS.includes(o.r as NetRealm)) return null;
  if (!DIRS.includes(o.d as NetDir) || !MODES.includes(o.m as NetMode)) return null;
  const x = Number(o.x);
  const y = Number(o.y);
  const f = Number(o.f);
  if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > COORD || Math.abs(y) > COORD) return null;
  const s: NetState = {
    r: o.r as NetRealm,
    x: Math.round(x * 10) / 10,
    y: Math.round(y * 10) / 10,
    d: o.d as NetDir,
    m: o.m as NetMode,
    f: Number.isInteger(f) && f >= -1 && f < 32 ? f : -1,
  };
  if (typeof o.o === 'string' && /^[a-z]{1,16}$/.test(o.o)) s.o = o.o;
  if (o.c === 1 || o.c === 2) s.c = o.c;
  const along = Number(o.v);
  if (o.v !== undefined && Number.isFinite(along)) s.v = Math.round(Math.min(1, Math.max(0, along)) * 100) / 100;
  return s;
}

// Any letter, in any script (built at run time: the site's TypeScript target does not allow the u flag in literals).
const LETTER = new RegExp('\\p{L}', 'u');

// A visitor's chosen name, as the room keeps it: letters, digits, space and _ . - ' only.
export function cleanNetName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const kept = Array.from(raw.normalize('NFKC').replace(/\s+/g, ' ')).filter((c) => /[0-9 _.\-']/.test(c) || LETTER.test(c));
  return kept.slice(0, NAME_MAX).join('').trim();
}

// Control characters (line breaks among them), unassigned and private ones, zero-width spaces and the marks that
// flip text direction. The joiner stays: emoji sequences need it.
const INVISIBLE = new RegExp('[\\p{Cc}\\p{Co}\\p{Cn}\\u200B\\u200E\\u200F\\u202A-\\u202E\\u2066-\\u2069\\uFEFF]', 'gu');

// A line of chat, as the room passes it on: one line, no invisible characters, at most SAY_MAX long.
export function cleanSay(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const flat = raw.normalize('NFKC').replace(INVISIBLE, ' ').replace(/\s+/g, ' ').trim();
  return Array.from(flat).slice(0, SAY_MAX).join('').trim();
}
