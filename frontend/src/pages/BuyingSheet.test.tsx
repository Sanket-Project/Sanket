import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';
import { BuyingSheetPage } from './BuyingSheet';
import { buyingSheetApi, type BuyingSheet, type LockedColour, type StyleBlock } from '@/api/buyingSheet';
import { exportApi } from '@/api/export';
import { Sidebar } from '@/components/layout/Sidebar';
import { useSidebarStore } from '@/stores/sidebar';

vi.mock('@/api/buyingSheet', () => ({ buyingSheetApi: { get: vi.fn(), lock: vi.fn().mockResolvedValue([]), release: vi.fn().mockResolvedValue({}) } }));
vi.mock('@/api/export', () => ({ exportApi: { procurementXlsx: vi.fn().mockResolvedValue(undefined), procurementCsv: vi.fn().mockResolvedValue(undefined) } }));
vi.mock('@/hooks/useWorkspaceIndustry', () => ({ useWorkspaceIndustry: () => 'fashion' }));
vi.mock('@/api/decisions', () => ({ decisionsApi: { list: vi.fn().mockResolvedValue({ decisions: [] }) } }));
vi.mock('@/api/build', () => ({ buildApi: { info: vi.fn().mockResolvedValue(null) }, shortSha: (s: string) => s }));

const totals = { sold: 8, forecast: 12, in_stock: 2, to_order: 5, partial: false, partial_metrics: [] };
const cell = { sku_id: 'sku', sku_code: 'KRT-M', sku_ids: ['sku'], sku_codes: ['KRT-M'],
  sold: 8, forecast: 12, in_stock: 2, to_order: 5, on_order: 3, status: 'ok' as const, broken: null };
const style: StyleBlock = { product_id: 'one', name: 'Kurti', category: 'Apparel', style_code: 'KRT',
  rank: 1, score: 5, push: false, check_first: true, sizes: ['M', 'L'],
  colours: [{ colour: 'Black', cells: { M: cell }, totals }], totals };
const broken: StyleBlock = { ...style, product_id: 'four', name: 'Anarkali', style_code: 'AN', check_first: false,
  colours: [{ colour: 'White', cells: { M: { ...cell, in_stock: 0, broken: 'red' } }, totals }] };
const locked: LockedColour = { lock_id: 'l1', product_id: 'nine', name: 'Sharara', style_code: 'SH9', colour: 'Teal',
  quantities: { M: 12 }, skipped_sizes: [], horizon_days: 45, expected_on: '2026-11-20', locked_by: 'Asha',
  locked_at: '2026-10-30T08:00:00Z', overdue: false };
const data: BuyingSheet = { generated_at: '2026-10-30T08:00:00Z', forecast_run_id: 'run', forecast_completed_at: '2026-10-30T07:00:00Z',
  state: 'ready', reason: null, coverage: { sheet_skus: 12, forecast_skus: 10, stock_skipped: 1, missing_variant: 3 },
  settings: { winning_count: 35, moderate_count: 100 }, horizon: 45, sample_data: false, winning: [style, broken],
  moderate: [{ ...style, product_id: 'two', name: 'Shirt', style_code: 'SH', push: true },
             { ...style, product_id: 'three', name: 'Trousers', style_code: 'TR', check_first: false, totals: { ...totals, to_order: 0 } }],
  in_production: [locked], slow_moving: [{ ...style, product_id: 'five', name: 'Dupatta', style_code: 'DP' }] };
const exportName = 'Export Daily Procurement Sheet (.xlsx)';

function Location() { return <span data-testid="location">{useLocation().search}</span>; }
function mount(content = <BuyingSheetPage />, path = '/') {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[path]}>{content}<Location /></MemoryRouter>
  </QueryClientProvider>);
}
beforeEach(() => { vi.clearAllMocks(); vi.mocked(buyingSheetApi.get).mockResolvedValue(data); });

