import { Fragment } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Lock } from '@/components/ui/icons';
import { lockKey, sizeColumns } from './matrixColumns';
import type { ColourBlock, Horizon, Metric, SizeCell, StyleBlock } from '@/api/buyingSheet';

const reasons: Record<SizeCell['status'], string> = {
  ok: '', no_forecast: 'No forecast', short_forecast: 'Forecast too short', stock_stale: 'Stock out of date',
};
const format = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 0 });
// Forecast rounds up like Net does, so the rows above Net add up to it.
const shown = (metric: Metric, n: number) => metric === 'forecast' ? Math.ceil(Math.round(n * 1e6) / 1e6) : n;

function stockCell(cell: SizeCell) {
  if (cell.in_stock === null) return <span className="rp-reason">No recorded stock</span>;
  if (cell.broken === 'red') return <span role="img" aria-label={`Broken size, ${format(cell.in_stock)} in stock`} className="rp-broken-red">{format(cell.in_stock)}</span>;
  if (cell.broken === 'amber') return <span role="img" aria-label={`Low stock, ${format(cell.in_stock)} in stock`} className="rp-broken-amber">{format(cell.in_stock)}</span>;
  return format(cell.in_stock);
}

function value(cell: SizeCell | undefined, metric: Metric) {
  if (!cell) return <span aria-label="No such SKU" />;
  if (metric === 'in_stock') return stockCell(cell);
  const known = cell[metric];
  if (known === null) return <span className="rp-reason">{reasons[cell.status]}</span>;
  return <>{format(shown(metric, known))}{metric === 'to_order' && !!cell.on_order && <span className="rp-reason block">{format(cell.on_order)} on order</span>}</>;
}

function total(colour: ColourBlock, metric: Metric) {
  const { totals } = colour;
  if (totals.unknown_metrics?.includes(metric)) return <span className="rp-reason">Not known</span>;
  const sum = metric === 'forecast'
    ? Object.values(colour.cells).reduce((all, cell) => all + (cell.forecast === null ? 0 : shown(metric, cell.forecast)), 0)
    : totals[metric];
  return <>{format(sum)}{totals.partial_metrics.includes(metric) && <span className="rp-reason ml-1">(partial)</span>}</>;
}

/** What an article needs, so the biggest buys stand out without reading every Net row. */
function ArticleNeed({ style }: { style: StyleBlock }) {
  const { totals } = style;
  const soldOut = style.colours.reduce((count, colour) => count + Object.values(colour.cells).filter(cell => cell.broken === 'red').length, 0);
  const known = !totals.unknown_metrics?.includes('to_order');
  return <>
    {known && <span className="ml-1 font-normal text-[var(--rp-muted)]">Make <strong className="font-semibold tabular-nums text-[var(--rp-text)]">{format(totals.to_order)}</strong> units{totals.partial_metrics.includes('to_order') ? ' (partial)' : ''}</span>}
    {soldOut > 0 && <span className="rp-broken-red">{soldOut} sold out</span>}
  </>;
}

interface Props {
  styles: StyleBlock[]; horizon: Horizon; mode: 'plan' | 'slow'; selected: Set<string>;
  onToggle: (key: string) => void; onLock: (style: StyleBlock, colour: string) => void;
}

export function MatrixTable({ styles, horizon, mode, selected, onToggle, onLock }: Props) {
  const sizes = sizeColumns(styles);
  const rows: [Metric, string][] = mode === 'slow'
    ? [['sold', 'Sold / month'], ['in_stock', 'Current stock']]
    : [['sold', 'Sold / month'], ['in_stock', 'Current stock'], ['forecast', `${horizon}-Day Forecast`], ['to_order', 'Net to Produce']];
  const colourRows = (style: StyleBlock, colour: ColourBlock) => rows.map(([metric, label], index) => {
    const net = metric === 'to_order';
    return <tr key={metric} className={net ? 'rp-net' : undefined}>
      {index === 0 && <th scope="row" rowSpan={rows.length} className="rp-colour">
        <div className="flex items-start justify-between gap-2">
          <label className="flex items-center gap-2">
            {mode === 'plan' && <input type="checkbox" aria-label={`Select ${style.name} ${colour.colour}`}
              checked={selected.has(lockKey(style.product_id, colour.colour))} onChange={() => onToggle(lockKey(style.product_id, colour.colour))} />}
            <span>{colour.colour}</span>
          </label>
          {mode === 'plan' && <button type="button" aria-label={`Lock ${style.name} ${colour.colour} for production`}
            title="Mark in production" onClick={() => onLock(style, colour.colour)} className="rp-lock focus-ring"><Lock size={14} aria-hidden="true" /></button>}
        </div>
      </th>}
      <th scope="row" className="rp-measure">{label}</th>
      {sizes.map(size => <td key={size}>{value(colour.cells[size], metric)}</td>)}
      <td className="rp-total">{total(colour, metric)}</td>
    </tr>;
  });
  return <div className="rp-scroll" tabIndex={0} role="region" aria-label="Variant replenishment table">
    <table className="rp-table">
      <caption className="sr-only">Units by article, colour and size</caption>
      <thead><tr>
        <th scope="col" className="rp-colour">Color</th>
        <th scope="col" className="rp-measure">Measure</th>
        {sizes.map(size => <th key={size} scope="col">{size}</th>)}
        <th scope="col">Total</th>
      </tr></thead>
      {styles.map(style => <tbody key={style.product_id}>
        <tr className="rp-style">
          <th scope="rowgroup" colSpan={sizes.length + 3}>
            <div className="rp-style-title">
              <span className="font-mono">{style.style_code ?? Object.values(style.colours[0].cells)[0].sku_codes[0]}</span><span aria-hidden="true">|</span>
              <span>{style.name}</span>
              {style.push && <Badge variant="info">Push</Badge>}
              {style.check_first && <Badge variant="warning">Check first</Badge>}
              {mode === 'plan' && <ArticleNeed style={style} />}
            </div>
          </th>
        </tr>
        {style.colours.map(colour => <Fragment key={colour.colour}>{colourRows(style, colour)}</Fragment>)}
      </tbody>)}
    </table>
  </div>;
}
