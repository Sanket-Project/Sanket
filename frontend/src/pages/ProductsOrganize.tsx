import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { ArrowLeft, Layers } from "@/components/ui/icons";
import { productsApi } from "@/api/products";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState, LoadingState } from "@/components/ui/StateViews";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { getErrorMessage } from "@/utils/errors";
import { isCatchAll, styleNoun } from "@/utils/catalog";
import type { OrganizeGroupBody, OrganizeSku } from "@/types/api";

interface Draft {
  key: string;
  name: string;
  category: string;
  brand: string | null;
  skus: OrganizeSku[];
  ticked: Set<string>;
}

const variantLabel = (s: OrganizeSku) => [s.color, s.size].filter(Boolean).join(" · ") || s.description || "—";
const capitalise = (s: string) => `${s[0].toUpperCase()}${s.slice(1)}`;

/**
 * Group SKUs that sit in "Imported items" into styles.
 *
 * The server suggests groups with the same rule the importer uses; the owner
 * names each style, gives it a category, and creates them all in one go.
 * Nothing is saved until "Create" — and then everything or nothing is.
 */
export const ProductsOrganizePage = () => {
  const industry = useWorkspaceIndustry();
  const noun = styleNoun(industry);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const suggestions = useQuery({ queryKey: ["products", "organize", "suggestions"], queryFn: productsApi.organizeSuggestions });
  const existing = useQuery({ queryKey: ["products", "list", "all"], queryFn: productsApi.listAll });
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [targets, setTargets] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!suggestions.data) return;
    setDrafts(suggestions.data.groups.map((g) => ({
      key: g.key, name: g.name, category: g.category ?? "", brand: g.brand,
      skus: g.skus, ticked: new Set(g.skus.map((s) => s.id)),
    })));
  }, [suggestions.data]);

  const leftovers = suggestions.data?.leftovers ?? [];
  const styles = (existing.data ?? []).filter((p) => !isCatchAll(p));
  const update = (key: string, patch: Partial<Draft>) =>
    setDrafts((old) => old.map((d) => (d.key === key ? { ...d, ...patch } : d)));

  const body = useMemo<OrganizeGroupBody[]>(() => {
    const extra: Record<string, string[]> = {};
    const intoProducts: Record<string, string[]> = {};
    for (const [skuId, target] of Object.entries(targets)) {
      if (target.startsWith("group:")) (extra[target.slice(6)] ??= []).push(skuId);
      if (target.startsWith("product:")) (intoProducts[target.slice(8)] ??= []).push(skuId);
    }
    const fromDrafts = drafts
      .map((d) => ({
        name: d.name.trim(), category: d.category.trim(), brand: d.brand,
        sku_ids: [...d.skus.filter((s) => d.ticked.has(s.id)).map((s) => s.id), ...(extra[d.key] ?? [])],
      }))
      .filter((g) => g.sku_ids.length > 0);
    return [...fromDrafts, ...Object.entries(intoProducts).map(([product_id, sku_ids]) => ({ product_id, sku_ids }))];
  }, [drafts, targets]);
  const newCount = body.filter((g) => !g.product_id).length;
  const incomplete = body.some((g) => !g.product_id && (!g.name || !g.category));

  const save = useMutation({
    mutationFn: () => productsApi.organize(body),
    onSuccess: (r) => {
      toast.success(`${r.styles_created} ${styleNoun(industry, r.styles_created !== 1)} created, ${r.skus_moved} items organized.`);
      qc.invalidateQueries({ queryKey: ["products"] });
      qc.invalidateQueries({ queryKey: ["skus"] });
      navigate("/workspace/products");
    },
    onError: (e) => setError(getErrorMessage(e, "Nothing was changed. Please try again.")),
  });

  const header = (
    <div className="space-y-4">
      <Link to="/workspace/products" className="focus-ring inline-flex items-center gap-2 rounded text-sm font-medium text-content-muted hover:text-content">
        <ArrowLeft size={14} aria-hidden="true" /> Back to Products
      </Link>
      <PageHeader
        title={`Organize into ${styleNoun(industry, true)}`}
        description={`Each ${noun} is one product with its colours and sizes. Check the groups we found, give each a category, and create them in one go.`}
      />
    </div>
  );
  if (suggestions.isPending) return <div className="space-y-6">{header}<LoadingState variant="card" label="Finding groups" /></div>;
  if (suggestions.isError) {
    return <div className="space-y-6">{header}<ErrorState title="Suggestions could not be loaded" retryLabel="Retry" onRetry={() => void suggestions.refetch()} /></div>;
  }
  if (suggestions.data.groups.length === 0 && leftovers.length === 0) {
    return <div className="space-y-6">{header}<EmptyState icon={<Layers size={20} aria-hidden="true" />} title={`Every item is in a ${noun}.`} /></div>;
  }

  return (
    <div className="space-y-6">
      {header}
      {drafts.map((d) => (
        <fieldset key={d.key} aria-label={d.name || "Unnamed"} className="space-y-3 rounded-2xl border border-line bg-surface p-4">
          <legend className="sr-only">{d.name || "Unnamed"}</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <Input label={`${capitalise(noun)} name`} value={d.name} required requiredMark onChange={(e) => update(d.key, { name: e.target.value })} />
            <Input label="Category" value={d.category} required requiredMark placeholder="e.g. Blazers" onChange={(e) => update(d.key, { category: e.target.value })} />
          </div>
          <ul className="grid gap-1 sm:grid-cols-2">
            {d.skus.map((s) => (
              <li key={s.id}>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    aria-label={s.sku_code}
                    checked={d.ticked.has(s.id)}
                    onChange={(e) => {
                      const next = new Set(d.ticked);
                      if (e.target.checked) next.add(s.id);
                      else next.delete(s.id);
                      update(d.key, { ticked: next });
                    }}
                  />
                  <span className="font-mono text-xs">{s.sku_code}</span>
                  <span className="text-content-muted">{variantLabel(s)}</span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      ))}
      {leftovers.length > 0 && (
        <fieldset aria-label="Not grouped" className="space-y-2 rounded-2xl border border-line bg-surface-2 p-4">
          <legend className="sr-only">Not grouped</legend>
          <p className="text-sm text-content-muted">
            These items have no {noun} or name we could group by. Choose where each one goes, or leave it for later.
          </p>
          {leftovers.map((s) => (
            <div key={s.id} className="flex flex-wrap items-center gap-3 text-sm">
              <span className="font-mono text-xs">{s.sku_code}</span>
              <select
                aria-label={`Add ${s.sku_code} to`}
                className="input max-w-xs"
                value={targets[s.id] ?? ""}
                onChange={(e) => setTargets((old) => ({ ...old, [s.id]: e.target.value }))}
              >
                <option value="">Leave for later</option>
                {drafts.map((d) => <option key={d.key} value={`group:${d.key}`}>{d.name}</option>)}
                {styles.map((p) => <option key={p.id} value={`product:${p.id}`}>{p.name}</option>)}
              </select>
            </div>
          ))}
        </fieldset>
      )}
      {error && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{error}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <Button loading={save.isPending} disabled={body.length === 0 || incomplete} onClick={() => { setError(null); save.mutate(); }}>
          {newCount > 0 ? `Create ${newCount} ${styleNoun(industry, newCount !== 1)}` : "Save"}
        </Button>
        {incomplete && <p className="text-xs text-content-muted">Every new {noun} needs a name and a category.</p>}
      </div>
    </div>
  );
};
