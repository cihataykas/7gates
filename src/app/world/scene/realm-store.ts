import { create } from 'zustand';

// Where the visitor is. 'world' is the sky with all the islands; the others are full-screen lands reached from
// them. Plain ids, so a later multiplayer layer can share "who is where" as is.
export const ISLAND_REALMS = ['fountain', 'terrace', 'pier', 'meadow', 'glade', 'court', 'shrine', 'moongate'] as const;
export type IslandRealmId = (typeof ISLAND_REALMS)[number];
// Behind the islands' gates (besides the moon gate's quantum plane): see worlds/.
export const GATE_WORLDS = ['storm', 'summit', 'underworld', 'city', 'forest', 'beach', 'train'] as const;
export type GateWorldId = (typeof GATE_WORLDS)[number];
export type RealmId = 'world' | 'quantum' | IslandRealmId | GateWorldId;
export const isGateWorld = (r: RealmId): r is GateWorldId => (GATE_WORLDS as readonly RealmId[]).includes(r);
export const isIsland = (r: RealmId): r is IslandRealmId => (ISLAND_REALMS as readonly RealmId[]).includes(r);

// A crossing. 'seamless' (the usual one): the realm being left has already zoomed until it lines up with the next,
// which takes over at once while the pixel pipeline fades the last frame of the old one out (see `seam`). The
// others cover the screen with light (or the void) on the way out ('out') and clear it on the way in ('in').
// `from` is the screen point (CSS px, centered, y up) the light is at; `heading` the way it was flying (screen, y up).
export type Crossing = {
  to: RealmId;
  phase: 'out' | 'in';
  at: number; // performance.now() seconds when the phase started
  from: { x: number; y: number };
  tone: 'light' | 'void' | 'seamless' | 'black';
  heading?: { x: number; y: number };
};

// The hand-off between realms in a seamless crossing: `take` asks the pixel pipeline to keep the frame it just drew;
// it shows that frame (`hold`) until the realm named `realm` has drawn itself and says so (`ready`), then fades it
// out over SEAM_FADE seconds and ends the crossing.
export const seam = { take: false, hold: false, ready: false, realm: 'world' as RealmId, fade: 0 };
export const SEAM_FADE = 0.55;
// Called by a realm every frame it is the one on screen.
export const markDrawn = (r: RealmId) => {
  if (seam.realm === r) seam.ready = true;
};

export const CROSS_OUT = 0.9; // seconds for the light to fill the screen
export const CROSS_IN = 1.1; // seconds for it to clear again

const STORAGE_KEY = 'cihataykas.world.visited';

function loadVisited(): RealmId[] {
  if (typeof window === 'undefined') return [];
  try {
    const v = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is RealmId => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

type RealmState = {
  realm: RealmId;
  // The realm we came from, so the way back drops the wanderer onto the right island.
  previous: RealmId;
  crossing: Crossing | null;
  // Islands whose chapter the book has written; `inked` are the ones whose ink the book has already shown flowing in.
  visited: RealmId[];
  inked: RealmId[];
  // Exhibit being shown in an island realm (its card), by id.
  exhibit: string | null;
  book: { open: boolean };
  cross: (to: RealmId, from: { x: number; y: number }, tone?: Crossing['tone'], heading?: Crossing['heading']) => void;
  advance: () => void;
  visit: (r: RealmId) => void;
  markInked: (r: RealmId) => void;
  showExhibit: (id: string | null) => void;
  setBook: (open: boolean) => void;
};

const now = () => performance.now() / 1000;

export const useRealm = create<RealmState>()((set, get) => ({
  realm: 'world',
  previous: 'world',
  crossing: null,
  visited: loadVisited(),
  inked: loadVisited(),
  exhibit: null,
  book: { open: false },
  cross: (to, from, tone = 'seamless', heading) => {
    if (get().crossing || get().realm === to) return;
    if (tone === 'seamless') {
      Object.assign(seam, { take: true, ready: false, realm: to });
      set({
        previous: get().realm,
        realm: to,
        crossing: { to, phase: 'in', at: now(), from, tone, heading },
        exhibit: null,
        book: { open: false },
      });
      return;
    }
    set({ crossing: { to, phase: 'out', at: now(), from, tone }, exhibit: null, book: { open: false } });
  },
  // Called by the transition once the screen is covered (switch realms) and once it has cleared (done).
  advance: () => {
    const c = get().crossing;
    if (!c) return;
    if (c.phase === 'out') set({ previous: get().realm, realm: c.to, crossing: { ...c, phase: 'in', at: now() } });
    else set({ crossing: null });
  },
  visit: (r) => {
    const { visited } = get();
    if (visited.includes(r)) return;
    const next = [...visited, r];
    set({ visited: next });
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Private mode: the book simply forgets between visits.
    }
  },
  markInked: (r) => {
    if (!get().inked.includes(r)) set({ inked: [...get().inked, r] });
  },
  showExhibit: (id) => set({ exhibit: id }),
  setBook: (open) => set({ book: { open } }),
}));

// Seconds into the current crossing phase, and its 0..1 progress.
export function crossingProgress(c: Crossing) {
  const t = now() - c.at;
  return { t, k: Math.min(1, t / (c.phase === 'out' ? CROSS_OUT : CROSS_IN)) };
}

// Development only: lets the browser console (and tests) drive crossings.
if (process.env.NODE_ENV === 'development' && typeof window !== 'undefined') {
  (window as unknown as { __realm: typeof useRealm }).__realm = useRealm;
}
