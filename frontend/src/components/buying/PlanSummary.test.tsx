import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { PlanSummaryPanel } from './PlanSummary';
import type { Horizon, PlanSummary } from '@/api/buyingSheet';
import { useCurrencyStore } from '@/stores/currency';

const base: PlanSummary = {
  units_to_make: 8837, demand: 23963, from_stock: 14094, from_on_order: 1032, surplus: 0,
  articles_to_make: 42, colours_to_make: 84, sold_out_sizes: 25, low_sizes: 2, unknown_sizes: 0,
  cost: null, cost_currency: null, sizes_missing_cost: 12, cost_reason: 'missing_cost',
};

function setup(over: Partial<PlanSummary> = {}, view: { horizon?: Horizon; planHorizon?: Horizon; loading?: boolean } = {}) {
  const onHorizon = vi.fn();
  const onShowSoldOut = vi.fn();
  render(<PlanSummaryPanel summary={{ ...base, ...over }} horizon={view.horizon ?? 45} planHorizon={view.planHorizon ?? 45}
    loading={view.loading ?? false} onHorizon={onHorizon} onShowSoldOut={onShowSoldOut} />);
  return { onHorizon, onShowSoldOut };
}

it('leads with the units to make and where expected demand is covered from', () => {
  setup();
  const panel = screen.getByRole('region', { name: 'Your plan for the next 45 days' });
  expect(within(panel).getByText('units to make').parentElement).toHaveTextContent('8,837 units to make');
  expect(within(panel).getByText('across 84 colours in 42 articles')).toBeInTheDocument();
  expect(within(panel).getByText(/^Expected demand/)).toHaveTextContent('Expected demand: 23,963 units over the next 45 days');
  const legend = within(panel).getByRole('list', { name: 'Where expected demand is covered from' });
  expect(legend).toHaveTextContent('Covered by stock 14,094');
  expect(legend).toHaveTextContent('Already on order 1,032');
  expect(legend).toHaveTextContent('To make 8,837');
});

it('counts sold-out and low sizes in words and filters to the sold-out sizes', () => {
  const { onShowSoldOut } = setup();
  expect(screen.getByText('Sold out, still selling').closest('div')).toHaveTextContent('25 sizes');
  expect(screen.getByText('Running low').closest('div')).toHaveTextContent('2 sizes');
  expect(screen.getByText('Running low').closest('div')).toHaveTextContent('Under 7 days of stock left');
  fireEvent.click(screen.getByRole('button', { name: 'Show broken sizes in the table' }));
  expect(onShowSoldOut).toHaveBeenCalledOnce();
});

it('says no size is sold out without offering an empty filter', () => {
  setup({ sold_out_sizes: 0 });
  expect(screen.getByText('Sold out, still selling').closest('div')).toHaveTextContent('None');
  expect(screen.queryByRole('button', { name: /broken sizes/ })).not.toBeInTheDocument();
});

it('never shows a cost it cannot work out', () => {
  setup();
  const cost = screen.getByText('Estimated cost').closest('div')!;
  expect(cost).toHaveTextContent('Add unit costs to see the cost');
  expect(cost).toHaveTextContent('12 sizes have no unit cost');
  expect(cost).not.toHaveTextContent(/₹|\$|\b0\b/);
});

it('names mixed currencies instead of adding them up', () => {
  setup({ cost_reason: 'mixed_currency', sizes_missing_cost: 0 });
  expect(screen.getByText('Estimated cost').closest('div')).toHaveTextContent('Costs use more than one currency');
});

it('shows the cost when every size has one', () => {
  setup({ cost: 420000, cost_currency: 'INR', cost_reason: null, sizes_missing_cost: 0 });
  const cost = screen.getByText('Estimated cost').closest('div')!;
  expect(cost).toHaveTextContent('₹4.2L'); // lakh notation, as everywhere else in the app
  expect(cost).toHaveTextContent('At unit cost, for the units to make');
});

it('says when nothing needs making', () => {
  setup({ units_to_make: 0, articles_to_make: 0, colours_to_make: 0, from_stock: 23000, from_on_order: 963,
    cost: 0, cost_reason: null, sizes_missing_cost: 0 });
  expect(screen.getByText('Nothing to make for the next 45 days')).toBeInTheDocument();
  expect(screen.getByText('Stock and orders already cover expected demand.')).toBeInTheDocument();
  expect(screen.getByText('Estimated cost').closest('div')).toHaveTextContent('Nothing to buy');
});

it('does not claim nothing to make, buy or flag when every size is unknown', () => {
  setup({ units_to_make: 0, demand: 0, from_stock: 0, from_on_order: 0, articles_to_make: 0, colours_to_make: 0,
    sold_out_sizes: 0, low_sizes: 0, unknown_sizes: 9, cost: null, cost_reason: 'unknown_units', sizes_missing_cost: 0 });
  expect(screen.getByText('Units to make could not be worked out')).toBeInTheDocument();
  expect(screen.queryByText(/Nothing to make/)).not.toBeInTheDocument();
  expect(screen.queryByRole('list', { name: 'Where expected demand is covered from' })).not.toBeInTheDocument();
  for (const term of ['Sold out, still selling', 'Running low', 'Estimated cost']) {
    const fact = screen.getByText(term).closest('div')!;
    expect(fact).toHaveTextContent('Not known');
    expect(fact).not.toHaveTextContent(/None|Nothing to buy/);
  }
});

it('labels the plan with the horizon of the numbers on screen while a new one loads', () => {
  setup({}, { horizon: 30, planHorizon: 45, loading: true });
  const panel = screen.getByRole('region', { name: 'Your plan for the next 45 days' });
  expect(panel).toHaveAttribute('aria-busy', 'true');
  expect(panel).toHaveTextContent('over the next 45 days');
  expect(screen.getByRole('radio', { name: '30 Days' })).toBeChecked();
});

it('says when a cost was converted at the manual rate', () => {
  useCurrencyStore.setState({ display: 'INR', manualRate: { usdToInr: 84, setAt: '2026-11-01' } });
  setup({ cost: 1000, cost_currency: 'USD', cost_reason: null, sizes_missing_cost: 0 });
  expect(screen.getByText('Estimated cost').closest('div')).toHaveTextContent(/Converted at your manual rate: 1 USD = 84 INR/);
  useCurrencyStore.setState({ display: 'source', manualRate: null });
});

it('explains sizes left out and stock that cannot cover other sizes', () => {
  setup({ unknown_sizes: 3, surplus: 1200 });
  expect(screen.getByText('3 sizes could not be worked out. They are not in these totals or the export.')).toBeInTheDocument();
  expect(screen.getByText(/1,200 extra units sit in sizes that already have enough\. One size can't stand in for another, so they don't lower the units to make\./)).toBeInTheDocument();
});

it('changes the plan horizon from inside the panel', () => {
  const { onHorizon } = setup();
  fireEvent.click(screen.getByLabelText('30 Days'));
  expect(onHorizon).toHaveBeenCalledWith(30);
});

it('gives each fact beside the plan its own colour', () => {
  setup();
  const colour = (term: string) => screen.getByText(term).querySelector('.tone-soft')?.className.match(/tone-(terracotta|bronze|teal)/)?.[1];
  expect([colour('Sold out, still selling'), colour('Running low'), colour('Estimated cost')]).toEqual(['terracotta', 'bronze', 'teal']);
});
