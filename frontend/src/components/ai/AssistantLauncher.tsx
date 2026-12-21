import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router";
import clsx from "clsx";
import { Maximize2, Minimize2, Minus, Sparkles, X } from "@/components/ui/icons";
import { useAssistantStore } from "@/stores/assistant";
import { assistantContextFor } from "./assistantContext";
import { AskForm, ChatStatus, Conversation } from "./DataChat";
import { useAssistantChat } from "./useAssistantChat";

const HeaderButton = ({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) => (
  <button type="button" aria-label={label} title={label} onClick={onClick}
    className="focus-ring grid h-8 w-8 shrink-0 place-items-center rounded-lg text-content-muted transition-colors duration-fast ease-standard hover:bg-surface-3 hover:text-content">
    {children}
  </button>
);

/**
 * Sanket AI as one floating button, bottom-right on every workspace page. The panel opens over
 * the page without a backdrop, knows which screen it is on, and keeps one conversation (shared
 * with the dashboard card) across navigation. Minimise or Escape keeps the conversation; Close
 * ends it. The main column reserves bottom padding so the button never covers a page control.
 */
export function AssistantLauncher() {
  const { pathname } = useLocation();
  const context = assistantContextFor(pathname);
  const chat = useAssistantChat();
  const open = useAssistantStore((s) => s.open);
  const expanded = useAssistantStore((s) => s.expanded);
  const setOpen = useAssistantStore((s) => s.setOpen);
  const setExpanded = useAssistantStore((s) => s.setExpanded);
  const launcher = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const panelId = useId();

  useEffect(() => { if (open) input.current?.focus(); }, [open]);
  // Keep the newest answer in view.
  useEffect(() => { log.current?.scrollTo?.({ top: log.current.scrollHeight }); }, [chat.history.length, chat.pending, open]);

  if (!chat.userId) return null;

  const minimise = () => { setOpen(false); launcher.current?.focus(); };
  const close = () => { chat.clear(); setExpanded(false); minimise(); };

  // Portalled: the page column animates with a transform, which would pin a fixed child to it.
  return createPortal(
    <div className="pointer-events-none fixed bottom-4 right-4 z-40 flex flex-col items-end gap-3 print:hidden">
      {open && (
        <section id={panelId} role="dialog" aria-modal="false" aria-label="Sanket AI" data-expanded={String(expanded)}
          onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); minimise(); } }}
          className={clsx(
            "pointer-events-auto flex flex-col overflow-hidden rounded-2xl border border-line text-sm shadow-2xl surface-glass-strong animate-fade-in",
            expanded ? "h-[min(800px,calc(100dvh-6rem))] w-[min(720px,calc(100vw-2rem))]" : "h-[min(600px,calc(100dvh-6rem))] w-[min(380px,calc(100vw-2rem))]",
          )}>
          <header className="flex items-center gap-2 border-b border-line px-4 py-3">
            <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-accent text-accent-fg"><Sparkles size={16} /></span>
            <div className="min-w-0 flex-1">
              <h2 className="font-heading text-sm font-semibold text-content">Sanket AI</h2>
              <p className="truncate text-xs text-content-muted">Looking at: {context.label}</p>
            </div>
            <HeaderButton label={expanded ? "Shrink assistant" : "Expand assistant"} onClick={() => setExpanded(!expanded)}>
              {expanded ? <Minimize2 size={15} aria-hidden="true" /> : <Maximize2 size={15} aria-hidden="true" />}
            </HeaderButton>
            <HeaderButton label="Minimise assistant" onClick={minimise}><Minus size={16} aria-hidden="true" /></HeaderButton>
            <HeaderButton label="Close and end conversation" onClick={close}><X size={16} aria-hidden="true" /></HeaderButton>
          </header>

          <div ref={log} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
            {chat.history.length === 0 ? (
              <div className="space-y-3">
                <p className="text-content-muted">Read-only answers from your sales, stock, trends and saved forecasts. Each answer cites its source; product names are never sent to the AI.</p>
                <p className="t-label">Suggested for {context.label}</p>
                <ul className="space-y-2">
                  {context.suggestions.map((question) => (
                    <li key={question}>
                      <button type="button" aria-label={`Ask: ${question}`} disabled={chat.pending} onClick={() => void chat.ask(question, context.page)}
                        className="focus-ring w-full rounded-xl border border-line bg-surface-2 px-3 py-2 text-left text-content transition-colors duration-fast ease-standard hover:border-accent hover:text-accent disabled:opacity-50">
                        {question}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : <Conversation history={chat.history} />}
            <ChatStatus pending={chat.pending} error={chat.error} />
          </div>

          <div className="border-t border-line p-3">
            <AskForm inputRef={input} pending={chat.pending} onAsk={(question) => void chat.ask(question, context.page)} onCancel={chat.cancel} />
          </div>
        </section>
      )}

      <button ref={launcher} type="button" aria-label={open ? "Minimise Sanket AI" : "Open Sanket AI"} aria-expanded={open} aria-controls={open ? panelId : undefined}
        onClick={() => (open ? minimise() : setOpen(true))}
        className="pointer-events-auto relative grid h-12 w-12 place-items-center rounded-full bg-accent text-accent-fg shadow-lg transition-transform duration-fast ease-standard hover:scale-105 focus-ring">
        <Sparkles size={20} aria-hidden="true" />
        {!open && (chat.history.length > 0 || chat.pending) && <span aria-hidden="true" className="absolute right-0.5 top-0.5 h-2.5 w-2.5 rounded-full border-2 border-surface bg-emerald-500" />}
      </button>
    </div>,
    document.body,
  );
}
