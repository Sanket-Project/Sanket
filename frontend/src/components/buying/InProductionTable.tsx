import { useState } from 'react';
import toast from 'react-hot-toast';
import { buyingSheetApi, type LockedColour } from '@/api/buyingSheet';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { getErrorMessage } from '@/utils/errors';
import { bySize } from './matrixColumns';

interface Props { locks: LockedColour[]; onReleased: () => void }

export function InProductionTable({ locks, onReleased }: Props) {
  const [receiving, setReceiving] = useState<LockedColour | null>(null);
  const [busy, setBusy] = useState(false);
  const release = async (lock: LockedColour, reason: 'unlocked' | 'received') => {
    setBusy(true);
    try { await buyingSheetApi.release(lock.lock_id, reason); setReceiving(null); onReleased(); }
    catch (error) { toast.error(getErrorMessage(error)); }
    finally { setBusy(false); }
  };
  return <div className="rp-scroll" tabIndex={0} role="region" aria-label="Articles in production">
    <table className="rp-table rp-locks">
      <caption className="sr-only">Article colours in production</caption>
      <thead><tr>
        {['SKU', 'Article', 'Color', 'Sizes locked', 'Total', 'Locked', 'Expected', 'Actions'].map(title => <th key={title} scope="col">{title}</th>)}
      </tr></thead>
      <tbody>{locks.map(lock => <tr key={lock.lock_id}>
        <td className="font-mono">{lock.style_code ?? '—'}</td>
        <th scope="row">{lock.name}</th>
        <td>{lock.colour}</td>
        <td>
          {Object.keys(lock.quantities).sort(bySize).map(size => `${size} ${lock.quantities[size]}`).join(' · ') || (lock.skipped_sizes.length ? 'Not calculated' : 'None needed')}
          {lock.skipped_sizes.length > 0 && <span className="rp-reason block">{lock.skipped_sizes.join(', ')} not calculated</span>}
        </td>
        <td className="rp-total">{Object.keys(lock.quantities).length || !lock.skipped_sizes.length ? Object.values(lock.quantities).reduce((sum, units) => sum + units, 0) : '—'}</td>
        <td>{new Date(lock.locked_at).toLocaleDateString()}<span className="rp-reason block">{lock.locked_by}</span></td>
        <td>{new Date(`${lock.expected_on}T00:00:00`).toLocaleDateString()}{lock.overdue && <span className="block"><Badge variant="info">Overdue</Badge></span>}</td>
        <td><div className="flex gap-2">
          <Button size="sm" variant="secondary" disabled={busy} aria-label={`Unlock ${lock.name} ${lock.colour}`} onClick={() => void release(lock, 'unlocked')}>Unlock</Button>
          <Button size="sm" variant="secondary" disabled={busy} aria-label={`Mark ${lock.name} ${lock.colour} received`} onClick={() => setReceiving(lock)}>Mark Received</Button>
        </div></td>
      </tr>)}</tbody>
    </table>
    <ConfirmDialog open={receiving !== null} title="Mark received" tone="primary" confirmLabel="Mark Received" loading={busy}
      message="Import the new stock first, or this article can return at its old quantity."
      onClose={() => setReceiving(null)} onConfirm={() => { if (receiving) void release(receiving, 'received'); }} />
  </div>;
}
