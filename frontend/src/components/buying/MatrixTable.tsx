import { Fragment } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Lock } from '@/components/ui/icons';
import type { ColourBlock, Horizon, Metric, SizeCell, StyleBlock, Totals } from '@/api/buyingSheet';

const BASE_SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];
const LARGE_SIZES = ['3XL', '4XL', '5XL', '6XL', 'FREE'];
const reasons: Record<SizeCell['status'], string> = {
  ok: '', no_forecast: 'No forecast', short_forecast: 'Forecast too short', stock_stale: 'Stock out of date',
};
const format = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 0 });

export const lockKey = (productId: string, colour: string) => `${productId}::${colour}`;

export function sizeColumns(styles: StyleBlock[]) {
  const seen = new Set(styles.flatMap(style => style.sizes));
  const extra = [...seen].filter(size => !BASE_SIZES.includes(size));
  const rank = (size: string) => { const i = LARGE_SIZES.indexOf(size); return i < 0 ? LARGE_SIZES.length : i; };
  return [...BASE_SIZES, ...extra.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))];
}

function stockCell(cell: SizeCell) {
  if (cell.in_stock === null) return <span className="rp-reason">No recorded stock</span>;
  if (cell.broken === 'red') return <span aria-label={`Broken size, ${format(cell.in_stock)} in stock`} className="rp-broken-red">{format(cell.in_stock)}</span>;
  if (cell.broken === 'amber') return <span aria-label={`Low stock, ${format(cell.in_stock)} in stock`} className="rp-broken-amber">{format(cell.in_stock)}</span>;
  return format(cell.in_stock);
}

function value(cell: SizeCell | undefined, metric: Metric) {
  if (!cell) return <span aria-label="No such SKU" />;
  if (metric === 'in_stock') return stockCell(cell);
  const known = cell[metric];
  return known === null ? <span className="rp-reason">{reasons[cell.status]}</span> : format(known);
}

function total(totals: Totals, metric: Metric) {
  return <>{format(totals[metric])}{totals.partial_metrics.includes(metric) && <span className="rp-reason ml-1">(partial)</span>}</>;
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
      {index === 0 && <th scope="rowgroup" rowSpan={rows.length} className="rp-colour">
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
      <td className="rp-total">{total(colour.totals, metric)}</td>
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
          <th scope="colgroup" colSpan={sizes.length + 3}>
            <div className="rp-style-title">
              {style.style_code && <><span className="font-mono">{style.style_code}</span><span aria-hidden="true">|</span></>}
              <span>{style.name}</span>
              {style.push && <Badge variant="info">Push</Badge>}
              {style.check_first && <Badge variant="warning">Check first</Badge>}
            </div>
          </th>
        </tr>
        {style.colours.map(colour => <Fragment key={colour.colour}>{colourRows(style, colour)}</Fragment>)}
      </tbody>)}
    </table>
  </div>;
}
