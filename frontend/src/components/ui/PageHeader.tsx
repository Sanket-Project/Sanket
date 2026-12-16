import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { usePageActionsSlot } from "./PageActions";

interface Props {
  title: string;
  /** Kept for callers; no longer shown (the top bar's breadcrumb and workspace badge carry it). */
  eyebrow?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  /** Kept for callers: every header is now compact. */
  compact?: boolean;
}

/**
 * The Dashboard's heading rhythm on every page: the top bar's breadcrumb already names the page,
 * so the title and description are for screen readers. The page's actions go into its main card
 * when that card marks a spot (PageActionsSlot); otherwise they keep one slim row here.
 */
export const PageHeader = ({ title, description, actions }: Props) => {
  const slot = usePageActionsSlot();
  const group = actions
    ? <div role="group" aria-label={`${title} actions`} className="flex max-w-full flex-wrap items-center justify-end gap-2">{actions}</div>
    : null;
  const inline = group && !slot;
  return (
    <header className={inline ? "flex min-w-0 flex-wrap items-center justify-end gap-2" : "sr-only"}>
      <h1 className="sr-only">{title}</h1>
      {description && <p className="sr-only">{description}</p>}
      {inline ? group : group && slot ? createPortal(group, slot) : null}
    </header>
  );
};
