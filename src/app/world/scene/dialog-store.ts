import { create } from 'zustand';

type Dialog = { speaker: string; lines: string[]; index: number; onClose?: () => void };

// RPG dialog state shared by the scene (which opens it) and the DOM dialog box (which shows it).
type DialogState = {
  dialog: Dialog | null;
  say: (speaker: string, lines: string[], onClose?: () => void) => void;
  advance: () => void;
};

export const useDialog = create<DialogState>()((set, get) => ({
  dialog: null,
  say: (speaker, lines, onClose) => set({ dialog: { speaker, lines, index: 0, onClose } }),
  advance: () => {
    const d = get().dialog;
    if (!d) return;
    if (d.index + 1 < d.lines.length) set({ dialog: { ...d, index: d.index + 1 } });
    else {
      d.onClose?.();
      set({ dialog: null });
    }
  },
}));
