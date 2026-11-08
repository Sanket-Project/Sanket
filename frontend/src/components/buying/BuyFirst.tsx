import { useId } from 'react';
import type { SizeCell } from '@/api/buyingSheet';
import type { SoldOutSize } from './soldOut';

const LIMIT = 6;
const n = (value: number) => value.toLocaleString();
const reasons: Record<SizeCell['status'], string> = {
  ok: 'Not known', no_forecast: 'No forecast', short_forecast: 'Forecast too short', stock_stale: 'Stock out of date',
};

function Item({ item, onShow }: { item: SoldOutSize; onShow: (item: SoldOutSize) => void }) {
  const id = useId();
  const { style, colour, size, cell } = item;
  const detail = `${colour} · ${size} · sold ${n(cell.sold)} in 30 days, none in stock`;
  return <li>
    <button type="button" onClick={() => onShow(item)} aria-label={`Show ${style.name}, ${colour}, ${size} in the table`}
      aria-describedby={id}
      className="focus-ring flex w-full items-center gap-3 rounded-lg border border-[var(--rp-line)] bg-[var(--rp-bg)] px-3.5 py-2.5 text-left transition-colors duration-fast ease-standard hover:border-[var(--rp-accent)]">
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-[var(--rp-text)]">{style.name}</span>
        <span className="mt-0.5 flex items-center gap-1.5 text-xs text-[var(--rp-muted)]">
          <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--rp-red)]" />
          <span className="min-w-0 truncate">{detail}</span>
        </span>
      </span>
      {cell.to_order === null
        ? <span className="shrink-0 text-xs text-[var(--rp-muted)]">{reasons[cell.status]}</span>
        : <span className="shrink-0 text-right">
            <span className="block text-[11px] leading-tight text-[var(--rp-muted)]">Make</span>
            <span className="block text-base font-semibold leading-tight tabular-nums text-[var(--rp-text)]">{n(cell.to_order)}</span>
          </span>}
      <span id={id} className="sr-only">{detail}. {cell.to_order === null ? reasons[cell.status] : `Make ${n(cell.to_order)}`}</span>
    </button>
  </li>;
}

interface Props { items: SoldOutSize[]; onShow: (item: SoldOutSize) => void; onShowAll: () => void }

/** The most urgent buys, so they are not lost among a long table of article rows. */
export function BuyFirst({ items, onShow, onShowAll }: Props) {
  if (!items.length) return null;
  return <section aria-labelledby="buy-first-title" className="space-y-3">
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div>
        <h2 id="buy-first-title" className="t-card">Buy first</h2>
        <p className="mt-0.5 text-xs text-[var(--rp-muted)]">Sold out but still selling, most-sold first{items.length > LIMIT ? ` · ${n(LIMIT)} of ${n(items.length)}` : ''}</p>
      </div>
      {items.length > LIMIT && <button type="button" onClick={onShowAll}
        className="focus-ring rounded text-sm font-medium text-[var(--rp-text)] underline underline-offset-2">
        Show broken sizes in the table</button>}
    </div>
    <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
      {items.slice(0, LIMIT).map(item => <Item key={`${item.style.product_id}::${item.colour}::${item.size}`} item={item} onShow={onShow} />)}
    </ul>
  </section>;
}
