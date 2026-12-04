import { create } from 'zustand';

// What has been said in the visitor's realm while they were there: the log's lines (the latest LOG_KEEP), and
// whether the visitor is typing one. A line also floats over its speaker for BUBBLE_S seconds (chat-ui.tsx).

export const LOG_KEEP = 40;
export const BUBBLE_S = 6;

export type Line = { key: number; id: string; name: string; text: string; at: number; self: boolean };

type ChatStore = {
  lines: Line[];
  open: boolean;
  add: (line: Omit<Line, 'key' | 'at'>) => void;
  setOpen: (open: boolean) => void;
  clear: () => void;
};

let next = 0;

export const useChat = create<ChatStore>()((set) => ({
  lines: [],
  open: false,
  add: (line) => set((s) => ({ lines: [...s.lines, { ...line, key: next++, at: performance.now() / 1000 }].slice(-LOG_KEEP) })),
  setOpen: (open) => set({ open }),
  clear: () => set({ lines: [] }),
}));
