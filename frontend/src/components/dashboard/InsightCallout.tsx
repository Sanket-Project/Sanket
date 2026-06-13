import type { ReactNode, CSSProperties } from "react";
import clsx from "clsx";
import { ArrowRight, Zap } from "lucide-react";

interface Props {
  insight: string;
  confidence: number; // 0–100
  category?: string;
  ctaLabel?: string;
  onCta?: () => void;
  tone?: "info" | "warning" | "success" | "danger";
  icon?: ReactNode;
}

// Semantic tones use fixed colors; "info" follows the active industry accent.
const TONES: Record<
  NonNullable<Props["tone"]>,
  { wrap: string; badge: string; iconWrap: string; bar: string; barTrack: string; cta: string; useAccent?: boolean }
> = {
  info: {
    wrap: "border-line bg-surface",
    badge: "",
    iconWrap: "",
    bar: "var(--accent)",
    barTrack: "var(--accent-soft)",
    cta: "",
    useAccent: true,
  },
  warning: {
    wrap: "border-amber-200 bg-amber-50/60 dark:border-amber-500/30 dark:bg-amber-500/10",
    badge: "bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300",
    iconWrap: "bg-amber-100 text-amber-600 dark:bg-amber-500/20 dark:text-amber-300",
    bar: "#f59e0b",
    barTrack: "rgba(245,158,11,0.16)",
    cta: "bg-amber-500 hover:bg-amber-600",
  },
  success: {
    wrap: "border-emerald-200 bg-emerald-50/60 dark:border-emerald-500/30 dark:bg-emerald-500/10",
    badge: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300",
    iconWrap: "bg-emerald-100 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-300",
    bar: "#10b981",
    barTrack: "rgba(16,185,129,0.16)",
    cta: "bg-emerald-600 hover:bg-emerald-700",
  },
  danger: {
    wrap: "border-rose-200 bg-rose-50/60 dark:border-rose-500/30 dark:bg-rose-500/10",
    badge: "bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300",
    iconWrap: "bg-rose-100 text-rose-600 dark:bg-rose-500/20 dark:text-rose-300",
    bar: "#ef4444",
    barTrack: "rgba(239,68,68,0.16)",
    cta: "bg-rose-600 hover:bg-rose-700",
  },
};

export const InsightCallout = ({
  insight,
  confidence,
  category,
  ctaLabel = "View Details",
  onCta,
  tone = "info",
  icon,
}: Props) => {
  const t = TONES[tone];
  const accentStyle: CSSProperties | undefined = t.useAccent
    ? { background: "var(--accent-soft)", color: "var(--accent)" }
    : undefined;

  return (
    <div className={clsx("rounded-2xl border p-4 flex items-center gap-4 shadow-sm", t.wrap)}>
      {/* Icon */}
      <div
        className={clsx("shrink-0 h-10 w-10 rounded-xl grid place-items-center", t.iconWrap)}
        style={accentStyle}
      >
        {icon ?? <Zap size={18} />}
      </div>

      {/* Content */}
      <div className="flex-1 min-w-0">
        {category && (
          <span
            className={clsx(
              "inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold uppercase tracking-wider mb-1.5",
              t.badge,
            )}
            style={accentStyle}
          >
            {category}
          </span>
        )}
        <p className="text-sm font-semibold text-content leading-snug">{insight}</p>
        <div className="mt-2 flex items-center gap-2">
          <div className="h-1.5 flex-1 rounded-full max-w-[140px]" style={{ background: t.barTrack }}>
            <div
              className="h-1.5 rounded-full transition-all duration-700"
              style={{ width: `${confidence}%`, background: t.bar }}
            />
          </div>
          <span className="text-xs font-medium text-content-subtle whitespace-nowrap tabular-figs">
            {confidence}% confidence
          </span>
        </div>
      </div>

      {/* CTA */}
      {onCta && (
        <button
          onClick={onCta}
          className={clsx(
            "shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-white transition-all duration-150 tactile-press",
            !t.useAccent && t.cta,
          )}
          style={t.useAccent ? { background: "var(--accent)" } : undefined}
        >
          {ctaLabel}
          <ArrowRight size={13} />
        </button>
      )}
    </div>
  );
};
