import { useId, type ReactNode } from "react";

/**
 * One band of an analytics page (the Astryx dashboard pattern): a card whose title row carries an
 * accent bar, a one-line subtitle saying what the band shows, and the band's own controls.
 * Named by its title, so it reads as a region.
 */
export function BandCard({ title, subtitle, actions, children }: {
  title: string; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="min-w-0 rounded-2xl surface-glass p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-content">
            <span aria-hidden="true" className="h-4 w-1 shrink-0 rounded-full bg-gradient-to-b from-accent to-accent/40" />
            <span id={id}>{title}</span>
          </h2>
          {subtitle && <p className="mt-0.5 text-xs text-content-subtle">{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center justify-end gap-2">{actions}</div>}
      </div>
      <div className="mt-3 min-w-0">{children}</div>
    </section>
  );
}
