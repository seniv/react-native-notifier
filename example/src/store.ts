import { create } from 'zustand';

interface AppStore {
  statusBar: boolean;
  useRNScreensOverlay: boolean;
  toggleStatusBar: () => void;
  toggleUseRNScreensOverlay: () => void;
}

export const useAppStore = create<AppStore>()((set) => ({
  statusBar: true,
  useRNScreensOverlay: true,
  toggleStatusBar: () => set((state) => ({ statusBar: !state.statusBar })),
  toggleUseRNScreensOverlay: () =>
    set((state) => ({ useRNScreensOverlay: !state.useRNScreensOverlay })),
}));
