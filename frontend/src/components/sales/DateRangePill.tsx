import { Calendar, ChevronDown } from "@/components/ui/icons";

interface Props {
  /** Accessible name of the native select laid over the pill. */
  label: string;
  /** The dates the range actually covers, e.g. "1 Oct 2025 – 29 Oct 2026". */
  text: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
}

/** Shows the covered dates; a native select across it keeps real keyboard and screen-reader behaviour. */
export const DateRangePill = ({ label, text, value, onChange, options }: Props) => (
  <div className="relative inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-xl border border-line bg-surface px-3 text-sm font-medium text-content shadow-sm transition-colors duration-fast ease-standard hover:border-line-strong focus-within:border-accent focus-within:shadow-[0_0_0_3px_var(--accent-ring)]">
    <Calendar size={18} aria-hidden="true" className="shrink-0 text-content-muted" />
    <span>{text}</span>
    <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-content-muted" />
    <select aria-label={label} value={value} onChange={event => onChange(event.target.value)}
      className="absolute inset-0 h-full w-full cursor-pointer appearance-none opacity-0">
      {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
  </div>
);