it('shows dates, coverage, labels, four URL tabs and exports', async () => {
  mount();
  expect(await screen.findByText('Kurti')).toBeInTheDocument();
  expect(screen.getByText('Check first')).toBeInTheDocument();
  expect(screen.getByText('Forecast covers 10 of 12 SKUs on this sheet')).toBeInTheDocument();
  expect(screen.getByText(/3 SKUs lack size or colour/)).toBeInTheDocument();
  expect(screen.getByText(/Forecast − Current stock − On order/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: exportName }));
  expect(exportApi.procurementXlsx).toHaveBeenCalledWith('fashion', 45);
  await waitFor(() => expect(screen.getByRole('button', { name: exportName })).not.toBeDisabled());
  fireEvent.click(screen.getByRole('button', { name: 'CSV' }));
  expect(exportApi.procurementCsv).toHaveBeenCalledWith('fashion', 45);
  fireEvent.click(screen.getByRole('tab', { name: 'Moderate (2)' }));
  expect(screen.getByText('Shirt')).toBeInTheDocument();
  expect(screen.getByTestId('location')).toHaveTextContent('tab=moderate');
  expect(screen.getByText('Push', { selector: 'span' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: 'In Production (1)' }));
  expect(screen.getByText('Sharara')).toBeInTheDocument();
  expect(screen.getByTestId('location')).toHaveTextContent('tab=production');
  fireEvent.click(screen.getByRole('tab', { name: 'Slow-Moving (1)' }));
  expect(screen.getByText('Dupatta')).toBeInTheDocument();
  expect(screen.queryByText('Net to Produce')).not.toBeInTheDocument();
});

it('refetches when the horizon changes and keeps rows on screen', async () => {
  mount();
  await screen.findByText('Kurti');
  expect(buyingSheetApi.get).toHaveBeenCalledWith(45);
  vi.mocked(buyingSheetApi.get).mockReturnValue(new Promise(() => undefined));
  fireEvent.click(screen.getByRole('radio', { name: '30 Days' }));
  await waitFor(() => expect(buyingSheetApi.get).toHaveBeenCalledWith(30));
  expect(screen.getByText('Kurti')).toBeInTheDocument();
  expect(screen.getAllByText('45-Day Forecast').length).toBeGreaterThan(0);
  expect(screen.queryByText('30-Day Forecast')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: exportName })).toBeDisabled();
});

it('filters by name, code, orders, Push and broken sizes', async () => {
  mount(<BuyingSheetPage />, '/?tab=moderate');
  await screen.findByText('Trousers');
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'SH' } });
  expect(screen.queryByText('Trousers')).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } });
  fireEvent.click(screen.getByRole('checkbox', { name: 'Has orders' }));
  expect(screen.queryByText('Trousers')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Push' }));
  expect(screen.getByText('Shirt')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: 'Winning (2)' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Broken sizes only' }));
  expect(screen.getByText('Anarkali')).toBeInTheDocument();
  expect(screen.queryByText('Kurti')).not.toBeInTheDocument();
});

it('bulk locks the selected colours with one date', async () => {
  mount();
  await screen.findByText('Kurti');
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select Kurti Black' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select Anarkali White' }));
  fireEvent.click(screen.getByRole('button', { name: 'Lock 2 for production' }));
  fireEvent.change(await screen.findByLabelText('Expected completion'), { target: { value: '2099-01-01' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lock for Production' }));
  await waitFor(() => expect(buyingSheetApi.lock).toHaveBeenCalledWith({ expected_on: '2099-01-01', horizon: 45,
    items: [{ product_id: 'one', colour: 'Black' }, { product_id: 'four', colour: 'White' }] }));
});

it('unlocks and warns before Mark Received', async () => {
  mount(<BuyingSheetPage />, '/?tab=production');
  await screen.findByText('Sharara');
  fireEvent.click(screen.getByRole('button', { name: 'Unlock Sharara Teal' }));
  await waitFor(() => expect(buyingSheetApi.release).toHaveBeenCalledWith('l1', 'unlocked'));
  fireEvent.click(screen.getByRole('button', { name: 'Mark Sharara Teal received' }));
  expect(await screen.findByText(/Import the new stock first/)).toBeInTheDocument();
});

it('shows Overdue, sizes in order and sizes left out of a lock', async () => {
  vi.mocked(buyingSheetApi.get).mockResolvedValue({ ...data, in_production: [{ ...locked, overdue: true, skipped_sizes: ['L'], quantities: { L: 3, M: 12, S: 1 } }] });
  mount(<BuyingSheetPage />, '/?tab=production');
  expect(await screen.findByText('Overdue')).toBeInTheDocument();
  expect(screen.getByText(/L not calculated/)).toBeInTheDocument();
  expect(screen.getByText(/S 1 · M 12 · L 3/)).toBeInTheDocument();
});

it('shows the sample banner only for a sample workspace', async () => {
  const { unmount } = mount();
  await screen.findByText('Kurti');
  expect(screen.queryByText(/Sample data/)).not.toBeInTheDocument();
  unmount();
  vi.mocked(buyingSheetApi.get).mockResolvedValue({ ...data, sample_data: true });
  mount();
  expect(await screen.findByText(/Sample data/)).toBeInTheDocument();
});

it.each(['no_forecast', 'no_sales', 'no_styles'] as const)('shows the %s reason without grid', async (state) => {
  vi.mocked(buyingSheetApi.get).mockResolvedValue({ ...data, state, reason: 'Recorded reason', winning: [], moderate: [], in_production: [] });
  mount();
  expect(await screen.findByText('Recorded reason')).toBeInTheDocument();
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: exportName })).toBeDisabled();
  expect(screen.getByRole('link')).toHaveAttribute('href', state === 'no_forecast' ? '/workspace/forecasts' : '/workspace/integrations');
});

