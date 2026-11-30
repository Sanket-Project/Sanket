import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import clsx from "clsx";
import { DollarSign, Package, Receipt, Clock, Plug } from "@/components/ui/icons";
import { integrationsApi } from "@/api/integrations";
import { useWebSocket } from "@/hooks/useWebSocket";
import { fmtCompact, fmtRelative } from "@/utils/format";
import { MetricTile } from "@/components/ui/MetricTile";
import { PageHeader } from "@/components/ui/PageHeader";
import { Section } from "@/components/ui/Section";
import { LoadingState, QueryBoundary, UnavailableState } from "@/components/ui/StateViews";

const LIVE_KEY = ["integration", "shopify", "live"];

function Sparkline({ data }: { data: number[] }) {
  const max = Math.max(1, ...data);
  return (
    <div className="flex h-24 items-end gap-1" role="img" aria-label={`Units per hour for the last ${data.length} hours, highest ${max}`}>
      {data.map((v, i) => <div key={i} className="flex-1 rounded-t bg-[var(--chart-actual)] opacity-80" style={{ height: `${Math.max(2, (v / max) * 100)}%` }} title={`${v} units`} />)}
    </div>
  );
}

export const LiveSalesPage = () => {
  const qc = useQueryClient();
  const { isConnected, subscribe } = useWebSocket();
  const query = useQuery({ queryKey: LIVE_KEY, queryFn: integrationsApi.shopifyLive, refetchInterval: 30_000 });
  useEffect(() => subscribe((evt) => { if (evt.type === "sale.created") void qc.invalidateQueries({ queryKey: LIVE_KEY }); }), [subscribe, qc]);
  const storeConnected = query.data?.connected === true;
  const pill = !storeConnected ? { label: "Not connected", on: false } : isConnected ? { label: "Live", on: true } : { label: "Checking every 30 s", on: false };

  return (
    <div className="space-y-6">
      <PageHeader title="Live Sales" description="Real-time order activity from your connected Shopify store."
        actions={<span className="inline-flex items-center gap-1.5 rounded-lg bg-surface-2 px-2.5 py-1 text-xs font-medium text-content-muted">
          <span aria-hidden="true" className={clsx("h-2 w-2 rounded-full", pill.on ? "bg-emerald-500" : "bg-surface-3")} />{pill.label}</span>} />
      <QueryBoundary query={query} loading={<LoadingState variant="card" label="Loading live sales" />} errorTitle="Live sales unavailable" retryLabel="Retry live sales">
        {(data) => !data.connected ? (
          <UnavailableState title="No store connected"
            reason="Connect a Shopify store to start monitoring live sales. Orders flow in automatically every few minutes, or instantly via webhooks once deployed."
            action={<Link to="/workspace/integrations" className="focus-ring inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2.5 text-sm font-medium text-[var(--accent-fg)]"><Plug size={15} aria-hidden="true" />Connect Shopify</Link>} />
        ) : (<>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <MetricTile label="Revenue today" provenance="recorded" icon={<DollarSign size={16} aria-hidden="true" />} value={data.today_revenue.toLocaleString(undefined, { maximumFractionDigits: 0 })} hint="In your store's currency" />
            <MetricTile label="Units sold today" provenance="recorded" icon={<Package size={16} aria-hidden="true" />} value={fmtCompact(data.today_units)} />
            <MetricTile label="Orders today" provenance="recorded" icon={<Receipt size={16} aria-hidden="true" />} value={fmtCompact(data.today_orders)} />
            <MetricTile label="Last sale" provenance="recorded" icon={<Clock size={16} aria-hidden="true" />} value={data.last_sale_at ? fmtRelative(data.last_sale_at) : null} unavailableReason="No sale recorded yet today" />
          </div>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <Section className="lg:col-span-2" title="Units — last 24 hours" description="Hourly order volume" divider={false}>
              {data.sparkline_hourly.some((v) => v > 0) ? <Sparkline data={data.sparkline_hourly} /> : <p className="t-body py-8 text-center">No sales in the last 24 hours yet.</p>}
            </Section>
            <Section title="Recent orders" description="Most recent line items" divider={false}>
              {data.recent.length === 0 ? <p className="t-body py-6 text-center">Waiting for the first sale…</p> : (
                <ul className="max-h-80 divide-y divide-line overflow-y-auto">
                  {data.recent.map((r, i) => (
                    <li key={`${r.order_id}-${i}`} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0"><p className="truncate text-sm font-medium text-content">{r.sku_code ?? "—"}</p><p className="truncate text-xs text-content-subtle">{r.description ?? r.order_id ?? ""}</p></div>
                      <div className="shrink-0 text-right"><p className="text-sm font-medium tabular-nums text-content">{r.units}×</p><p className="text-xs text-content-subtle">{fmtRelative(r.sale_time)}</p></div>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          </div>
          <p className="text-xs text-content-subtle">Updates arrive live over websocket when available, and are refreshed at least every 30s. Polling pulls new orders every 5 minutes; webhooks deliver instantly once SANKET is deployed on a public URL.</p>
        </>)}
      </QueryBoundary>
    </div>
  );
};
