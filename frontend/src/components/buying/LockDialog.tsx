import { useState } from 'react';
import toast from 'react-hot-toast';
import { buyingSheetApi, type Horizon } from '@/api/buyingSheet';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { getErrorMessage } from '@/utils/errors';

export interface LockTarget { product_id: string; colour: string; label: string }

interface Props { targets: LockTarget[]; horizon: Horizon; onClose: () => void; onLocked: () => void }

const today = () => { const now = new Date(); return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10); };

export function LockDialog({ targets, horizon, onClose, onLocked }: Props) {
  const [expected, setExpected] = useState('');
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    setSaving(true);
    try {
      await buyingSheetApi.lock({ expected_on: expected, horizon,
        items: targets.map(({ product_id, colour }) => ({ product_id, colour })) });
      toast.success(`${targets.length} moved to In Production`);
      onLocked();
    } catch (error) { toast.error(getErrorMessage(error)); } finally { setSaving(false); }
  };
  return <Modal open={targets.length > 0} onClose={onClose} title="Mark in production" size="sm" footer={<>
    <Button variant="secondary" onClick={onClose}>Cancel</Button>
    <Button onClick={() => void submit()} loading={saving} disabled={!expected}>Lock for Production</Button>
  </>}>
    <div className="space-y-4 text-sm">
      <p>These leave the daily procurement sheet until you unlock them or mark them received.</p>
      <ul className="list-disc space-y-1 pl-5">{targets.map(t => <li key={`${t.product_id}-${t.colour}`}>{t.label}</li>)}</ul>
      <label className="block font-medium">Expected completion
        <input type="date" required min={today()} value={expected} onChange={event => setExpected(event.target.value)}
          className="focus-ring mt-1 block h-10 w-full rounded-lg border border-line bg-surface px-3" />
      </label>
    </div>
  </Modal>;
}
