import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ShoppingBag,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Link2,
  Unlink,
  Boxes,
  Warehouse,
  Receipt,
  ExternalLink,
} from "lucide-react";
import toast from "react-hot-toast";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { PageLoader } from "@/components/ui/Spinner";
import { integrationsApi, type IntegrationStatus } from "@/api/integrations";
import { industryDisplay } from "@/utils/colors";
import { useIndustryStore } from "@/stores/industry";
import { fmtRelative } from "@/utils/format";
import type { IndustryCode } from "@/types/api";

const SCOPE_FIELDS = [
  { key: "sync_products", label: "Products & SKUs", icon: <Boxes size={15} /> },
  { key: "sync_inventory", label: "Inventory levels", icon: <Warehouse size={15} /> },
  { key: "sync_orders", label: "Order history → sales", icon: <Receipt size={15} /> },
] as const;

type ScopeKey = (typeof SCOPE_FIELDS)[number]["key"];

const STAT_LABELS: Record<string, string> = {
  products: "Products",
  skus: "SKUs",
  inventory_levels: "Inventory rows",
  sales_rows: "Sales rows",
  orders: "Orders",
};

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    connected: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/20 dark:text-emerald-300 dark:border-emerald-800/40",
    syncing: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/20 dark:text-amber-300 dark:border-amber-800/40",
    error: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-900/20 dark:text-rose-300 dark:border-rose-800/40",
    disconnected: "bg-slate-100 text-slate-600 border-slate-200 dark:bg-white/5 dark:text-slate-300 dark:border-white/10",
  };
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold uppercase tracking-wider border ${map[status] ?? map.disconnected}`}>
      {status === "syncing" && <RefreshCw size={11} className="animate-spin" />}
      {status === "connected" && <CheckCircle2 size={11} />}
      {status === "error" && <AlertTriangle size={11} />}
      {status}
    </span>
  );
}

export const IntegrationsPage = () => {
  const qc = useQueryClient();
  const activeIndustry = useIndustryStore((s) => s.activeIndustry);

  const { data, isLoading } = useQuery({
    queryKey: ["integration", "shopify"],
    queryFn: integrationsApi.shopifyStatus,
    refetchInterval: (q) =>
      (q.state.data as IntegrationStatus | undefined)?.status === "syncing" ? 4000 : false,
  });

  // Connect form state
  const [shopDomain, setShopDomain] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [industry, setIndustry] = useState<IndustryCode>(activeIndustry);
  const [scope, setScope] = useState<Record<ScopeKey, boolean>>({
    sync_products: true,
    sync_inventory: true,
    sync_orders: true,
  });

  const connect = useMutation({
    mutationFn: () =>
      integrationsApi.shopifyConnect({
        shop_domain: shopDomain.trim(),
        access_token: accessToken.trim(),
        target_industry: industry,
        ...scope,
      }),
    onSuccess: (s) => {
      qc.setQueryData(["integration", "shopify"], s);
      qc.invalidateQueries({ queryKey: ["integration", "shopify"] });
      setAccessToken("");
      toast.success(`Connected to ${s.shop_name ?? s.shop_domain}`);
    },
    onError: (e: { response?: { data?: { detail?: string } } }) =>
      toast.error(e.response?.data?.detail ?? "Could not connect to Shopify"),
  });

  const sync = useMutation({
    mutationFn: () => integrationsApi.shopifySync(scope),
    onSuccess: () => {
      toast.success("Sync started — this can take a minute");
      qc.invalidateQueries({ queryKey: ["integration", "shopify"] });
    },
    onError: (e: { response?: { data?: { detail?: string } } }) =>
      toast.error(e.response?.data?.detail ?? "Could not start sync"),
  });

  const disconnect = useMutation({
    mutationFn: integrationsApi.shopifyDisconnect,
    onSuccess: (s) => {
      qc.setQueryData(["integration", "shopify"], s);
      toast.success("Shopify disconnected");
    },
  });

  if (isLoading || !data) return <PageLoader />;

  const isConnected = data.connected;
  const isSyncing = data.status === "syncing";

  return (
    <div className="space-y-6 animate-fade-in max-w-4xl">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Integrations</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Connect external data sources so PRISMA tracks your real catalog, stock, and sales.
        </p>
      </div>

      {/* Shopify card */}
      <Card padding="lg">
        <div className="flex items-start justify-between gap-4 mb-6">
          <div className="flex items-center gap-3">
            <div className="h-12 w-12 rounded-2xl flex items-center justify-center text-white shrink-0 bg-gradient-to-br from-emerald-500 to-green-600 shadow-lg">
              <ShoppingBag size={24} />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white tracking-tight">Shopify</h2>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Sync products, variants, inventory and order history.
              </p>
            </div>
          </div>
          <StatusBadge status={data.status} />
        </div>

        {data.status === "error" && data.error_message && (
          <div className="mb-5 flex items-start gap-2 p-3 rounded-xl bg-rose-50/70 border border-rose-200/70 dark:bg-rose-900/15 dark:border-rose-800/40 text-rose-700 dark:text-rose-300 text-sm">
            <AlertTriangle size={15} className="shrink-0 mt-0.5" />
            <span>{data.error_message}</span>
          </div>
        )}

        {!isConnected ? (
          /* ── Connect form ── */
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label="Store domain"
                name="shop_domain"
                placeholder="my-store.myshopify.com"
                value={shopDomain}
                onChange={(e) => setShopDomain(e.target.value)}
              />
              <div className="w-full">
                <label className="label">Target industry</label>
                <select
                  className="input"
                  value={industry}
                  onChange={(e) => setIndustry(e.target.value as IndustryCode)}
                >
                  {(Object.keys(industryDisplay) as IndustryCode[]).map((code) => (
                    <option key={code} value={code}>
                      {industryDisplay[code]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <Input
              label="Admin API access token"
              name="access_token"
              type="password"
              placeholder="shpat_••••••••••••••••"
              value={accessToken}
              onChange={(e) => setAccessToken(e.target.value)}
              hint="Shopify admin → Settings → Apps and sales channels → Develop apps → Admin API access token"
            />

            <div>
              <label className="label">What to sync</label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {SCOPE_FIELDS.map((f) => (
                  <label
                    key={f.key}
                    className="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 dark:border-white/10 cursor-pointer hover:bg-slate-50 dark:hover:bg-white/5 transition-colors"
                  >
                    <input
                      type="checkbox"
                      checked={scope[f.key]}
                      onChange={(e) => setScope((s) => ({ ...s, [f.key]: e.target.checked }))}
                      className="accent-violet-600"
                    />
                    <span className="text-slate-400">{f.icon}</span>
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">{f.label}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-3 pt-1">
              <Button
                variant="primary"
                icon={<Link2 size={15} />}
                loading={connect.isPending}
                disabled={!shopDomain.trim() || accessToken.trim().length < 10}
                onClick={() => connect.mutate()}
              >
                Connect Shopify
              </Button>
              <a
                href="https://help.shopify.com/en/manual/apps/app-types/custom-apps"
                target="_blank"
                rel="noreferrer"
                className="text-xs font-semibold text-violet-600 hover:text-violet-700 inline-flex items-center gap-1"
              >
                How to create a token <ExternalLink size={11} />
              </a>
            </div>
          </div>
        ) : (
          /* ── Connected view ── */
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <Meta label="Store" value={data.shop_name ?? data.shop_domain ?? "—"} />
              <Meta label="Industry" value={data.target_industry ?? "—"} />
              <Meta label="Last sync" value={data.last_sync_at ? fmtRelative(data.last_sync_at) : "Never"} />
              <Meta label="Result" value={data.last_sync_status ?? "—"} />
            </div>

            {data.last_sync_stats && Object.keys(STAT_LABELS).some((k) => k in data.last_sync_stats) && (
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                {Object.entries(STAT_LABELS).map(([key, label]) =>
                  key in data.last_sync_stats ? (
                    <div key={key} className="p-3 rounded-xl bg-slate-50/70 dark:bg-white/5 border border-slate-200/60 dark:border-white/10">
                      <div className="text-lg font-black text-slate-900 dark:text-white tabular-nums">
                        {Number(data.last_sync_stats[key] ?? 0).toLocaleString()}
                      </div>
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{label}</div>
                    </div>
                  ) : null,
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button
                variant="primary"
                icon={<RefreshCw size={15} className={isSyncing ? "animate-spin" : ""} />}
                loading={sync.isPending}
                disabled={isSyncing}
                onClick={() => sync.mutate()}
              >
                {isSyncing ? "Syncing…" : "Sync now"}
              </Button>
              <Button
                variant="ghost"
                icon={<Unlink size={15} />}
                loading={disconnect.isPending}
                onClick={() => disconnect.mutate()}
              >
                Disconnect
              </Button>
            </div>

            <p className="text-[11px] text-slate-400 dark:text-slate-500">
              Note: lead time, MOQ, safety stock and reorder points aren't provided by Shopify — set those in SKUs.
            </p>
          </div>
        )}
      </Card>
    </div>
  );
};

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div className="p-3 rounded-xl bg-slate-50/70 dark:bg-white/5 border border-slate-200/60 dark:border-white/10">
      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{label}</div>
      <div className="text-sm font-bold text-slate-800 dark:text-slate-100 mt-0.5 truncate capitalize">{value}</div>
    </div>
  );
}
