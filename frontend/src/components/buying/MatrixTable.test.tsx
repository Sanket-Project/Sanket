import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { MatrixTable } from './MatrixTable';
import { lockKey, sizeColumns } from './matrixColumns';
import type { SizeCell, StyleBlock } from '@/api/buyingSheet';

const totals = { sold: 60, forecast: 90, in_stock: 2, to_order: 88, partial: false, partial_metrics: [] };
const cell = (over: Partial<SizeCell>): SizeCell => ({ sku_id: 's', sku_code: 'K-M', sku_ids: ['s'], sku_codes: ['K-M'],
  sold: 60, forecast: 90, in_stock: 2, to_order: 88, on_order: 0, status: 'ok', broken: null, ...over });
const style: StyleBlock = { product_id: 'p1', name: 'Ruhani Kurti', category: 'Kurti', style_code: 'SKU-1042', rank: 1, score: 9,
  push: false, check_first: false, sizes: ['S', 'M', 'L', 'XL', '3XL'], totals, colours: [{ colour: 'Black', totals, cells: {
    S: cell({ broken: 'amber', in_stock: 3 }), M: cell({ broken: 'red', in_stock: 0 }),
    L: cell({ status: 'short_forecast', forecast: null, to_order: null }),
    XL: cell({ status: 'stock_stale', to_order: null }), '3XL': cell({ status: 'no_forecast', forecast: null, to_order: null }) } }] };

const setup = (props = {}) => {
  const onToggle = vi.fn(); const onLock = vi.fn();
  render(<MatrixTable styles={[style]} horizon={45} mode="plan" selected={new Set()} onToggle={onToggle} onLock={onLock} {...props} />);
  return { onToggle, onLock };
};

it('shows the article, four rows and the horizon label', () => {
  setup();
  expect(screen.getByText('SKU-1042')).toBeInTheDocument();
  expect(screen.getByText('Ruhani Kurti')).toBeInTheDocument();
  for (const label of ['Sold / month', 'Current stock', '45-Day Forecast', 'Net to Produce']) {
    expect(screen.getByText(label)).toBeInTheDocument();
  }
});

it('always has XS to XXL and adds larger sizes only when present', () => {
  expect(sizeColumns([style])).toEqual(['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL']);
  expect(sizeColumns([{ ...style, sizes: ['M'] }])).toEqual(['XS', 'S', 'M', 'L', 'XL', 'XXL']);
});

it('flags broken sizes in words and colour', () => {
  setup();
  const red = screen.getByLabelText('Broken size, 0 in stock');
  expect(red).toHaveClass('rp-broken-red');
  expect(screen.getByLabelText('Low stock, 3 in stock')).toHaveClass('rp-broken-amber');
});

it('shows why a value is unknown, never 0', () => {
  setup();
  const table = screen.getByRole('table');
  expect(within(table).getAllByText('Forecast too short').length).toBeGreaterThan(0);
  expect(within(table).getAllByText('Stock out of date').length).toBeGreaterThan(0);
  expect(within(table).getAllByText('No forecast').length).toBeGreaterThan(0);
});

it('leaves a size the colour does not have empty', () => {
  setup();
  expect(screen.getAllByLabelText('No such SKU').length).toBe(4 * 2);
});

it('selects and locks one colour', () => {
  const { onToggle, onLock } = setup();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select Ruhani Kurti Black' }));
  expect(onToggle).toHaveBeenCalledWith(lockKey('p1', 'Black'));
  fireEvent.click(screen.getByRole('button', { name: 'Lock Ruhani Kurti Black for production' }));
  expect(onLock).toHaveBeenCalledWith(style, 'Black');
});

it('slow mode has only sold and stock, with no lock action', () => {
  setup({ mode: 'slow' });
  expect(screen.getByText('Sold / month')).toBeInTheDocument();
  expect(screen.getByText('Current stock')).toBeInTheDocument();
  expect(screen.queryByText('Net to Produce')).not.toBeInTheDocument();
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
});

it('shows units on order under Net so the sum can be checked', () => {
  const withInbound: StyleBlock = { ...style, colours: [{ colour: 'Black', totals, cells: { M: cell({ on_order: 12 }), L: cell({}) } }] };
  render(<MatrixTable styles={[withInbound]} horizon={45} mode="plan" selected={new Set()} onToggle={vi.fn()} onLock={vi.fn()} />);
  expect(screen.getAllByText('12 on order')).toHaveLength(1);
});

it('says Not known for a total with no known value', () => {
  const blank = { ...totals, unknown_metrics: ['to_order' as const], partial: true, partial_metrics: ['to_order' as const] };
  render(<MatrixTable styles={[{ ...style, colours: [{ colour: 'Black', totals: blank, cells: { M: cell({ to_order: null, status: 'stock_stale' }) } }] }]}
    horizon={45} mode="plan" selected={new Set()} onToggle={vi.fn()} onLock={vi.fn()} />);
  expect(screen.getByText('Not known')).toBeInTheDocument();
});

it('rounds the forecast up so the rows add up to Net', () => {
  render(<MatrixTable styles={[{ ...style, colours: [{ colour: 'Black', totals, cells: { M: cell({ forecast: 10.4, in_stock: 0, to_order: 11 }) } }] }]}
    horizon={45} mode="plan" selected={new Set()} onToggle={vi.fn()} onLock={vi.fn()} />);
  expect(screen.getAllByText('11').length).toBeGreaterThanOrEqual(2);
  expect(screen.queryByText('10')).not.toBeInTheDocument();
});

it('heads each article with its units to make and sold-out sizes', () => {
  setup();
  const header = screen.getByRole('rowheader', { name: /^SKU-1042/ });
  expect(header).toHaveTextContent('Make 88 units');
  expect(within(header).getByText('1 sold out')).toHaveClass('rp-broken-red');
});

it('does not head an article with units it cannot work out, or in slow mode', () => {
  const blank = { ...totals, unknown_metrics: ['to_order' as const], partial: true, partial_metrics: ['to_order' as const] };
  const { unmount } = render(<MatrixTable styles={[{ ...style, totals: blank }]} horizon={45} mode="plan" selected={new Set()} onToggle={vi.fn()} onLock={vi.fn()} />);
  expect(screen.getByRole('rowheader', { name: /^SKU-1042/ })).not.toHaveTextContent('Make');
  unmount();
  setup({ mode: 'slow' });
  const header = screen.getByRole('rowheader', { name: /^SKU-1042/ });
  expect(header).not.toHaveTextContent('Make');
  expect(header).not.toHaveTextContent('sold out');
});

it('marks a partly known article total as partial', () => {
  const partial = { ...totals, partial: true, partial_metrics: ['to_order' as const] };
  render(<MatrixTable styles={[{ ...style, totals: partial }]} horizon={45} mode="plan" selected={new Set()} onToggle={vi.fn()} onLock={vi.fn()} />);
  expect(screen.getByRole('rowheader', { name: /^SKU-1042/ })).toHaveTextContent('Make 88 units (partial)');
});
