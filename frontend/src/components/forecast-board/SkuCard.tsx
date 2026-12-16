import type { BoardCard } from "@/api/forecastBoard";
import { fmtNumber } from "@/utils/format";
import { SkuSparkline } from "./SkuSparkline";

export const cardTitle = (card: Pick<BoardCard, "product_name" | "variant">) =>
  card.variant ? `${card.product_name}, ${card.variant}` : card.product_name;

function chartLabel(card: BoardCard) {
  const last = card.history.at(-1);
  const next = card.forecast[0];
  const past = last ? `Sold ${fmtNumber(last.units)} units last week.` : "No sales recorded yet.";
  return `${past} ${next ? `Expected about ${fmtNumber(next.p50)} units next.` : "No forecast yet."}`;
}

/** Words for no trend or a flat one; a moving trend shows as an arrow and a size. */
const trendText = (pct: number | null) => (pct == null ? "No trend yet" : pct === 0 ? "Flat" : `${pct > 0 ? "+" : ""}${pct}%`);

type Tone = "up" | "down" | "flat" | "none";
const toneOf = (pct: number | null): Tone => (pct == null ? "none" : pct > 0 ? "up" : pct < 0 ? "down" : "flat");
const tint = (color: string, pct: number) => `color-mix(in srgb, ${color} ${pct}%, transparent)`;
const TONE_STYLE: Record<Tone, { color: string; background: string }> = {
  up: { color: "var(--success)", background: tint("var(--success)", 12) },
  down: { color: "var(--danger)", background: tint("var(--danger)", 12) },
  flat: { color: "var(--text-muted)", background: tint("currentColor", 8) },
  none: { color: "var(--text-muted)", background: tint("currentColor", 8) },
};
const ARROW: Record<Tone, string> = { up: "↑", down: "↓", flat: "→", none: "" };

/** Last 4 weeks against the 4 before, coloured so the direction reads before the number. */
function TrendChip({ pct }: { pct: number | null }) {
  const tone = toneOf(pct);
  return (
    <span data-testid="sku-trend" data-tone={tone} title="Last 4 weeks against the 4 before"
      style={TONE_STYLE[tone]} className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums">
      {ARROW[tone] && <span aria-hidden="true">{ARROW[tone]}</span>}
      <span>{tone === "up" || tone === "down" ? <><span className="sr-only">{pct! > 0 ? "up " : "down "}</span>{Math.abs(pct!)}%</> : trendText(pct)}</span>
      {tone !== "none" && <span className="font-normal opacity-80">vs prior 4 wks</span>}
    </span>
  );
}

const wks = (n: number) => `${n} ${n === 1 ? "wk" : "wks"}`;

/** "Last 12 wks 42 sold → Next 12 wks ~18 expected", in the chart's own colours. */
function SalesSummary({ card }: { card: BoardCard }) {
  if (!card.history.length && !card.forecast.length) return null;
  const sold = card.history.reduce((sum, p) => sum + p.units, 0);
  const expected = card.forecast.reduce((sum, p) => sum + p.p50, 0);
  return (
    <div data-testid="sku-summary" className="flex items-stretch gap-2 text-xs">
      {card.history.length > 0 && <p className="flex-1 rounded-lg px-2 py-1" style={{ background: tint("var(--chart-actual)", 10) }}>
        <span className="block text-[10px] uppercase tracking-wide text-content-subtle">Last {wks(card.history.length)}</span>
        <span className="font-semibold tabular-nums text-[var(--chart-actual)]">{fmtNumber(Math.round(sold))} sold</span>
      </p>}
      {card.forecast.length > 0 && <p className="flex-1 rounded-lg px-2 py-1" style={{ background: tint("var(--chart-forecast)", 10) }}>
        <span className="block text-[10px] uppercase tracking-wide text-content-subtle">Next {wks(card.forecast.length)}</span>
        <span className="font-semibold tabular-nums text-[var(--chart-forecast)]">~{fmtNumber(Math.round(expected))} expected</span>
      </p>}
    </div>
  );
}

export function SkuCard({ card, onWhy }: { card: BoardCard; onWhy: (card: BoardCard) => void }) {
  const title = cardTitle(card);
  const { advice } = card;
  return (
    <article aria-label={title} className="flex min-w-0 flex-col gap-1.5 rounded-2xl surface-glass p-4">
      <h3 className="t-card break-words">{title}</h3>
      <p className="flex items-center justify-between gap-2 text-xs text-content-muted">
        <span className="min-w-0 truncate font-mono">{card.sku_code}</span>
        <TrendChip pct={card.trend_pct} />
      </p>
      <SalesSummary card={card} />
      <SkuSparkline history={card.history} forecast={card.forecast} label={chartLabel(card)} />
      <p className="text-sm font-medium leading-snug text-content">{advice.text}</p>
      {advice.note && <p className="text-xs leading-relaxed text-content-muted">{advice.note}</p>}
      {advice.more_actions > 0 && <p className="text-xs text-content-muted">+{advice.more_actions} more {advice.more_actions === 1 ? "action" : "actions"}</p>}
      <button type="button" aria-label={`Why this advice? ${title}`} onClick={() => onWhy(card)}
        className="focus-ring mt-auto self-start rounded pt-1 text-left text-xs font-medium text-accent underline underline-offset-2">
        Why this advice?
      </button>
    </article>
  );
}
