import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Search, Boxes, FileSpreadsheet } from "lucide-react";
import { skusApi } from "@/api/skus";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Table, type Column } from "@/components/ui/Table";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { PageLoader } from "@/components/ui/Spinner";
import { ImportModal } from "@/components/ui/ImportModal";
import { fmtNumber, fmtRelative } from "@/utils/format";
import type { Sku } from "@/types/api";
import { useFormattedCurrency } from "@/hooks/useFormattedCurrency";
import {
  parseFile,
  validateSkuRows,
  downloadSkuTemplate,
  SKU_REQUIRED_COLUMNS,
  SKU_ALL_COLUMNS,
} from "@/utils/csvImport";
import toast from "react-hot-toast";

export const SkusPage = () => {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const { formatPrice } = useFormattedCurrency();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ["skus", "list"],
    queryFn: () => skusApi.list({ limit: 200, active_only: true }),
  });

  if (isLoading) return <PageLoader />;
  const filtered =
    data?.filter(
      (s) =>
        !query ||
        s.sku_code.toLowerCase().includes(query.toLowerCase()) ||
        (s.description ?? "").toLowerCase().includes(query.toLowerCase()),
    ) ?? [];

  const columns: Column<Sku>[] = [
    {
      key: "sku",
      header: "SKU",
      render: (s) => (
        <div>
          <div className="font-mono text-xs text-slate-800">{s.sku_code}</div>
          {s.description && (
            <div className="text-xs text-slate-400 mt-0.5">{s.description}</div>
          )}
        </div>
      ),
    },
    {
      key: "price",
      header: "Cost / Price",
      align: "right",
      render: (s) => (
        <div className="text-right">
          <div className="text-slate-700 font-semibold">{formatPrice(s.unit_price, s.currency)}</div>
          <div className="text-[10px] text-slate-400 font-medium mt-0.5">{formatPrice(s.unit_cost, s.currency)} cost</div>
        </div>
      ),
    },
    {
      key: "stock",
      header: "Safety / Reorder",
      align: "right",
      render: (s) => (
        <div className="text-right">
          <div className="text-slate-700">{fmtNumber(s.safety_stock)}</div>
          <div className="text-xs text-slate-400">↻ {fmtNumber(s.reorder_point)}</div>
        </div>
      ),
    },
    {
      key: "lead",
      header: "Lead time",
      align: "right",
      render: (s) =>
        s.lead_time_days != null ? (
          <Badge variant={s.lead_time_days > 30 ? "warning" : "default"}>
            {s.lead_time_days}d
          </Badge>
        ) : (
          <span className="text-slate-400">—</span>
        ),
    },
    { key: "moq", header: "MOQ", align: "right", render: (s) => fmtNumber(s.moq) },
    {
      key: "updated",
      header: "Updated",
      render: (s) => <span className="text-slate-500 text-xs">{fmtRelative(s.updated_at)}</span>,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between animate-fade-in stagger-1">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-800">SKUs</h1>
          <p className="text-slate-500 mt-1">
            Stock-keeping units in the active industry — values flow into forecasting &amp; optimization
          </p>
        </div>
        <Button
          variant="secondary"
          icon={<FileSpreadsheet size={15} />}
          onClick={() => setImportOpen(true)}
        >
          Import CSV / Excel
        </Button>
      </div>

      <Card padding="sm" className="animate-fade-in stagger-2">
        <Input
          icon={<Search size={15} />}
          placeholder="Search SKU code or description…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </Card>

      <Card padding="sm" className="animate-fade-in stagger-3">
        <Table
          data={filtered}
          columns={columns}
          rowKey={(s) => s.id}
          onRowClick={(s) => navigate(`/workspace/skus/${s.id}`)}
          empty={
            <div className="space-y-2">
              <Boxes size={28} className="mx-auto text-slate-400" />
              <div className="text-slate-500">No SKUs yet.</div>
            </div>
          }
        />
      </Card>

      <ImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Import SKUs"
        description="Upload a CSV or Excel file to bulk-add SKUs and link them to existing products"
        requiredColumns={SKU_REQUIRED_COLUMNS}
        optionalColumns={SKU_ALL_COLUMNS.filter(
          (c) => !SKU_REQUIRED_COLUMNS.includes(c as (typeof SKU_REQUIRED_COLUMNS)[number]),
        )}
        tip='"product_external_id" must match the external_id of an existing product. Import products first if needed.'
        onDownloadTemplate={downloadSkuTemplate}
        onParse={async (file) => {
          const parsed = await parseFile(file);
          const validation = validateSkuRows(parsed.rows);
          return { parsed, validation };
        }}
        onImport={async (rows, onProgress) => {
          const result = await skusApi.bulkCreate(rows, onProgress);
          qc.invalidateQueries({ queryKey: ["skus"] });
          if (result.created > 0) {
            toast.success(`${result.created} SKU${result.created !== 1 ? "s" : ""} imported`);
          }
          return result;
        }}
      />
    </div>
  );
};
