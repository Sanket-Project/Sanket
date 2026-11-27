import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { buyingSheetApi, type BuyingSheet, type PlanSummary } from '@/api/buyingSheet';
import { BuyPlanBrief } from './BuyPlanBrief';

vi.mock('@/api/buyingSheet', () => ({ buyingSheetApi: { get: vi.fn() } }));
vi.mock('@/hooks/useWorkspaceIndustry', () => ({ useWorkspaceIndustry: () => 'fashion' }));

const summary: PlanSummary = { units_to_make: 8837, demand: 23963, from_stock: 14094, from_on_order: 1032, surplus: 0,
  articles_to_make: 42, colours_to_make: 84, sold_out_sizes: 25, low_sizes: 2, unknown_sizes: 0,
  cost: null, cost_currency: null, sizes_missing_cost: 12, cost_reason: 'missing_cost' };
const sheet: BuyingSheet = { generated_at: '2026-11-08T12:51:00Z', forecast_run_id: 'run', forecast_completed_at: '2026-11-08T12:50:00Z',
  state: 'ready', reason: null, coverage: { sheet_skus: 420, forecast_skus: 420, stock_skipped: 0, missing_variant: 0 },
  settings: { winning_count: 30, moderate_count: 12 }, horizon: 45, sample_data: false, winning: [], moderate: [],
  in_production: [], slow_moving: [], summary };

function mount() {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><BuyPlanBrief /></MemoryRouter>
  </QueryClientProvider>);
}
beforeEach(() => { vi.clearAllMocks(); vi.mocked(buyingSheetApi.get).mockResolvedValue(sheet); });

it('states the 45-day buy plan and links to the Buying sheet', async () => {
  mount();
  const plan = screen.getByRole('region', { name: 'Buy plan' });
  expect(await screen.findByText(/units to make/)).toBeInTheDocument();
  expect(plan).toHaveTextContent('What to make in the next 45 days');
  expect(plan).toHaveTextContent('8,837 units to make across 42 articles');
  expect(plan).toHaveTextContent('25 sizes sold out and still selling');
  expect(screen.getByRole('link', { name: 'Open buying sheet' })).toHaveAttribute('href', '/workspace/buying-sheet');
  expect(buyingSheetApi.get).toHaveBeenCalledWith(45);
});

it('shows where the expected demand is covered from', async () => {
  mount();
  const split = await screen.findByRole('list', { name: 'Where expected demand is covered from' });
  expect(screen.getByRole('region', { name: 'Buy plan' })).toHaveTextContent('Demand over the next 45 days: 23,963 units');
  expect([...split.querySelectorAll('li')].map(item => item.textContent))
    .toEqual(['Covered by stock 14,094', 'Already on order 1,032', 'To make 8,837']);
});

it('says stock covers the plan when nothing needs making', async () => {
  vi.mocked(buyingSheetApi.get).mockResolvedValue({ ...sheet, summary: { ...summary, units_to_make: 0, articles_to_make: 0, sold_out_sizes: 0 } });
  mount();
  expect(await screen.findByText('Stock and orders cover the next 45 days.')).toBeInTheDocument();
});

it('says how many sizes are left out of the plan', async () => {
  vi.mocked(buyingSheetApi.get).mockResolvedValue({ ...sheet, summary: { ...summary, unknown_sizes: 3 } });
  mount();
  expect(await screen.findByText('3 sizes could not be worked out')).toBeInTheDocument();
});

it('does not say stock covers sizes it could not work out', async () => {
  vi.mocked(buyingSheetApi.get).mockResolvedValue({ ...sheet, summary: { ...summary, units_to_make: 0, articles_to_make: 0, sold_out_sizes: 0, unknown_sizes: 1 } });
  mount();
  expect(await screen.findByText('Nothing to make for the sizes worked out')).toBeInTheDocument();
  expect(screen.getByText('1 size could not be worked out')).toBeInTheDocument();
  expect(screen.queryByText(/cover the next 45 days/)).not.toBeInTheDocument();
});

it('does not call an unknown plan covered', async () => {
  vi.mocked(buyingSheetApi.get).mockResolvedValue({ ...sheet, summary: { ...summary, units_to_make: 0, demand: 0, unknown_sizes: 9 } });
  mount();
  expect(await screen.findByText('Units to make could not be worked out')).toBeInTheDocument();
  expect(screen.queryByText(/cover the next 45 days/)).not.toBeInTheDocument();
});

it('gives the reason when the sheet is not ready', async () => {
  vi.mocked(buyingSheetApi.get).mockResolvedValue({ ...sheet, state: 'no_forecast', reason: 'Generate a forecast first.', summary: null });
  mount();
  expect(await screen.findByText('Generate a forecast first.')).toBeInTheDocument();
  expect(screen.getByRole('region', { name: 'Buy plan' })).toHaveTextContent('Buy plan not ready');
});

it('says the plan is unavailable when it fails, never zero', async () => {
  vi.mocked(buyingSheetApi.get).mockRejectedValue(new Error('503'));
  mount();
  expect(await screen.findByText('Buy plan unavailable')).toBeInTheDocument();
  expect(screen.getByRole('region', { name: 'Buy plan' })).not.toHaveTextContent(/\b0\b/);
});