it('keeps locks reachable when the sheet is not ready', async () => {
  vi.mocked(buyingSheetApi.get).mockResolvedValue({ ...data, state: 'no_forecast', reason: 'Old forecast', winning: [], moderate: [] });
  mount();
  expect(await screen.findByText('Sharara')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Unlock Sharara Teal' })).toBeInTheDocument();
});

it('warns that unknown sizes are left out of the export', async () => {
  const unknown = { ...cell, status: 'no_forecast' as const, forecast: null, to_order: null };
  vi.mocked(buyingSheetApi.get).mockResolvedValue({ ...data, winning: [{ ...style, colours: [{ colour: 'Black', cells: { M: unknown }, totals }] }] });
  mount();
  expect(await screen.findByText(/1 sizes could not be calculated/)).toBeInTheDocument();
});

it('keeps Has orders rows whose Net is unknown', async () => {
  const unsure = { ...style, totals: { ...totals, to_order: 0, partial: true, partial_metrics: ['to_order' as const] } };
  vi.mocked(buyingSheetApi.get).mockResolvedValue({ ...data, winning: [unsure] });
  mount();
  await screen.findByText('Kurti');
  fireEvent.click(screen.getByRole('checkbox', { name: 'Has orders' }));
  expect(screen.getByText('Kurti')).toBeInTheDocument();
});

it('does not apply hidden filters on Slow-Moving', async () => {
  mount();
  await screen.findByText('Kurti');
  fireEvent.click(screen.getByRole('checkbox', { name: 'Broken sizes only' }));
  fireEvent.click(screen.getByRole('tab', { name: 'Slow-Moving (1)' }));
  expect(screen.getByText('Dupatta')).toBeInTheDocument();
});

it('says Not calculated, not None needed, for an all-unknown lock', async () => {
  vi.mocked(buyingSheetApi.get).mockResolvedValue({ ...data, in_production: [{ ...locked, quantities: {}, skipped_sizes: ['M'] }] });
  mount(<BuyingSheetPage />, '/?tab=production');
  expect(await screen.findByText(/^Not calculated/)).toBeInTheDocument();
  expect(screen.queryByText('None needed')).not.toBeInTheDocument();
});

it('shows a request failure, not an empty sheet', async () => {
  vi.mocked(buyingSheetApi.get).mockRejectedValue(new Error('Offline'));
  mount();
  expect(await screen.findByRole('alert')).toHaveTextContent('Buying sheet could not be loaded');
  expect(screen.getByRole('button', { name: 'Retry buying sheet' })).toBeInTheDocument();
});

it('places Buying sheet immediately before Decisions in navigation', () => {
  useSidebarStore.setState({ mobileOpen: true, collapsed: false });
  mount(<Sidebar />);
  const links = screen.getAllByRole('link');
  const index = links.findIndex(link => link.textContent === 'Buying sheet');
  expect(index).toBeGreaterThan(-1);
  expect(links[index + 1]).toHaveTextContent('Decisions');
});

const summary = { units_to_make: 8837, demand: 23963, from_stock: 14094, from_on_order: 1032, surplus: 0,
  articles_to_make: 42, colours_to_make: 84, sold_out_sizes: 2, low_sizes: 0, unknown_sizes: 0,
  cost: null, cost_currency: null, sizes_missing_cost: 4, cost_reason: 'missing_cost' as const };
const soldShirt = { ...style, product_id: 'two', name: 'Shirt', style_code: 'SH', push: true,
  colours: [{ colour: 'Blue', cells: { L: { ...cell, sold: 40, in_stock: 0, to_order: 61, broken: 'red' as const } }, totals }] };
const planned = { ...data, summary, moderate: [soldShirt, data.moderate[1]] };

it('leads with the buy plan, with the horizon inside it and a key for the table', async () => {
  vi.mocked(buyingSheetApi.get).mockResolvedValue(planned);
  mount();
  const plan = await screen.findByRole('region', { name: 'Your plan for the next 45 days' });
  expect(plan).toHaveTextContent('8,837 units to make');
  expect(screen.getAllByRole('radio', { name: '30 Days' })).toHaveLength(1);
  expect(plan).toContainElement(screen.getByRole('radio', { name: '30 Days' }));
  const key = screen.getByRole('note', { name: 'How to read the table' });
  expect(key).toHaveTextContent('Net to Produce = Forecast − Current stock − On order');
  expect(key).toHaveTextContent('Sold out, still selling');
  expect(key).toHaveTextContent('Under 7 days of stock left');
  expect(within(plan).getByText(/^Forecast updated/)).toHaveTextContent(/Sheet worked out/);
  expect(within(plan).getByRole('button', { name: exportName })).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 1, name: 'Buying sheet' })).toHaveClass('sr-only');
  expect(screen.queryByText('What to produce today, by article, color and size')).not.toBeInTheDocument();
});

