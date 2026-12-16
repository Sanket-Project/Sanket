import { AlertTriangle } from "@/components/ui/icons";
import clsx from "clsx";
import { Card } from "@/components/ui/Card";
import { CardLink } from "./CardLink";
import { fmtNumber } from "@/utils/format";

/** Open order decisions whose stock runs out before new stock can arrive. Same count as the former tile. */
export function StockAtRisk({ count, failed, pending, className }: { count: number; failed: boolean; pending: boolean; className?: string }) {
  return (
    <Card icon={<AlertTriangle size={17} aria-hidden="true" />} hue="terracotta" as="section" headingLevel={3} title="Stock at risk" description="Products that run out before new stock can arrive." className={clsx("flex flex-col", className)}>
      <p className="t-kpi">{failed ? "Unavailable" : pending ? "Loading…" : fmtNumber(count)}</p>
      <p className="mt-1 text-sm text-content-muted">
        {failed ? "Decisions could not be loaded" : pending ? "Checking open decisions…" : count === 1 ? "item will run out before new stock arrives" : "items will run out before new stock arrives"}
      </p>
      <CardLink to="/workspace/alerts">Open shortage alerts</CardLink>
    </Card>
  );
}
