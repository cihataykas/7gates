import { create } from 'zustand';

export type MorphRequest =
  | { kind: 'idle' }
  | { kind: 'text'; value: string; caption?: string }
  | { kind: 'image'; src: string; aspect: number; alt: string; caption?: string }
  | { kind: 'video'; src: string; aspect: number; caption?: string }
  // Raw points [x, y, r, g, b, a] in world units around `shapeOffset`. `teleport` snaps particles onto them at once
  // (so a sprite can turn into its own particles) instead of flying in.
  // `live` keeps the points array bound: whoever made it may move its points every frame (see live-shape.ts), and
  // particles are laid out in the points' own order, so later points draw on top.
  // `free` (live shapes only) lets the points from `from` on fly like an ordinary shape instead of following: they
  // get `share` of the shape's particles, which spring after their points with a swirl (`swirl`, as any new shape
  // gets) at their own `pointSize` and `jitter`; the points before keep the rest and follow exactly.
  | {
      kind: 'points';
      points: Float32Array;
      pointSize: number;
      teleport?: boolean;
      jitter?: number;
      live?: boolean;
      free?: FreePart;
    };

export type FreePart = { from: number; share: number; pointSize: number; jitter: number; swirl: number };

export type Phase = 'forming' | 'settled';

type Stage = { version: number; el: HTMLElement | null };

type ParticleState = {
  request: MorphRequest;
  version: number;
  phase: Phase;
  stage: Stage | null;
  morph: (request: MorphRequest) => void;
  setStage: (version: number, el: HTMLElement | null) => void;
  setPhase: (version: number, phase: Phase) => void;
};

export const useParticles = create<ParticleState>()((set, get) => ({
  request: { kind: 'idle' },
  version: 0,
  phase: 'forming',
  stage: null,
  morph: (request) => set((s) => ({ request, version: s.version + 1, phase: 'forming', stage: null })),
  setStage: (version, el) => {
    if (get().version === version) set({ stage: { version, el } });
  },
  setPhase: (version, phase) => {
    if (get().version === version) set({ phase });
  },
}));