it('opens exactly one Buy first article on its own tab, says so, and can show all again', async () => {
  vi.mocked(buyingSheetApi.get).mockResolvedValue(planned);
  mount();
  const first = await screen.findByRole('region', { name: 'Buy first' });
  const buttons = within(first).getAllByRole('button', { name: /^Show .* in the table$/ });
  expect(buttons[0]).toHaveAccessibleName('Show Shirt, Blue, L in the table');
  fireEvent.click(screen.getByRole('checkbox', { name: 'Has orders' }));
  fireEvent.click(buttons[0]);
  expect(screen.getByTestId('location')).toHaveTextContent('tab=moderate');
  expect(screen.getByRole('checkbox', { name: 'Has orders' })).not.toBeChecked();
  expect(screen.getByRole('status', { name: 'Table focus' })).toHaveTextContent('Showing Shirt only');
  const table = screen.getByRole('region', { name: 'Variant replenishment table' });
  expect(within(table).getByText('Shirt')).toBeInTheDocument();
  expect(within(table).queryByText('Trousers')).not.toBeInTheDocument();
  expect(table).toHaveFocus();
  fireEvent.click(screen.getByRole('button', { name: 'Show all articles' }));
  expect(within(screen.getByRole('region', { name: 'Variant replenishment table' })).getByText('Trousers')).toBeInTheDocument();
  expect(screen.queryByRole('status', { name: 'Table focus' })).not.toBeInTheDocument();
});

it('keeps the plan labelled with the horizon it was worked out for while a new one loads', async () => {
  vi.mocked(buyingSheetApi.get).mockResolvedValue(planned);
  mount();
  await screen.findByRole('region', { name: 'Your plan for the next 45 days' });
  vi.mocked(buyingSheetApi.get).mockReturnValue(new Promise(() => undefined));
  fireEvent.click(screen.getByRole('radio', { name: '30 Days' }));
  await waitFor(() => expect(buyingSheetApi.get).toHaveBeenCalledWith(30));
  const plan = screen.getByRole('region', { name: 'Your plan for the next 45 days' });
  expect(plan).toHaveAttribute('aria-busy', 'true');
  expect(screen.getByRole('radio', { name: '30 Days' })).toBeChecked();
});

it('says once, in the plan, which sizes could not be worked out', async () => {
  const unknown = { ...cell, status: 'no_forecast' as const, forecast: null, to_order: null };
  vi.mocked(buyingSheetApi.get).mockResolvedValue({ ...planned, summary: { ...summary, unknown_sizes: 1 },
    winning: [{ ...style, colours: [{ colour: 'Black', cells: { M: unknown }, totals }] }, broken] });
  mount();
  expect(await screen.findByText('1 size could not be worked out. It is not in these totals or the export.')).toBeInTheDocument();
  expect(screen.queryByText(/sizes could not be calculated/)).not.toBeInTheDocument();
});

it('turns on the broken-size filter from the plan', async () => {
  vi.mocked(buyingSheetApi.get).mockResolvedValue(planned);
  mount(<BuyingSheetPage />, '/?tab=production');
  const plan = await screen.findByRole('region', { name: 'Your plan for the next 45 days' });
  fireEvent.click(within(plan).getByRole('button', { name: 'Show broken sizes in the table' }));
  expect(screen.getByTestId('location')).toHaveTextContent('tab=winning');
  expect(screen.getByRole('checkbox', { name: 'Broken sizes only' })).toBeChecked();
  const table = within(screen.getByRole('region', { name: 'Variant replenishment table' }));
  expect(table.getByText('Anarkali')).toBeInTheDocument();
  expect(table.queryByText('Kurti')).not.toBeInTheDocument();
});

it('works without a plan summary from an older server', async () => {
  mount();
  await screen.findByText('Kurti');
  expect(screen.queryByRole('region', { name: /Your plan/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Buy first' })).not.toBeInTheDocument();
  expect(screen.getByRole('radio', { name: '45 Days' })).toBeChecked();
});
