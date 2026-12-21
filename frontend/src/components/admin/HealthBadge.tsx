import { Badge } from "@astryxdesign/core/Badge";
import type { HealthBadge as HealthBadgeData } from "@/api/admin";
import { AlertTriangle, CheckCircle2, Clock } from "@/components/ui/icons";

const VARIANT = { red: "error", yellow: "warning", green: "neutral" } as const;
const ICON = { red: AlertTriangle, yellow: Clock, green: CheckCircle2 } as const;

/** Colour never carries meaning alone: every badge has its word, and the reasons follow as text. */
export function HealthBadge({ badge, showReasons = true }: { badge: HealthBadgeData; showReasons?: boolean }) {
  const Icon = ICON[badge.level];
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <Badge
        variant={VARIANT[badge.level]}
        label={badge.label}
        icon={
          <span aria-hidden="true" className="inline-flex">
            <Icon size={14} aria-hidden="true" />
          </span>
        }
      />
      {showReasons && badge.reasons.length > 0 && (
        <ul className="t-body list-none space-y-0.5 text-xs text-content-subtle">
          {badge.reasons.map((reason) => (
            <li key={reason.code}>{reason.text}</li>
          ))}
        </ul>
      )}
    </span>
  );
}
