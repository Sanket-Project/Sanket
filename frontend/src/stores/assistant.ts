import { create } from "zustand";
import { aiInteractiveApi, type DataAnswer } from "@/api/aiInteractive";
import type { SummaryLanguage } from "@/api/communications";
import type { AssistantPage } from "@/components/ai/assistantContext";
import { useAuthStore } from "@/stores/auth";

export interface Exchange { question: string; answer: DataAnswer }

/**
 * One Sanket AI conversation per signed-in identity, shared by the floating assistant and the
 * dashboard card. Held in memory only: nothing is written to storage, a reload starts fresh,
 * and a different tenant or user (see `bindScope`) never sees another's questions.
 */
interface AssistantState {
  scope: string | null;
  open: boolean;
  expanded: boolean;
  history: Exchange[];
  pending: boolean;
  error: boolean;
  controller: AbortController | null;
  bindScope: (scope: string) => void;
  setOpen: (open: boolean) => void;
  setExpanded: (expanded: boolean) => void;
  ask: (question: string, language: SummaryLanguage, page?: AssistantPage) => Promise<void>;
  cancel: () => void;
  clear: () => void;
}

const KEEP = 8;
const idle = { history: [] as Exchange[], pending: false, error: false, controller: null };

export const useAssistantStore = create<AssistantState>()((set, get) => ({
  scope: null,
  open: false,
  expanded: false,
  ...idle,
  bindScope: (scope) => {
    if (get().scope === scope) return;
    get().controller?.abort();
    set({ scope, ...idle });
  },
  setOpen: (open) => set({ open }),
  setExpanded: (expanded) => set({ expanded }),
  ask: async (question, language, page) => {
    get().controller?.abort();
    const controller = new AbortController();
    const scope = get().scope;
    set({ controller, pending: true, error: false });
    const current = () => !controller.signal.aborted && get().scope === scope;
    try {
      const answer = await aiInteractiveApi.question(question, controller.signal, language, page);
      if (current()) set((state) => ({ history: [...state.history.slice(-(KEEP - 1)), { question, answer }] }));
    } catch {
      if (current()) set({ error: true });
    } finally {
      if (get().controller === controller) set({ pending: false, controller: null });
    }
  },
  cancel: () => {
    get().controller?.abort();
    set({ pending: false, controller: null });
  },
  clear: () => {
    get().controller?.abort();
    set({ ...idle });
  },
}));

/** Back to a fresh, closed assistant (tests, and sign-out). */
export function resetAssistant() {
  useAssistantStore.getState().controller?.abort();
  useAssistantStore.setState({ scope: null, open: false, expanded: false, ...idle });
}

// Signing out ends the conversation, even if the same person signs straight back in.
useAuthStore.subscribe((state, previous) => {
  if (previous.userId && !state.userId) resetAssistant();
});
