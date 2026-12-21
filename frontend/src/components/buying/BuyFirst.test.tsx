import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { BuyFirst } from './BuyFirst';
import { soldOutSizes } from './soldOut';
import type { SizeCell, StyleBlock } from '@/api/buyingSheet';

const totals = { sold: 0, forecast: 0, in_stock: 0, to_order: 0, partial: false, partial_metrics: [] };
const cell = (over: Partial<SizeCell> = {}): SizeCell => ({ sku_id: 's', sku_code: 'K-M', sku_ids: ['s'], sku_codes: ['K-M'],
  sold: 10, forecast: 30, in_stock: 0, to_order: 30, on_order: 0, status: 'ok', broken: 'red', ...over });
const style = (name: string, code: string, cells: Record<string, SizeCell>, colour = 'Black'): StyleBlock => ({
  product_id: code, name, category: 'Kurti', style_code: code, rank: 1, score: 1, push: false, check_first: false,
  sizes: Object.keys(cells), totals, colours: [{ colour, cells, totals }] });

it('collects sold-out sizes from both tiers, most sold first', () => {
  const items = soldOutSizes(
    [style('Kurti', 'K', { S: cell({ sold: 20 }), M: cell({ sold: 57, to_order: 154 }), L: cell({ broken: 'amber', in_stock: 2 }) })],
    [style('Anarkali', 'A', { M: cell({ sold: 33 }) }, 'White')],
  );
  expect(items.map(item => `${item.style.name} ${item.colour} ${item.size} ${item.tier}`)).toEqual([
    'Kurti Black M winning', 'Anarkali White M moderate', 'Kurti Black S winning',
  ]);
});

it('shows what to make for each sold-out size and opens it in the table', () => {
  const onShow = vi.fn();
  const items = soldOutSizes([style('Kurti', 'K', { M: cell({ sold: 57, to_order: 154 }) })], []);
  render(<BuyFirst items={items} onShow={onShow} onShowAll={vi.fn()} />);
  const list = screen.getByRole('region', { name: 'Buy first' });
  expect(list).toHaveTextContent('Sold out but still selling, most-sold first');
  const button = within(list).getByRole('button', { name: 'Show Kurti, Black, M in the table' });
  expect(button).toHaveTextContent('Black · M · sold 57 in 30 days, none in stock');
  expect(button).toHaveTextContent('Make154');
  expect(button).toHaveAccessibleDescription('Black · M · sold 57 in 30 days, none in stock. Make 154');
  fireEvent.click(button);
  expect(onShow).toHaveBeenCalledWith(items[0]);
});

it('gives the reason instead of a number when the size cannot be worked out', () => {
  const items = soldOutSizes([style('Kurti', 'K', { M: cell({ status: 'short_forecast', forecast: null, to_order: null }) })], []);
  render(<BuyFirst items={items} onShow={vi.fn()} onShowAll={vi.fn()} />);
  const button = screen.getByRole('button', { name: /Show Kurti/ });
  expect(button).toHaveTextContent('Forecast too short');
  expect(button).not.toHaveTextContent('Make');
});

it('shows six and hands the rest to the table filter', () => {
  const onShowAll = vi.fn();
  const cells = Object.fromEntries(['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL'].map((size, i) => [size, cell({ sold: 10 + i })]));
  render(<BuyFirst items={soldOutSizes([style('Kurti', 'K', cells)], [])} onShow={vi.fn()} onShowAll={onShowAll} />);
  expect(screen.getAllByRole('button', { name: /^Show Kurti/ })).toHaveLength(6);
  expect(screen.getByRole('region', { name: 'Buy first' })).toHaveTextContent('most-sold first · 6 of 7');
  expect(screen.queryByRole('button', { name: 'Show Kurti, Black, XS in the table' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Show broken sizes in the table' }));
  expect(onShowAll).toHaveBeenCalledOnce();
});

it('renders nothing when no size is sold out', () => {
  const { container } = render(<BuyFirst items={[]} onShow={vi.fn()} onShowAll={vi.fn()} />);
  expect(container).toBeEmptyDOMElement();
});
