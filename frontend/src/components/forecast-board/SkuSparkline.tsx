import { useState, type MouseEvent } from "react";
import { format, parseISO } from "date-fns";
import type { BoardCard } from "@/api/forecastBoard";
import { fmtNumber } from "@/utils/format";

const W = 240;
const H = 52;
const PAD = 4;

/** Past sales solid, forecast dashed, likely range shaded. Exact weeks live in the pop-up. */
export function SkuSparkline({ history, forecast, label }: Pick<BoardCard, "history" | "forecast"> & { label: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const points = [
    ...history.map((p) => ({ week: p.week, value: p.units, estimate: false })),
    ...forecast.map((p) => ({ week: p.week, value: p.p50, estimate: true })),
  ];
  if (!points.length) return <p className="grid h-[52px] place-items-center text-xs text-content-muted">No sales or forecast yet</p>;

  const top = Math.max(1, ...history.map((p) => p.units), ...forecast.map((p) => p.p90));
  const x = (i: number) => (points.length === 1 ? W / 2 : (i / (points.length - 1)) * W);
  const y = (value: number) => H - PAD - (value / top) * (H - PAD * 2);
  const line = (values: number[], offset: number) => values.map((value, i) => `${x(i + offset).toFixed(1)},${y(value).toFixed(1)}`).join(" ");
  const start = history.length;
  const band = [...forecast.map((p, i) => `${x(start + i).toFixed(1)},${y(p.p90).toFixed(1)}`),
    ...forecast.map((p, i) => `${x(start + i).toFixed(1)},${y(p.p10).toFixed(1)}`).reverse()].join(" ");
  const onMove = (event: MouseEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const share = box.width ? (event.clientX - box.left) / box.width : 0;
    setHover(Math.min(points.length - 1, Math.max(0, Math.round(share * (points.length - 1)))));
  };
  const shown = hover == null ? null : points[hover];

  return (
    <div role="img" aria-label={label} className="relative" onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" aria-hidden="true">
        {forecast.length > 1 && <polygon data-series="range" points={band} fill="var(--chart-forecast)" fillOpacity={0.14} />}
        {history.length > 1 && <polyline data-series="past" points={line(history.map((p) => p.units), 0)} fill="none" stroke="var(--chart-actual)" strokeWidth={2} vectorEffect="non-scaling-stroke" />}
        {forecast.length > 1 && <polyline data-series="forecast" points={line(forecast.map((p) => p.p50), start)} fill="none" stroke="var(--chart-forecast)" strokeWidth={2} strokeDasharray="5 4" vectorEffect="non-scaling-stroke" />}
        {history.length === 1 && <circle data-series="past" cx={x(0)} cy={y(history[0].units)} r={3} fill="var(--chart-actual)" />}
        {forecast.length === 1 && <circle data-series="forecast" cx={x(start)} cy={y(forecast[0].p50)} r={3} fill="var(--chart-forecast)" />}
      </svg>
      {shown && <p aria-hidden="true" className="pointer-events-none absolute -top-2 right-0 rounded bg-surface-2 px-1.5 py-0.5 text-[11px] text-content shadow-sm">
        Week of {format(parseISO(shown.week), "d MMM")} · {shown.estimate ? "about " : ""}{fmtNumber(shown.value)} units
      </p>}
    </div>
  );
}
