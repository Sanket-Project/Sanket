import clsx from "clsx";
import { useState, type ReactNode } from "react";
import { ChevronDown } from "./icons";

const PREFIX = "sanket.disclosure.";

function readSaved(key?: string): boolean | null {
  if (!key) return null;
  try {
    const value = localStorage.getItem(PREFIX + key);
    return value === "open" ? true : value === "closed" ? false : null;
  } catch {
    return null; // storage blocked: fall back to the default
  }
}

function save(key: string | undefined, open: boolean) {
  if (!key) return;
  try { localStorage.setItem(PREFIX + key, open ? "open" : "closed"); } catch { /* storage blocked: this view still works */ }
}

/** A frosted accordion row for secondary content. The closed row always says what it holds. */
export function Disclosure({ title, summary, persistKey, defaultOpen = false, headingLevel = 3, className, children }: {
  title: ReactNode;
  summary?: ReactNode;
  persistKey?: string;
  defaultOpen?: boolean;
  headingLevel?: 2 | 3;
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(() => readSaved(persistKey) ?? defaultOpen);
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <details
      open={open}
      onToggle={(event) => { const next = event.currentTarget.open; setOpen(next); save(persistKey, next); }}
      className={clsx("group min-w-0 rounded-2xl surface-glass", className)}
    >
      <summary className="focus-ring flex cursor-pointer list-none items-center gap-3 rounded-2xl px-5 py-3.5 [&::-webkit-details-marker]:hidden">
        <ChevronDown size={16} aria-hidden="true" className="shrink-0 -rotate-90 text-content-subtle transition-transform duration-base ease-standard group-open:rotate-0" />
        <Heading className="t-card min-w-0">{title}</Heading>
        {summary != null && <span className="ml-auto min-w-0 truncate pl-3 text-right text-xs text-content-muted">{summary}</span>}
      </summary>
      <div className="border-t border-line px-5 pb-5 pt-4">{children}</div>
    </details>
  );
}
