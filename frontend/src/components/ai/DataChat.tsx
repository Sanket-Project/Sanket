import { useState, type RefObject } from "react";
import { Link } from "react-router";
import type { DataAnswer } from "@/api/aiInteractive";
import { Button } from "@/components/ui/Button";
import { ArrowUp } from "@/components/ui/icons";
import type { Exchange } from "@/stores/assistant";
import { useAssistantChat } from "./useAssistantChat";

function unavailableMessage(answer: DataAnswer) {
  if (answer.state === "disabled") return "Sanket AI is turned off for this workspace. An owner or admin can enable data questions in Settings > AI assistance.";
  if (answer.state === "policy_blocked" && answer.reason === "sharing_disabled") return "Data questions require aggregate data sharing. An owner or admin can enable it in Settings > AI assistance.";
  return "AI answer unavailable. Open the source pages to review your data.";
}

const allowedSources = new Set(["/dashboard", "/inventory", "/forecasts", "/trends", "/skus", "/products"]);
export function Conversation({ history }: { history: Exchange[] }) {
  return (
    <div role="log" aria-live="polite" aria-label="Data answers" className="space-y-3">
      {history.map(({ question, answer }, index) => (
        <article key={index} className="space-y-2 rounded-xl border border-line p-3">
          <p className="font-medium">{question}</p>
          {answer.state === "success" ? <>
            <p className="text-xs text-content-subtle">AI-generated</p>
            {answer.blocks.map((block, i) => (
              <div key={i}>
                <p>{block.text}</p>
                <div className="flex flex-wrap gap-3">
                  {block.sources.filter((source) => allowedSources.has(source.href) || /^\/skus\/[0-9a-f-]{36}$/.test(source.href)).map((source) => (
                    <Link key={source.fact_id} className="text-xs text-accent underline underline-offset-4"
                      to={source.href === "/dashboard" ? "/workspace" : `/workspace${source.href}`}>Source: {source.href.slice(1)}</Link>
                  ))}
                </div>
              </div>
            ))}
          </> : <p>{answer.state === "no_data" ? answer.message || "I don't have data for that in this workspace." : unavailableMessage(answer)}</p>}
        </article>
      ))}
    </div>
  );
}

export function ChatStatus({ pending, error }: { pending: boolean; error: boolean }) {
  return <>
    {pending && <p role="status" className="text-content-muted">Reading your workspace sources…</p>}
    {error && <p role="alert">AI answer unavailable. Try again or open the source pages.</p>}
  </>;
}

/** The question field shared by the dashboard card and the floating assistant. */
export function AskForm({ pending, onAsk, onCancel, inputRef }: {
  pending: boolean; onAsk: (question: string) => void; onCancel: () => void; inputRef?: RefObject<HTMLInputElement | null>;
}) {
  const [text, setText] = useState("");
  const ready = !pending && text.trim().length >= 3;
  return (
    <form className="flex items-center gap-2 rounded-full border border-line bg-surface-2 py-1.5 pl-4 pr-1.5 focus-within:border-accent focus-within:shadow-[0_0_0_3px_var(--accent-ring)]"
      onSubmit={(event) => { event.preventDefault(); if (ready) { onAsk(text.trim()); setText(""); } }}>
      <input ref={inputRef} aria-label="Ask Sanket AI about your data" placeholder="Ask me anything…" className="min-w-0 flex-1 bg-transparent text-content outline-none placeholder:text-content-subtle"
        maxLength={1500} minLength={3} required disabled={pending} value={text} onChange={(e) => setText(e.target.value)} />
      {pending && <Button size="sm" type="button" variant="ghost" onClick={onCancel}>Cancel question</Button>}
      <button type="submit" aria-label="Send question" disabled={!ready} className="focus-ring grid h-9 w-9 shrink-0 place-items-center rounded-full bg-accent text-white transition-opacity duration-fast ease-standard disabled:opacity-40"><ArrowUp size={16} aria-hidden="true" /></button>
    </form>
  );
}

/** The dashboard's always-open assistant tile. It shares its conversation with the floating assistant. */
export function DataChat(_props: { variant?: "card" }) {
  const chat = useAssistantChat();
  if (!chat.userId) return null;
  return <section aria-label="AI Assistant" className="flex min-w-0 flex-col rounded-2xl surface-glass p-5 text-sm">
    <h2 className="font-heading text-base font-semibold text-content">AI Assistant</h2>
    {chat.history.length ? <div className="mt-3 max-h-64 overflow-y-auto"><Conversation history={chat.history} /></div> : <div className="grid place-items-center gap-3 py-6 text-center">
      <span aria-hidden="true" className="h-16 w-16 rounded-full shadow-[0_10px_30px_-8px_var(--accent)]" style={{ background: "radial-gradient(circle at 32% 28%, var(--accent-soft), var(--accent) 62%, var(--chart-actual))" }} />
      <p className="max-w-[16rem] text-content-muted">Ask about sales, stock or forecasts. Answers are read-only and cite their source.</p>
    </div>}
    <div className="mt-2"><ChatStatus pending={chat.pending} error={chat.error} /></div>
    <div className="mt-3 flex items-center gap-2">
      <div className="min-w-0 flex-1"><AskForm pending={chat.pending} onAsk={(q) => void chat.ask(q, "dashboard")} onCancel={chat.cancel} /></div>
      {chat.history.length > 0 && !chat.pending && <Button size="sm" type="button" variant="ghost" onClick={chat.clear}>Clear</Button>}
    </div>
  </section>;
}
