import { create } from 'zustand';

// Who the visitor is in the world: the name they gave before it began, shown over their wanderer (and, later, to the
// other travelers they meet). Kept in the browser so it is offered again next time.

const STORAGE_KEY = 'cihataykas.world.name';
export const NAME_MAX = 16;

// Letters of any language, digits, spaces and a few marks; trimmed, single-spaced, at most NAME_MAX long.
const allowed = (c: string) => /[0-9 _.\-']/.test(c) || c.toLowerCase() !== c.toUpperCase();
export function cleanName(raw: string) {
  return Array.from(raw.replace(/\s+/g, ' '))
    .filter(allowed)
    .join('')
    .trimStart()
    .slice(0, NAME_MAX);
}

export const validName = (name: string) => name.trim().length >= 2;

function stored() {
  if (typeof window === 'undefined') return '';
  try {
    return cleanName(window.localStorage.getItem(STORAGE_KEY) ?? '');
  } catch {
    return '';
  }
}

type PlayerState = {
  name: string;
  // Whether this visit's name has been given (the opening waits for it).
  named: boolean;
  setName: (name: string) => void;
};

export const usePlayer = create<PlayerState>()((set) => ({
  name: stored(),
  named: false,
  setName: (raw) => {
    const name = cleanName(raw).trim();
    if (!validName(name)) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, name);
    } catch {
      // Private mode: the name lasts this visit only.
    }
    set({ name, named: true });
  },
}));
