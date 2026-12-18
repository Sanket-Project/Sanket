import type { ComponentStatus } from "@/api/admin";
import { AlertOctagon, AlertTriangle, CheckCircle2, CircleDashed } from "@/components/ui/icons";
import { COMPONENT_STATUS_LABEL } from "./labels";

const ICON = { ok: CheckCircle2, degraded: AlertTriangle, down: AlertOctagon, not_configured: CircleDashed } as const;
const TONE: Record<ComponentStatus, string> = {
  ok: "text-emerald-600 dark:text-emerald-400",
  degraded: "text-amber-600 dark:text-amber-400",
  down: "text-rose-600 dark:text-rose-400",
  not_configured: "text-content-subtle",
};

/** A status as its word plus an icon; the colour only repeats what the word says. */
export function ComponentStatusWord({ status }: { status: ComponentStatus }) {
  const Icon = ICON[status];
  return (
    <span className={`inline-flex items-center gap-1 ${TONE[status]}`}>
      <Icon size={14} aria-hidden="true" />
      <span>{COMPONENT_STATUS_LABEL[status]}</span>
    </span>
  );
}
