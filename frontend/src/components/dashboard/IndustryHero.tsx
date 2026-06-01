import type { ReactNode } from "react";
import clsx from "clsx";

interface Props {
  industry: "agrocenter" | "electronics" | "fashion" | "pharma";
  label: string;
  title: string;
  subtitle: string;
  icon: ReactNode;
  horizonWeeks: number;
  models: string[];
  healthScore?: number; // 0–100
  extraBadge?: ReactNode;
}

const THEMES = {
  agrocenter: {
    gradient: "from-emerald-500 via-green-500 to-teal-600",
    glow: "rgba(16,185,129,0.18)",
    ring: "#10b981",
    ringBg: "rgba(16,185,129,0.10)",
    labelColor: "text-emerald-700 dark:text-emerald-400",
    badgeBg: "bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-900/30 dark:border-emerald-700/40 dark:text-emerald-300",
    iconBg: "from-emerald-500 to-teal-600",
  },
  electronics: {
    gradient: "from-cyan-500 via-sky-500 to-blue-600",
    glow: "rgba(6,182,212,0.18)",
    ring: "#06b6d4",
    ringBg: "rgba(6,182,212,0.10)",
    labelColor: "text-cyan-700 dark:text-cyan-400",
    badgeBg: "bg-cyan-50 border-cyan-200 text-cyan-700 dark:bg-cyan-900/30 dark:border-cyan-700/40 dark:text-cyan-300",
    iconBg: "from-cyan-500 to-blue-600",
  },
  fashion: {
    gradient: "from-pink-500 via-rose-500 to-fuchsia-600",
    glow: "rgba(236,72,153,0.18)",
    ring: "#ec4899",
    ringBg: "rgba(236,72,153,0.10)",
    labelColor: "text-pink-700 dark:text-pink-400",
    badgeBg: "bg-pink-50 border-pink-200 text-pink-700 dark:bg-pink-900/30 dark:border-pink-700/40 dark:text-pink-300",
    iconBg: "from-pink-500 to-fuchsia-600",
  },
  pharma: {
    gradient: "from-emerald-600 via-teal-500 to-cyan-600",
    glow: "rgba(16,185,129,0.18)",
    ring: "#10b981",
    ringBg: "rgba(16,185,129,0.10)",
    labelColor: "text-teal-700 dark:text-teal-400",
    badgeBg: "bg-teal-50 border-teal-200 text-teal-700 dark:bg-teal-900/30 dark:border-teal-700/40 dark:text-teal-300",
    iconBg: "from-teal-500 to-cyan-600",
  },
};

function HealthRing({ score, color, bg }: { score: number; color: string; bg: string }) {
  const r = 22;
  const circ = 2 * Math.PI * r;
  const dash = (score / 100) * circ;

  return (
    <div className="flex flex-col items-center gap-1">
      <div className="relative" style={{ width: 64, height: 64 }}>
        <svg width={64} height={64} viewBox="0 0 64 64">
          <circle cx={32} cy={32} r={r} fill="none" stroke={bg} strokeWidth={5} />
          <circle
            cx={32}
            cy={32}
            r={r}
            fill="none"
            stroke={color}
            strokeWidth={5}
            strokeLinecap="round"
            strokeDasharray={`${dash} ${circ}`}
            strokeDashoffset={circ * 0.25}
            style={{ transition: "stroke-dasharray 1.2s cubic-bezier(0.34,1.56,0.64,1)" }}
          />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="text-sm font-bold text-slate-800 dark:text-slate-100">{score}%</span>
        </div>
      </div>
      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
        Health
      </span>
    </div>
  );
}

export const IndustryHero = ({
  industry,
  label,
  title,
  subtitle,
  icon,
  horizonWeeks,
  models,
  healthScore = 82,
  extraBadge,
}: Props) => {
  const t = THEMES[industry];

  return (
    <div
      className="relative rounded-2xl overflow-hidden glass p-6"
      style={{ boxShadow: `0 8px 32px ${t.glow}, 0 1px 4px rgba(15,23,42,0.04)` }}
    >
      {/* Gradient accent bar */}
      <div className={clsx("absolute top-0 left-0 right-0 h-1 bg-gradient-to-r", t.gradient)} />

      {/* Background decoration */}
      <div
        className="absolute right-0 top-0 h-full w-72 opacity-[0.04] pointer-events-none"
        style={{
          background: `radial-gradient(ellipse at right center, ${t.ring} 0%, transparent 70%)`,
        }}
      />

      <div className="relative flex items-center justify-between gap-6">
        {/* Left: Icon + Text */}
        <div className="flex items-center gap-5">
          <div
            className={clsx(
              "h-14 w-14 rounded-2xl flex items-center justify-center text-white shrink-0",
              "bg-gradient-to-br shadow-lg",
              t.iconBg
            )}
            style={{ boxShadow: `0 8px 20px ${t.glow}` }}
          >
            <span className="scale-125">{icon}</span>
          </div>

          <div>
            <div className={clsx("text-[11px] font-bold uppercase tracking-widest mb-1", t.labelColor)}>
              {label}
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white leading-tight">
              {title}
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>
          </div>
        </div>

        {/* Right: Health ring + meta */}
        <div className="flex items-center gap-6 shrink-0">
          {/* Model badges */}
          <div className="hidden md:flex flex-col gap-2 items-end">
            <div className="flex flex-wrap gap-1.5 justify-end max-w-56">
              {models.slice(0, 4).map((m) => (
                <span
                  key={m}
                  className={clsx(
                    "px-2.5 py-0.5 rounded-full text-[10px] font-semibold border",
                    t.badgeBg
                  )}
                >
                  {m}
                </span>
              ))}
            </div>
            <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
              <span className="flex items-center gap-1">
                <span
                  className="inline-block h-1.5 w-1.5 rounded-full animate-pulse"
                  style={{ background: t.ring }}
                />
                {horizonWeeks}w horizon
              </span>
              {extraBadge}
            </div>
          </div>

          {/* Health score ring */}
          <HealthRing score={healthScore} color={t.ring} bg={t.ringBg} />
        </div>
      </div>
    </div>
  );
};
