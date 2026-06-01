import type { IndustryCode, SignalStatus, GxPBatchStatus } from "@/types/api";

export const industryAccent: Record<IndustryCode, string> = {
  fashion: "#E91E63",
  electronics: "#00BCD4",
  pharma: "#4CAF50",
  agrocenter: "#16a34a",
};

export const industryGradient: Record<IndustryCode, string> = {
  fashion: "linear-gradient(135deg, #E91E63 0%, #F06292 100%)",
  electronics: "linear-gradient(135deg, #00BCD4 0%, #26C6DA 100%)",
  pharma: "linear-gradient(135deg, #4CAF50 0%, #66BB6A 100%)",
  agrocenter: "linear-gradient(135deg, #16a34a 0%, #22c55e 100%)",
};

export const industryDisplay: Record<IndustryCode, string> = {
  fashion: "Apparel & Fashion",
  electronics: "Consumer Electronics",
  pharma: "Pharmaceuticals",
  agrocenter: "Agricultural Inputs",
};

export const signalStatusColor: Record<SignalStatus, string> = {
  pending: "bg-yellow-500/20 text-yellow-300 border-yellow-500/30",
  validated: "bg-emerald-500/20 text-emerald-300 border-emerald-500/30",
  rejected: "bg-rose-500/20 text-rose-300 border-rose-500/30",
  expired: "bg-slate-500/20 text-slate-300 border-slate-500/30",
};

export const gxpStatusColor: Record<GxPBatchStatus, string> = {
  quarantine: "bg-yellow-500/20 text-yellow-300 border-yellow-500/30",
  released: "bg-emerald-500/20 text-emerald-300 border-emerald-500/30",
  rejected: "bg-rose-500/20 text-rose-300 border-rose-500/30",
  recalled: "bg-red-600/30 text-red-300 border-red-500/40",
  expired: "bg-slate-500/20 text-slate-300 border-slate-500/30",
};
