import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { forecastBoardApi, type BoardCard, type BoardSource, type WhyResponse } from "@/api/forecastBoard";
import { explanationDriverLabel, signedPoints } from "@/components/charts/ForecastChangeExplanation";
import { ForecastChart } from "@/components/charts/ForecastChart";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { LoadingState, QueryBoundary } from "@/components/ui/StateViews";
import { useWorkspaceIndustry } from "@/hooks/useWorkspaceIndustry";
import { useAuthStore } from "@/stores/auth";
import { fmtNumber } from "@/utils/format";
import { LocationForecastView } from "./LocationForecastView";
import { cardTitle } from "./SkuCard";

const signed = (units: number) => (units < 0 ? `− ${fmtNumber(-units)}` : fmtNumber(units));
const Label = ({ children }: { children: string }) => <h3 className="mb-1 mt-4 text-xs font-medium text-content">{children}</h3>;

function Working({ rows }: { rows: WhyResponse["working"] }) {
  return <dl className="text-sm">
    {rows.map((row) => <div key={row.label} className={row.total ? "mt-1 flex justify-between gap-4 border-t border-line-strong pt-1.5 font-medium text-content" : "flex justify-between gap-4 py-0.5"}>
      <dt>{row.label}</dt>
      <dd className="tabular-nums text-content">{row.total ? `${fmtNumber(row.units)} units` : signed(row.units)}</dd>
    </div>)}
  </dl>;
}

function Warehouses({ rows }: { rows: WhyResponse["warehouses"] }) {
  return <table className="w-full text-left text-sm tabular-nums">
    <caption className="sr-only">Stock and sales by warehouse</caption>
    <thead className="text-xs text-content-muted"><tr>
      <th scope="col" className="py-1 font-medium">Warehouse</th>
      <th scope="col" className="py-1 text-right font-medium">In stock</th>
      <th scope="col" className="py-1 text-right font-medium">Sold per week</th>
      <th scope="col" className="py-1 text-right font-medium">Lasts</th>
    </tr></thead>
    <tbody>{rows.map((row) => <tr key={row.name} className="border-t border-line text-content">
      <th scope="row" className="py-1 font-normal">{row.name}</th>
      <td className="py-1 text-right">{fmtNumber(row.available_units)}</td>
      <td className="py-1 text-right">{row.weekly_units == null ? "No data" : fmtNumber(row.weekly_units)}</td>
      <td className="py-1 text-right">{row.cover_days == null ? "Unknown" : `${fmtNumber(row.cover_days)} days`}</td>
    </tr>)}</tbody>
  </table>;
}

// Mounts the warehouse forecast only once its disclosure is opened, so closed pop-ups never query /locations/forecast.
function WarehouseForecast({ skuId, runId }: { skuId: string; runId: string }) {
  const [open, setOpen] = useState(false);
  return <details className="mt-2 border-t border-line pt-3" onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary className="focus-ring cursor-pointer rounded py-1 text-sm font-medium text-content">Forecast by warehouse</summary>
    {open && <div className="mt-3"><LocationForecastView skuId={skuId} runId={runId} /></div>}
  </details>;
}

function Body({ card, data }: { card: BoardCard; data: WhyResponse }) {
  return <>
    <p className="text-xs text-content-muted">{cardTitle(data)} · {data.sku_code}</p>
    <p className="mt-3 rounded-lg bg-surface-2 p-3 text-sm leading-relaxed text-content">{data.lead}</p>
    <p className="mt-2 text-sm">{data.speed}</p>
    {data.working.length > 0 && <><Label>How we got to this number</Label><Working rows={data.working} /></>}
    {data.other_actions.length > 0 && <><Label>Also suggested</Label><ul className="list-disc space-y-0.5 pl-5">{data.other_actions.map((text) => <li key={text}>{text}</li>)}</ul></>}
    {data.facts.length > 0 && <><Label>What shaped this forecast</Label><ul className="list-disc space-y-0.5 pl-5">{data.facts.map((text) => <li key={text}>{text}</li>)}{data.readiness_reasons.map((text) => <li key={text}>{text}</li>)}</ul></>}
    {data.warehouses.length > 0 && <><Label>By warehouse</Label><Warehouses rows={data.warehouses} /></>}
    {data.flags.length > 0 && <ul className="mt-3 space-y-1 text-xs">{data.flags.map((text) => <li key={text}>{text}</li>)}</ul>}
    {data.hybrid && <>
      <Label>Trend signals</Label>
      <p>{data.hybrid.message}</p>
      {data.hybrid.drivers.length > 0 && <ul className="mt-1 space-y-0.5">{data.hybrid.drivers.map((driver) => <li key={`${driver.source}-${driver.series_key}`} className="flex justify-between gap-4">
        <span>{explanationDriverLabel(driver)}</span><span className="tabular-nums text-content">{signedPoints(driver.contribution_pct)}</span>
      </li>)}</ul>}
    </>}
    <details className="mt-4 border-t border-line pt-3">
      <summary className="focus-ring cursor-pointer rounded py-1 text-sm font-medium text-content">See the full chart</summary>
      <div className="mt-3"><ForecastChart compact height={220} unitLabel="units / week"
        rows={card.forecast.map((p) => ({ sku_id: card.sku_id, forecast_date: p.week, p10: p.p10, p50: p.p50, p90: p.p90 }))}
        history={card.history.map((p) => ({ date: p.week, actual: p.units }))} /></div>
    </details>
    <WarehouseForecast skuId={card.sku_id} runId={data.run_id} />
  </>;
}

export function WhyDialog({ card, onClose, source = "baseline" }: { card: BoardCard | null; onClose: () => void; source?: BoardSource }) {
  const tenant = useAuthStore((state) => state.tenantId);
  const industry = useWorkspaceIndustry();
  const query = useQuery({
    queryKey: ["forecast-board-why", tenant, industry, card?.sku_id, source],
    queryFn: () => forecastBoardApi.why(card!.sku_id, source),
    enabled: card != null, retry: false,
  });
  return <Modal open={card != null} onClose={onClose} size="lg" title={query.data?.title ?? "Why this advice?"}
    footer={<>
      <Button variant="secondary" onClick={onClose}>Close</Button>
      {query.data?.decision_id && <Link to="/workspace/decisions" className="btn-secondary">Open in Decisions</Link>}
    </>}>
    {card && <QueryBoundary query={query} loading={<LoadingState variant="lines" rows={5} label="Loading explanation" />}
      errorTitle="This explanation could not be loaded" retryLabel="Retry explanation">
      {(data) => <Body card={card} data={data} />}
    </QueryBoundary>}
  </Modal>;
}
