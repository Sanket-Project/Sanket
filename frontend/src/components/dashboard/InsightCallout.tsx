import type { ReactNode } from "react";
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

const TONES = {
  info: {
    border: "border-violet-200/80 dark:border-violet-700/40",
    bg: "from-violet-50/80 to-indigo-50/40 dark:from-violet-900/20 dark:to-indigo-900/10",
    badge: "bg-violet-100 text-violet-700 dark:bg-violet-900/50 dark:text-violet-300",
    bar: "#7c3aed",
    barBg: "rgba(124,58,237,0.12)",
    ctaBg: "bg-violet-600 hover:bg-violet-700",
    iconColor: "text-violet-600 dark:text-violet-400",
  },
  warning: {
    border: "border-amber-200/80 dark:border-amber-700/40",
    bg: "from-amber-50/80 to-yellow-50/40 dark:from-amber-900/20 dark:to-yellow-900/10",
    badge: "bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300",
    bar: "#f59e0b",
    barBg: "rgba(245,158,11,0.12)",
    ctaBg: "bg-amber-500 hover:bg-amber-600",
    iconColor: "text-amber-600 dark:text-amber-400",
  },
  success: {
    border: "border-emerald-200/80 dark:border-emerald-700/40",
    bg: "from-emerald-50/80 to-teal-50/40 dark:from-emerald-900/20 dark:to-teal-900/10",
    badge: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300",
    bar: "#10b981",
    barBg: "rgba(16,185,129,0.12)",
    ctaBg: "bg-emerald-600 hover:bg-emerald-700",
    iconColor: "text-emerald-600 dark:text-emerald-400",
  },
  danger: {
    border: "border-rose-200/80 dark:border-rose-700/40",
    bg: "from-rose-50/80 to-red-50/40 dark:from-rose-900/20 dark:to-red-900/10",
    badge: "bg-rose-100 text-rose-700 dark:bg-rose-900/50 dark:text-rose-300",
    bar: "#ef4444",
    barBg: "rgba(239,68,68,0.12)",
    ctaBg: "bg-rose-600 hover:bg-rose-700",
    iconColor: "text-rose-600 dark:text-rose-400",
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

  return (
    <div
      className={clsx(
        "rounded-2xl border bg-gradient-to-br p-4 flex items-center gap-4",
        t.border,
        t.bg
      )}
    >
      {/* Icon */}
      <div className={clsx("shrink-0 h-10 w-10 rounded-xl flex items-center justify-center", t.iconColor)}
        style={{ background: t.barBg }}>
        {icon ?? <Zap size={18} />}
      </div>

      {/* Content */}
      <div className="flex-1 min-w-0">
        {category && (
          <span className={clsx("inline-block px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider mb-1.5", t.badge)}>
            {category}
          </span>
        )}
        <p className="text-sm font-semibold text-slate-800 dark:text-slate-100 leading-snug truncate">
          {insight}
        </p>
        {/* Confidence bar */}
        <div className="mt-2 flex items-center gap-2">
          <div
            className="h-1 flex-1 rounded-full max-w-[120px]"
            style={{ background: t.barBg }}
          >
            <div
              className="h-1 rounded-full transition-all duration-700"
              style={{ width: `${confidence}%`, background: t.bar }}
            />
          </div>
          <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">
            {confidence}% confidence
          </span>
        </div>
      </div>

      {/* CTA */}
      {onCta && (
        <button
          onClick={onCta}
          className={clsx(
            "shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white transition-all duration-200 active:scale-95",
            t.ctaBg
          )}
        >
          {ctaLabel}
          <ArrowRight size={12} />
        </button>
      )}
    </div>
  );
};
