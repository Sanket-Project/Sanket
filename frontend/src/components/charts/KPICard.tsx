import clsx from "clsx";
import type { ReactNode } from "react";
import { TrendingDown, TrendingUp } from "lucide-react";

interface Props {
  label: string;
  value: ReactNode;
  delta?: number; // fractional e.g. 0.063 = +6.3%
  icon?: ReactNode;
  tone?: "default" | "warning" | "danger" | "success";
  subtitle?: string;
  sparkPoints?: number[]; // 7 data points for mini sparkline
}

// Tone → visual properties
const TONE_MAP = {
  default: {
    gradient: "from-violet-500/8 to-indigo-500/4",
    dot: "bg-emerald-400",
    dotLabel: "Healthy",
  },
  warning: {
    gradient: "from-amber-500/10 to-amber-400/4",
    dot: "bg-amber-400",
    dotLabel: "Attention",
  },
  danger: {
    gradient: "from-rose-500/12 to-rose-400/4",
    dot: "bg-rose-500",
    dotLabel: "Alert",
  },
  success: {
    gradient: "from-emerald-500/10 to-teal-500/4",
    dot: "bg-emerald-500",
    dotLabel: "Good",
  },
};

// Build an SVG polyline path from a list of 7 values
function buildSparkPath(pts: number[]): string {
  if (pts.length < 2) return "";
  const min = Math.min(...pts);
  const max = Math.max(...pts);
  const range = max - min || 1;
  const w = 100;
  const h = 28;
  const pad = 2;
  const coords = pts.map((v, i) => {
    const x = pad + (i / (pts.length - 1)) * (w - pad * 2);
    const y = h - pad - ((v - min) / range) * (h - pad * 2);
    return `${x},${y}`;
  });
  return `M${coords.join(" L")}`;
}

// Default random-looking upward curve when no points provided
const UP_PATH = "M2,22 C14,16 28,20 42,11 C58,5 72,14 88,7 L100,5";
const DOWN_PATH = "M2,5 C14,11 28,8 42,17 C58,22 72,14 88,22 L100,24";

export const KPICard = ({
  label,
  value,
  delta,
  icon,
  tone = "default",
  subtitle,
  sparkPoints,
}: Props) => {
  const { gradient, dot } = TONE_MAP[tone];
  const isUp = delta == null || delta >= 0;
  const sparkColor = isUp ? "#10b981" : "#ef4444";
  const sparkPath = sparkPoints ? buildSparkPath(sparkPoints) : isUp ? UP_PATH : DOWN_PATH;

  return (
    <div className="relative glass rounded-2xl p-5 overflow-hidden card-hover-premium group">
      {/* Gradient tint overlay */}
      <div className={clsx("absolute inset-0 bg-gradient-to-br pointer-events-none", gradient)} />

      <div className="relative">
        {/* Header row */}
        <div className="flex items-center justify-between mb-3">
          <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500 dark:text-slate-400">
            {label}
          </span>
          <div className="flex items-center gap-2">
            {/* Status dot */}
            <span className={clsx("h-2 w-2 rounded-full shrink-0", dot)} />
            {icon && (
              <div className="text-slate-400 dark:text-slate-500">{icon}</div>
            )}
          </div>
        </div>

        {/* Value */}
        <div className="text-3xl font-black text-slate-900 dark:text-white tracking-tight leading-none">
          {value}
        </div>

        {subtitle && (
          <p className="text-[10px] text-slate-400 dark:text-slate-500 mt-1 font-medium">
            {subtitle}
          </p>
        )}

        {/* Sparkline */}
        <div className="h-7 mt-3">
          <svg
            viewBox="0 0 100 28"
            className="w-full h-full"
            preserveAspectRatio="none"
          >
            {/* Fill area */}
            <defs>
              <linearGradient id={`spark-fill-${label}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={sparkColor} stopOpacity={0.25} />
                <stop offset="100%" stopColor={sparkColor} stopOpacity={0} />
              </linearGradient>
            </defs>
            <path
              d={`${sparkPath} L100,28 L0,28 Z`}
              fill={`url(#spark-fill-${label})`}
            />
            <path
              d={sparkPath}
              fill="none"
              stroke={sparkColor}
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="animate-draw-line"
            />
          </svg>
        </div>

        {/* Delta pill */}
        {delta != null && (
          <div
            className={clsx(
              "inline-flex items-center gap-1 mt-2 px-2 py-0.5 rounded-full text-[10px] font-bold",
              delta >= 0
                ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300"
                : "bg-rose-50 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300"
            )}
          >
            {delta >= 0 ? <TrendingUp size={10} /> : <TrendingDown size={10} />}
            {delta >= 0 ? "+" : ""}
            {(delta * 100).toFixed(1)}% vs prior
          </div>
        )}
      </div>
    </div>
  );
};
