import { useId, useState, type MouseEvent } from "react";
import { format, parseISO } from "date-fns";
import type { BoardCard } from "@/api/forecastBoard";
import { fmtNumber } from "@/utils/format";

const W = 240;
const H = 64;
const PAD = 4;

/**
 * Past sales solid over a soft fill, forecast dashed with its likely range shaded, a "Now" line
 * between them and the top of the scale in units a week. Exact weeks live in the pop-up.
 */
export function SkuSparkline({ history, forecast, label }: Pick<BoardCard, "history" | "forecast"> & { label: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const fillId = `spark-fill-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const points = [
    ...history.map((p) => ({ week: p.week, value: p.units, estimate: false })),
    ...forecast.map((p) => ({ week: p.week, value: p.p50, estimate: true })),
  ];
  if (!points.length) return <p className="grid h-16 place-items-center text-xs text-content-muted">No sales or forecast yet</p>;

  const top = Math.max(1, ...history.map((p) => p.units), ...forecast.map((p) => p.p90));
  const x = (i: number) => (points.length === 1 ? W / 2 : (i / (points.length - 1)) * W);
  const y = (value: number) => H - PAD - (value / top) * (H - PAD * 2);
  const line = (values: number[], offset: number) => values.map((value, i) => `${x(i + offset).toFixed(1)},${y(value).toFixed(1)}`).join(" ");
  const start = history.length;
  const band = [...forecast.map((p, i) => `${x(start + i).toFixed(1)},${y(p.p90).toFixed(1)}`),
    ...forecast.map((p, i) => `${x(start + i).toFixed(1)},${y(p.p10).toFixed(1)}`).reverse()].join(" ");
  const pastLine = line(history.map((p) => p.units), 0);
  const pastArea = history.length > 1 ? `${x(0).toFixed(1)},${H} ${pastLine} ${x(start - 1).toFixed(1)},${H}` : "";
  const joined = history.length > 0 && forecast.length > 0;
  const nowX = joined ? (x(start - 1) + x(start)) / 2 : null;
  const onMove = (event: MouseEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const share = box.width ? (event.clientX - box.left) / box.width : 0;
    setHover(Math.min(points.length - 1, Math.max(0, Math.round(share * (points.length - 1)))));
  };
  const shown = hover == null ? null : points[hover];

  return (
    <div role="img" aria-label={label} className="relative" onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--chart-actual)" stopOpacity={0.32} />
            <stop offset="100%" stopColor="var(--chart-actual)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <line x1={0} x2={W} y1={H - PAD} y2={H - PAD} stroke="var(--line, currentColor)" strokeOpacity={0.25} vectorEffect="non-scaling-stroke" />
        {nowX != null && <line data-series="now" x1={nowX} x2={nowX} y1={0} y2={H} stroke="currentColor" strokeOpacity={0.3} strokeDasharray="2 3" vectorEffect="non-scaling-stroke" />}
        {pastArea && <polygon data-series="past-area" points={pastArea} fill={`url(#${fillId})`} />}
        {forecast.length > 1 && <polygon data-series="range" points={band} fill="var(--chart-forecast)" fillOpacity={0.14} />}
        {history.length > 1 && <polyline data-series="past" points={pastLine} fill="none" stroke="var(--chart-actual)" strokeWidth={2.25} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
        {joined && <line data-series="bridge" x1={x(start - 1)} y1={y(history[start - 1].units)} x2={x(start)} y2={y(forecast[0].p50)} stroke="var(--chart-forecast)" strokeWidth={1.5} strokeDasharray="2 3" vectorEffect="non-scaling-stroke" />}
        {forecast.length > 1 && <polyline data-series="forecast" points={line(forecast.map((p) => p.p50), start)} fill="none" stroke="var(--chart-forecast)" strokeWidth={2} strokeDasharray="5 4" vectorEffect="non-scaling-stroke" />}
        {history.length === 1 && <circle data-series="past" cx={x(0)} cy={y(history[0].units)} r={3} fill="var(--chart-actual)" />}
        {forecast.length === 1 && <circle data-series="forecast" cx={x(start)} cy={y(forecast[0].p50)} r={3} fill="var(--chart-forecast)" />}
      </svg>
      <span aria-hidden="true" className="pointer-events-none absolute left-0 top-0 text-[10px] leading-none tabular-nums text-content-subtle">{fmtNumber(Math.round(top))}/wk</span>
      {nowX != null && <span aria-hidden="true" style={{ left: `${(nowX / W) * 100}%` }}
        className="pointer-events-none absolute top-0 flex -translate-x-1/2 gap-3 text-[10px] font-medium leading-none">
        <span className="text-[var(--chart-actual)]">Past</span><span className="text-[var(--chart-forecast)]">Next</span>
      </span>}
      {shown && <p aria-hidden="true" className="pointer-events-none absolute -top-2 right-0 rounded bg-surface-2 px-1.5 py-0.5 text-[11px] text-content shadow-sm">
        Week of {format(parseISO(shown.week), "d MMM")} · {shown.estimate ? "about " : ""}{fmtNumber(shown.value)} units
      </p>}
    </div>
  );
}
