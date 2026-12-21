import clsx from "clsx";
import { useId, type ReactNode } from "react";

type Props = {
  step: number;
  title: string;
  /** Keep the name for screen readers only. */
  hideTitle?: boolean;
  /**
   * One line on what the section is for. Given, the label drops the step number for an accent
   * bar, the title and this hint on one line (the Forecasts page style).
   */
  hint?: string;
  className?: string;
  children: ReactNode;
};

/** A numbered step in a page's order of operations ("1 · What we predict"). */
export function StepSection({ step, title, hideTitle, hint, className, children }: Props) {
  const id = useId();
  const heading = hideTitle ? (
    <h2 id={id} className="sr-only">{title}</h2>
  ) : hint ? (
    <h2 className="flex min-w-0 items-center gap-2 pl-0.5">
      <span aria-hidden="true" className="h-4 w-1 shrink-0 rounded-full bg-gradient-to-b from-accent to-accent/40" />
      <span id={id} className="text-sm font-semibold tracking-tight text-content">{title}</span>
      <span aria-hidden="true" className="h-1 w-1 shrink-0 rounded-full bg-content-subtle/50" />
      <span className="truncate text-xs font-normal text-content-subtle">{hint}</span>
    </h2>
  ) : (
    <h2 id={id} className="flex items-center gap-2 text-xs font-semibold text-content-subtle">
      <span aria-hidden="true" className="grid h-5 w-5 place-items-center rounded-full bg-accent text-[11px] font-bold text-accent-fg">{step}</span>
      {title}
    </h2>
  );
  return (
    <section aria-labelledby={id} className={clsx("min-w-0 space-y-1.5", className)}>
      {heading}
      {children}
    </section>
  );
}
