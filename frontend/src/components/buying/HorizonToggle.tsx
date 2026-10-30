import type { Horizon } from '@/api/buyingSheet';

const options: Horizon[] = [30, 40, 45];

export function HorizonToggle({ value, onChange }: { value: Horizon; onChange: (horizon: Horizon) => void }) {
  return <fieldset className="rp-horizon">
    <legend className="sr-only">Forecast horizon</legend>
    {options.map(days => <label key={days} className={days === value ? 'rp-horizon-on' : undefined}>
      <input type="radio" name="horizon" className="sr-only" checked={days === value} onChange={() => onChange(days)} />
      {days} Days
    </label>)}
  </fieldset>;
}
