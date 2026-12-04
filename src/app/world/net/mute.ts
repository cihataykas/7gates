import { create } from 'zustand';

// Travelers the visitor has chosen not to hear (by clicking their name): their lines stay out of the log and off
// their heads. Kept for this tab's visit, like the visitor's own key.

const STORAGE_KEY = 'cihataykas.world.muted';

function stored(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const v = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export const useMuted = create<{ ids: string[]; toggle: (id: string) => void }>()((set, get) => ({
  ids: stored(),
  toggle: (id) => {
    const ids = get().ids.includes(id) ? get().ids.filter((x) => x !== id) : [...get().ids, id];
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
    } catch {
      // This page only.
    }
    set({ ids });
  },
}));

export const isMuted = (id: string) => useMuted.getState().ids.includes(id);
