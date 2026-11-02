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

const trendText = (pct: number | null) => (pct == null ? "No trend yet" : pct === 0 ? "Flat" : `${pct > 0 ? "+" : ""}${pct}%`);

export function SkuCard({ card, onWhy }: { card: BoardCard; onWhy: (card: BoardCard) => void }) {
  const title = cardTitle(card);
  const { advice } = card;
  return (
    <article aria-label={title} className="flex min-w-0 flex-col gap-1.5 rounded-2xl border border-line bg-surface p-4 shadow-sm">
      <h3 className="t-card break-words">{title}</h3>
      <p className="flex items-baseline justify-between gap-2 text-xs text-content-muted">
        <span className="min-w-0 truncate font-mono">{card.sku_code}</span>
        <span className="shrink-0 tabular-nums" title="Last 4 weeks against the 4 before">{trendText(card.trend_pct)}</span>
      </p>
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
