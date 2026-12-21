import { create } from "zustand";

interface QuickActionsState { open: boolean; setOpen: (open: boolean) => void; toggle: () => void }

/** Whether the Ctrl/⌘K quick actions modal is open. */
export const useQuickActions = create<QuickActionsState>()((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
  toggle: () => set((state) => ({ open: !state.open })),
}));
