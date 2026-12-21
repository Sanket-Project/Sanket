import React from "react";
import { createRoot } from "react-dom/client";
import { Select } from "../src/components/ui/Select";
import { ForecastChart } from "../src/components/charts/ForecastChart";
import { BranchSales } from "../src/components/charts/BranchSales";
import "../src/styles/index.css";

createRoot(document.getElementById("root")!).render(<main style={{ padding: 24 }}>
  <Select size="sm" label="sm" options={[{ value: "week", label: "Weekly sales" }]} />
  <Select size="md" label="md" options={[{ value: "week", label: "Weekly sales" }]} />
  <p>Synthetic chart fixtures · no workspace data</p>
  <ForecastChart rows={[
    { sku_id: "fixture", forecast_date: "2026-11-02", p10: 8, p50: 10, p90: 12 },
    { sku_id: "fixture", forecast_date: "2026-11-09", p10: 10, p50: 13, p90: 17 },
  ]} />
  <BranchSales period="Synthetic review" rows={[
    { name: "North", amount: 75, units: 3, currency: "INR" },
    { name: "South", amount: 25, units: 1, currency: "INR" },
    { name: "East", amount: 20, units: 1, currency: "INR" },
    { name: "West", amount: 15, units: 1, currency: "INR" },
    { name: "Central", amount: 10, units: 1, currency: "INR" },
    { name: "Coastal", amount: 5, units: 1, currency: "INR" },
  ]} />
</main>);
