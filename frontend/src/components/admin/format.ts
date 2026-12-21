/** Console dates are UTC everywhere, so two operators in different zones read the same thing. */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const COUNT = new Intl.NumberFormat("en-IN");

export const NONE_YET = "None yet";

const two = (n: number) => String(n).padStart(2, "0");

export function formatUtcDate(iso: string): string {
  const d = new Date(iso);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export function formatUtcTime(iso: string): string {
  const d = new Date(iso);
  return `${two(d.getUTCHours())}:${two(d.getUTCMinutes())} UTC`;
}

export function formatUtcDateTime(iso: string): string {
  return `${formatUtcDate(iso)}, ${formatUtcTime(iso)}`;
}

/** "just now", "5 min ago", "3 h ago", "1 day ago", "2 days ago", or "never" for null. */
export function formatAge(iso: string | null, now: Date = new Date()): string {
  if (!iso) return "never";
  const seconds = (now.getTime() - new Date(iso).getTime()) / 1000;
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "1 day ago" : `${days} days ago`;
}

export function formatCount(n: number): string {
  return COUNT.format(n);
}

/** Paise to whole rupees with Indian grouping: 10000000 → "₹1,00,000". */
export function formatInr(paise: number): string {
  return `₹${COUNT.format(Math.round(paise / 100))}`;
}

/** "Not counted: 2 internal, 1 sandbox", leaving out zero parts; null when both are zero. */
export function formatNotCounted(nc: { internal: number; sandbox: number }): string | null {
  const parts = [
    nc.internal > 0 ? `${formatCount(nc.internal)} internal` : null,
    nc.sandbox > 0 ? `${formatCount(nc.sandbox)} sandbox` : null,
  ].filter(Boolean);
  return parts.length ? `Not counted: ${parts.join(", ")}` : null;
}
