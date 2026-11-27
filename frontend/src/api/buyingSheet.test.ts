import { expect, it, vi } from 'vitest';
import { buyingSheetApi } from './buyingSheet';
import { exportApi } from './export';
import { apiClient } from './client';

vi.mock('./client', () => ({ apiClient: { get: vi.fn(), put: vi.fn(), post: vi.fn() } }));

it('reads and writes email settings and explicitly confirms a test', async () => {
  const body = { enabled: true, recipients: ['buyer@example.com'], send_hour: 8, timezone: 'Asia/Kolkata' };
  vi.mocked(apiClient.get).mockResolvedValue({ data: { config: body } });
  expect(await buyingSheetApi.getSend()).toEqual({ config: body });
  expect(apiClient.get).toHaveBeenCalledWith('/buying-sheet/send');
  vi.mocked(apiClient.put).mockResolvedValue({ data: { config: body } });
  await buyingSheetApi.updateSend(body);
  expect(apiClient.put).toHaveBeenCalledWith('/buying-sheet/send', body);
  vi.mocked(apiClient.post).mockResolvedValue({ data: { state: 'sent' } });
  expect(await buyingSheetApi.sendTest()).toEqual({ state: 'sent' });
  expect(apiClient.post).toHaveBeenCalledWith('/buying-sheet/send/test', { confirm: true });
});

it('loads the sheet and saves counts', async () => {
  vi.mocked(apiClient.get).mockResolvedValue({ data: { state: 'ready' } });
  expect(await buyingSheetApi.get()).toEqual({ state: 'ready' });
  expect(apiClient.get).toHaveBeenCalledWith('/buying-sheet', { params: { horizon: 45 } });
  vi.mocked(apiClient.put).mockResolvedValue({ data: { winning_count: 2, moderate_count: 3 } });
  await buyingSheetApi.updateSettings({ winning_count: 2, moderate_count: 3 });
  expect(apiClient.put).toHaveBeenCalledWith('/buying-sheet/settings', { winning_count: 2, moderate_count: 3 });
});

it('downloads the blob using the server generation date', async () => {
  vi.mocked(apiClient.get).mockResolvedValue({ data: new Blob(['xlsx']), headers: {
    'content-disposition': 'attachment; filename="sanket_procurement_fashion_2026-10-30_45d.xlsx"' } });
  URL.createObjectURL = vi.fn(() => 'blob:sheet');
  URL.revokeObjectURL = vi.fn();
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    expect(this.download).toBe('sanket_procurement_fashion_2026-10-30_45d.xlsx');
  });
  await exportApi.procurementXlsx('fashion', 45);
  expect(click).toHaveBeenCalled();
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:sheet');
  click.mockRestore();
});
