import { useEffect } from "react";
import { useAuthStore } from "@/stores/auth";
import { useAssistantStore, type Exchange } from "@/stores/assistant";
import { useCommunicationPreferences } from "@/hooks/useCommunicationPreferences";
import type { AssistantPage } from "./assistantContext";

const EMPTY: Exchange[] = [];

/**
 * The signed-in person's conversation. History from another tenant or user is never rendered,
 * even for the one frame before the store re-binds to the new identity.
 */
export function useAssistantChat() {
  const scope = useAuthStore((s) => `${s.tenantId}:${s.userId}`);
  const userId = useAuthStore((s) => s.userId);
  const preferences = useCommunicationPreferences();
  const language = preferences.data?.preferences.language ?? "en";
  const bindScope = useAssistantStore((s) => s.bindScope);
  useEffect(() => { bindScope(scope); }, [scope, bindScope]);
  const bound = useAssistantStore((s) => s.scope === scope);
  const history = useAssistantStore((s) => (s.scope === scope ? s.history : EMPTY));
  const pending = useAssistantStore((s) => bound && s.pending);
  const error = useAssistantStore((s) => bound && s.error);
  const ask = useAssistantStore((s) => s.ask);
  return {
    userId, history, pending, error,
    ask: (question: string, page?: AssistantPage) => ask(question, language, page),
    cancel: useAssistantStore((s) => s.cancel),
    clear: useAssistantStore((s) => s.clear),
  };
}
