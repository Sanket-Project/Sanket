import clsx from "clsx";
import { TrendingDown, TrendingUp, Minus } from "lucide-react";

interface CategoryItem {
  category: string;
  count: number;
  trend?: "up" | "down" | "flat";
  share?: number; // 0–100
}

interface Props {
  data: CategoryItem[];
  accent?: string;
  title?: string;
}

const TIER_COLORS = ["#7c3aed", "#a855f7", "#c084fc", "#ddd6fe", "#ede9fe"];

function computeShares(data: CategoryItem[]): CategoryItem[] {
  const total = data.reduce((s, d) => s + d.count, 0) || 1;
  return data.map((d) => ({ ...d, share: Math.round((d.count / total) * 100) }));
}

export const RankedCategories = ({ data, accent = "#7c3aed", title }: Props) => {
  if (!data.length) {
    return (
      <div className="text-center text-slate-500 dark:text-slate-400 py-8 text-sm">
        No category data yet.
      </div>
    );
  }

  const sorted = [...computeShares(data)].sort((a, b) => b.count - a.count).slice(0, 7);
  const max = sorted[0]?.count || 1;

  return (
    <div className="space-y-2.5">
      {title && (
        <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400 dark:text-slate-500 mb-3">
          {title}
        </p>
      )}
      {sorted.map((item, i) => {
        const pct = (item.count / max) * 100;
        const tierColor = TIER_COLORS[Math.min(i, TIER_COLORS.length - 1)];
        const barColor = i === 0 ? accent : tierColor;

        return (
          <div key={item.category} className="group">
            <div className="flex items-center justify-between mb-1">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="text-[10px] font-bold w-4 text-right shrink-0"
                  style={{ color: barColor }}
                >
                  {i + 1}
                </span>
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 truncate">
                  {item.category}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0 ml-2">
                {item.trend && (
                  <span
                    className={clsx(
                      "text-[10px] font-bold",
                      item.trend === "up"
                        ? "text-emerald-600 dark:text-emerald-400"
                        : item.trend === "down"
                        ? "text-rose-500 dark:text-rose-400"
                        : "text-slate-400"
                    )}
                  >
                    {item.trend === "up" ? (
                      <TrendingUp size={11} />
                    ) : item.trend === "down" ? (
                      <TrendingDown size={11} />
                    ) : (
                      <Minus size={11} />
                    )}
                  </span>
                )}
                <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                  {item.share}%
                </span>
              </div>
            </div>

            {/* Progress bar */}
            <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-700/60 overflow-hidden">
              <div
                className="h-1.5 rounded-full animate-bar-grow"
                style={{
                  width: `${pct}%`,
                  background: barColor,
                  animationDelay: `${i * 60}ms`,
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
};
