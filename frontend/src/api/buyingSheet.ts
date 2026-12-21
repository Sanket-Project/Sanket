import { apiClient } from './client';

export type Metric = 'sold' | 'forecast' | 'in_stock' | 'to_order';
export interface Totals { sold: number; forecast: number; in_stock: number; to_order: number; partial: boolean; partial_metrics: Metric[]; unknown_metrics?: Metric[] }
export interface SizeCell {
  sku_id: string | null; sku_code: string | null; sku_ids: string[]; sku_codes: string[];
  sold: number; forecast: number | null; in_stock: number | null; to_order: number | null;
  on_order: number | null; status: 'ok' | 'stock_stale' | 'no_forecast' | 'short_forecast';
  broken: 'red' | 'amber' | null;
}
export interface ColourBlock { colour: string; cells: Record<string, SizeCell>; totals: Totals }
export interface StyleBlock {
  product_id: string; name: string; category: string; style_code: string | null;
  rank: number; score: number; push: boolean; check_first: boolean;
  sizes: string[]; colours: ColourBlock[]; totals: Totals;
}
export type Horizon = 30 | 40 | 45;
export interface LockedColour {
  lock_id: string; product_id: string; name: string; style_code: string | null; colour: string;
  quantities: Record<string, number>; skipped_sizes: string[]; horizon_days: number; expected_on: string;
  locked_by: string; locked_at: string; overdue: boolean;
}
export interface LockRequest { items: { product_id: string; colour: string }[]; expected_on: string; horizon: Horizon }
export interface SheetSettings { winning_count: number; moderate_count: number }
export interface BuyingSheetSendInput {
  enabled: boolean; recipients: string[]; send_hour: number; timezone: string;
}
export type BuyingSheetSendStatus = null | string | {
  state: string; detail?: string; recipients: { recipient: string; state: string }[];
};
export interface BuyingSheetSendSettings extends BuyingSheetSendInput {
  configured_by: string | null; last_attempt_on: string | null;
  last_sent_on: string | null; last_status: BuyingSheetSendStatus;
}
export interface BuyingSheetSendResponse {
  config: BuyingSheetSendSettings;
  delivery: { configured: boolean; detail: string };
  worker_enabled: boolean;
}
/** The buy plan in a few numbers, over unlocked Winning and Moderate colours. Unknown cells are counted, never added as 0. */
export interface PlanSummary {
  units_to_make: number; demand: number; from_stock: number; from_on_order: number; surplus: number;
  articles_to_make: number; colours_to_make: number; sold_out_sizes: number; low_sizes: number; unknown_sizes: number;
  cost: number | null; cost_currency: string | null; sizes_missing_cost: number;
  cost_reason: 'missing_cost' | 'mixed_currency' | 'unknown_units' | null;
}
export interface BuyingSheet {
  generated_at: string; forecast_run_id: string | null; forecast_completed_at: string | null;
  state: 'ready' | 'no_forecast' | 'no_sales' | 'no_styles'; reason: string | null;
  coverage: { sheet_skus: number; forecast_skus: number; stock_skipped: number; missing_variant: number };
  settings: SheetSettings; horizon: Horizon; sample_data: boolean; winning: StyleBlock[]; moderate: StyleBlock[];
  in_production: LockedColour[]; slow_moving: StyleBlock[];
  /** Absent from servers older than 8 Nov 2026, and null unless the sheet is ready. */
  summary?: PlanSummary | null;
}
export const buyingSheetApi = {
  getSend: (): Promise<BuyingSheetSendResponse> => apiClient.get('/buying-sheet/send').then(r => r.data),
  updateSend: (body: BuyingSheetSendInput): Promise<BuyingSheetSendResponse> => apiClient.put('/buying-sheet/send', body).then(r => r.data),
  sendTest: (): Promise<{ state: string }> => apiClient.post('/buying-sheet/send/test', { confirm: true }).then(r => r.data),
  get: (horizon: Horizon = 45): Promise<BuyingSheet> => apiClient.get('/buying-sheet', { params: { horizon } }).then(r => r.data),
  lock: (body: LockRequest): Promise<{ id: string }[]> => apiClient.post('/buying-sheet/locks', body).then(r => r.data),
  release: (id: string, reason: 'unlocked' | 'received'): Promise<{ id: string }> =>
    apiClient.post(`/buying-sheet/locks/${id}/release`, { reason }).then(r => r.data),
  updateSettings: (body: SheetSettings): Promise<SheetSettings> => apiClient.put('/buying-sheet/settings', body).then(r => r.data),
};
