import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { PlanSummaryPanel } from './PlanSummary';
import type { PlanSummary } from '@/api/buyingSheet';

const base: PlanSummary = {
  units_to_make: 8837, demand: 23963, from_stock: 14094, from_on_order: 1032, surplus: 0,
  articles_to_make: 42, colours_to_make: 84, sold_out_sizes: 25, low_sizes: 2, unknown_sizes: 0,
  cost: null, cost_currency: null, sizes_missing_cost: 12, cost_reason: 'missing_cost',
};

function setup(over: Partial<PlanSummary> = {}) {
  const onHorizon = vi.fn();
  const onShowSoldOut = vi.fn();
  render(<PlanSummaryPanel summary={{ ...base, ...over }} horizon={45} onHorizon={onHorizon} onShowSoldOut={onShowSoldOut} />);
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
  fireEvent.click(screen.getByRole('button', { name: 'Show the 25 sold-out sizes' }));
  expect(onShowSoldOut).toHaveBeenCalledOnce();
});

it('says no size is sold out without offering an empty filter', () => {
  setup({ sold_out_sizes: 0 });
  expect(screen.getByText('Sold out, still selling').closest('div')).toHaveTextContent('None');
  expect(screen.queryByRole('button', { name: /sold-out sizes/ })).not.toBeInTheDocument();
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

it('does not claim nothing to make when every size is unknown', () => {
  setup({ units_to_make: 0, demand: 0, from_stock: 0, from_on_order: 0, articles_to_make: 0, colours_to_make: 0,
    unknown_sizes: 9, cost: 0, cost_reason: null, sizes_missing_cost: 0 });
  expect(screen.getByText('Units to make could not be worked out')).toBeInTheDocument();
  expect(screen.queryByText(/Nothing to make/)).not.toBeInTheDocument();
  expect(screen.queryByRole('list', { name: 'Where expected demand is covered from' })).not.toBeInTheDocument();
});

it('explains sizes left out and stock that cannot cover other sizes', () => {
  setup({ unknown_sizes: 3, surplus: 1200 });
  expect(screen.getByText(/3 sizes could not be worked out and are not in these totals/)).toBeInTheDocument();
  expect(screen.getByText(/1,200 units in stock or on order are more than their own sizes need/)).toBeInTheDocument();
});

it('changes the plan horizon from inside the panel', () => {
  const { onHorizon } = setup();
  fireEvent.click(screen.getByLabelText('30 Days'));
  expect(onHorizon).toHaveBeenCalledWith(30);
});
