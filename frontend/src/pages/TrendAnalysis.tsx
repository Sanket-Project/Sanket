import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  RefreshCw,
  Activity,
  TrendingUp,
  TrendingDown,
  Minus,
  Sprout,
  Cpu,
  Shirt,
  Pill,
  Globe,
  MessageSquare,
  BarChart2,
  Zap,
  Info,
} from "lucide-react";
import clsx from "clsx";
import toast from "react-hot-toast";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { trendsApi } from "@/api/trends";
import { useIndustryStore } from "@/stores/industry";
import type { TrendScore, TrendSignal, IndustryCode } from "@/types/api";

// ─────────────────────────────────────────────────────────────────────────────
// Industry config — theme colours, labels, icons, descriptions
// ─────────────────────────────────────────────────────────────────────────────
const INDUSTRY_CONFIG: Record<
  IndustryCode,
  {
    label: string;
    icon: React.ReactNode;
    accent: string;
    accentLight: string;
    accentBorder: string;
    gradient: string;
    description: string;
  }
> = {
  agrocenter: {
    label: "Agrocenter & Farm Inputs",
    icon: <Sprout size={18} />,
    accent: "text-emerald-600 dark:text-emerald-400",
    accentLight: "bg-emerald-50 dark:bg-emerald-900/20",
    accentBorder: "border-emerald-200 dark:border-emerald-800/50",
    gradient: "from-emerald-500 to-teal-600",
    description:
      "Tracks weather events, commodity prices, planting seasonality, and regulatory signals affecting farm-input demand.",
  },
  electronics: {
    label: "Consumer Electronics",
    icon: <Cpu size={18} />,
    accent: "text-cyan-600 dark:text-cyan-400",
    accentLight: "bg-cyan-50 dark:bg-cyan-900/20",
    accentBorder: "border-cyan-200 dark:border-cyan-800/50",
    gradient: "from-cyan-500 to-blue-600",
    description:
      "Monitors component supply signals, product launch cycles, competitor pricing moves, and consumer electronics search trends.",
  },
  fashion: {
    label: "Apparel & Fashion",
    icon: <Shirt size={18} />,
    accent: "text-pink-600 dark:text-pink-400",
    accentLight: "bg-pink-50 dark:bg-pink-900/20",
    accentBorder: "border-pink-200 dark:border-pink-800/50",
    gradient: "from-pink-500 to-fuchsia-600",
    description:
      "Analyses social buzz, fashion influencer sentiment, runway trend signals, and seasonal sell-through patterns.",
  },
  pharma: {
    label: "Pharmaceuticals",
    icon: <Pill size={18} />,
    accent: "text-teal-600 dark:text-teal-400",
    accentLight: "bg-teal-50 dark:bg-teal-900/20",
    accentBorder: "border-teal-200 dark:border-teal-800/50",
    gradient: "from-teal-500 to-cyan-600",
    description:
      "Tracks disease prevalence, regulatory approvals, generic competition, and healthcare spend indicators.",
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// Rich mock data per industry — used for live demo when API is unavailable
// ─────────────────────────────────────────────────────────────────────────────
const MOCK_SCORES: Record<IndustryCode, TrendScore> = {
  agrocenter: {
    industry: "agrocenter",
    score: 0.18,
    volatility: 0.22,
    sample_count: 142,
    by_kind: {
      economic_indicator: 0.12,
      commodity_price: 0.31,
      weather: 0.24,
      news_sentiment: 0.08,
    },
    drivers: [
      { series_key: "weather:la_nina_cooling", source: "weather", score: 0.42 },
      { series_key: "commodity:urea_fertilizer", source: "fred", score: 0.35 },
      { series_key: "fred:PPIACO", source: "fred", score: 0.19 },
      { series_key: "google:seed planting season", source: "google_trends", score: 0.28 },
      { series_key: "competitor:syngenta_price_cut", source: "synthetic", score: -0.14 },
    ],
    demand_factors: [
      { series_key: "fred:UNRATE", source: "fred", score: -0.08 },
      { series_key: "weather:rainfall_index_west", source: "weather", score: 0.22 },
    ],
    horizon_days: 90,
    as_of: new Date().toISOString(),
  },
  electronics: {
    industry: "electronics",
    score: -0.12,
    volatility: 0.41,
    sample_count: 198,
    by_kind: {
      economic_indicator: -0.09,
      social_buzz: 0.14,
      search_interest: 0.22,
      news_sentiment: -0.18,
      commodity_price: -0.31,
    },
    drivers: [
      { series_key: "google:best smartphone 2026", source: "google_trends", score: 0.38 },
      { series_key: "reddit:r/gadgets", source: "reddit", score: 0.21 },
      { series_key: "competitor:samsung_price_drop", source: "synthetic", score: -0.28 },
      { series_key: "google:laptop deals", source: "google_trends", score: 0.19 },
      { series_key: "news:chip shortage 2026", source: "news_api", score: -0.35 },
    ],
    demand_factors: [
      { series_key: "fred:UMCSENT", source: "fred", score: -0.12 },
      { series_key: "commodity:lithium_price", source: "fred", score: -0.29 },
    ],
    horizon_days: 90,
    as_of: new Date().toISOString(),
  },
  fashion: {
    industry: "fashion",
    score: 0.27,
    volatility: 0.18,
    sample_count: 231,
    by_kind: {
      social_buzz: 0.38,
      search_interest: 0.29,
      news_sentiment: 0.22,
      economic_indicator: 0.06,
    },
    drivers: [
      { series_key: "tiktok:ootd", source: "twitter", score: 0.52 },
      { series_key: "pinterest:quiet_luxury_aesthetic", source: "twitter", score: 0.47 },
      { series_key: "instagram:y2k_fashion", source: "twitter", score: 0.38 },
      { series_key: "reddit:r/femalefashionadvice", source: "reddit", score: 0.31 },
      { series_key: "google:summer fashion trends 2026", source: "google_trends", score: 0.29 },
    ],
    demand_factors: [
      { series_key: "fred:PCE", source: "fred", score: 0.14 },
      { series_key: "fred:UMCSENT", source: "fred", score: 0.08 },
    ],
    horizon_days: 90,
    as_of: new Date().toISOString(),
  },
  pharma: {
    industry: "pharma",
    score: 0.09,
    volatility: 0.14,
    sample_count: 167,
    by_kind: {
      economic_indicator: 0.07,
      news_sentiment: 0.14,
      regulatory: 0.18,
      search_interest: 0.11,
    },
    drivers: [
      { series_key: "news:fda_approval_oncology", source: "news_api", score: 0.41 },
      { series_key: "google:allergy medication shortage", source: "google_trends", score: 0.29 },
      { series_key: "news:generic_competition_metformin", source: "news_api", score: -0.22 },
      { series_key: "google:flu season forecast", source: "google_trends", score: 0.34 },
      { series_key: "fred:CPIMEDSL", source: "fred", score: 0.18 },
    ],
    demand_factors: [
      { series_key: "fred:UNRATE", source: "fred", score: -0.06 },
      { series_key: "news:insurance_coverage_change", source: "news_api", score: 0.11 },
    ],
    horizon_days: 90,
    as_of: new Date().toISOString(),
  },
};

const MOCK_ECONOMIC: Record<IndustryCode, TrendSignal[]> = {
  agrocenter: [
    { id: "e1", tenant_id: null, industry: "agrocenter", source: "fred", kind: "commodity_price", series_key: "PPIACO", category_tags: [], sku_tags: [], region: null, raw_value: 132.4, normalized_score: 0.31, confidence: 0.88, captured_at: new Date().toISOString(), payload: {} },
    { id: "e2", tenant_id: null, industry: "agrocenter", source: "fred", kind: "economic_indicator", series_key: "UNRATE", category_tags: [], sku_tags: [], region: null, raw_value: 4.1, normalized_score: -0.08, confidence: 0.92, captured_at: new Date().toISOString(), payload: {} },
    { id: "e3", tenant_id: null, industry: "agrocenter", source: "fred", kind: "commodity_price", series_key: "INDPRO", category_tags: [], sku_tags: [], region: null, raw_value: 103.8, normalized_score: 0.14, confidence: 0.85, captured_at: new Date().toISOString(), payload: {} },
    { id: "e4", tenant_id: null, industry: "agrocenter", source: "fred", kind: "economic_indicator", series_key: "UMCSENT", category_tags: [], sku_tags: [], region: null, raw_value: 68.2, normalized_score: 0.07, confidence: 0.79, captured_at: new Date().toISOString(), payload: {} },
    { id: "e5", tenant_id: null, industry: "agrocenter", source: "fred", kind: "commodity_price", series_key: "CPIAUCSL", category_tags: [], sku_tags: [], region: null, raw_value: 314.7, normalized_score: -0.12, confidence: 0.94, captured_at: new Date().toISOString(), payload: {} },
  ],
  electronics: [
    { id: "e1", tenant_id: null, industry: "electronics", source: "fred", kind: "economic_indicator", series_key: "UMCSENT", category_tags: [], sku_tags: [], region: null, raw_value: 64.8, normalized_score: -0.12, confidence: 0.89, captured_at: new Date().toISOString(), payload: {} },
    { id: "e2", tenant_id: null, industry: "electronics", source: "fred", kind: "commodity_price", series_key: "PPIACO", category_tags: [], sku_tags: [], region: null, raw_value: 141.2, normalized_score: -0.31, confidence: 0.91, captured_at: new Date().toISOString(), payload: {} },
    { id: "e3", tenant_id: null, industry: "electronics", source: "fred", kind: "economic_indicator", series_key: "PCE", category_tags: [], sku_tags: [], region: null, raw_value: 19284.5, normalized_score: 0.08, confidence: 0.86, captured_at: new Date().toISOString(), payload: {} },
    { id: "e4", tenant_id: null, industry: "electronics", source: "fred", kind: "economic_indicator", series_key: "INDPRO", category_tags: [], sku_tags: [], region: null, raw_value: 101.2, normalized_score: -0.09, confidence: 0.83, captured_at: new Date().toISOString(), payload: {} },
    { id: "e5", tenant_id: null, industry: "electronics", source: "fred", kind: "economic_indicator", series_key: "UNRATE", category_tags: [], sku_tags: [], region: null, raw_value: 4.1, normalized_score: -0.06, confidence: 0.92, captured_at: new Date().toISOString(), payload: {} },
  ],
  fashion: [
    { id: "e1", tenant_id: null, industry: "fashion", source: "fred", kind: "economic_indicator", series_key: "PCE", category_tags: [], sku_tags: [], region: null, raw_value: 19284.5, normalized_score: 0.14, confidence: 0.87, captured_at: new Date().toISOString(), payload: {} },
    { id: "e2", tenant_id: null, industry: "fashion", source: "fred", kind: "economic_indicator", series_key: "UMCSENT", category_tags: [], sku_tags: [], region: null, raw_value: 68.2, normalized_score: 0.08, confidence: 0.82, captured_at: new Date().toISOString(), payload: {} },
    { id: "e3", tenant_id: null, industry: "fashion", source: "fred", kind: "economic_indicator", series_key: "UNRATE", category_tags: [], sku_tags: [], region: null, raw_value: 4.1, normalized_score: -0.05, confidence: 0.91, captured_at: new Date().toISOString(), payload: {} },
    { id: "e4", tenant_id: null, industry: "fashion", source: "fred", kind: "commodity_price", series_key: "CPIAUCSL", category_tags: [], sku_tags: [], region: null, raw_value: 314.7, normalized_score: -0.09, confidence: 0.93, captured_at: new Date().toISOString(), payload: {} },
  ],
  pharma: [
    { id: "e1", tenant_id: null, industry: "pharma", source: "fred", kind: "economic_indicator", series_key: "CPIMEDSL", category_tags: [], sku_tags: [], region: null, raw_value: 621.3, normalized_score: 0.18, confidence: 0.91, captured_at: new Date().toISOString(), payload: {} },
    { id: "e2", tenant_id: null, industry: "pharma", source: "fred", kind: "economic_indicator", series_key: "UNRATE", category_tags: [], sku_tags: [], region: null, raw_value: 4.1, normalized_score: -0.06, confidence: 0.92, captured_at: new Date().toISOString(), payload: {} },
    { id: "e3", tenant_id: null, industry: "pharma", source: "fred", kind: "economic_indicator", series_key: "PCE", category_tags: [], sku_tags: [], region: null, raw_value: 19284.5, normalized_score: 0.07, confidence: 0.85, captured_at: new Date().toISOString(), payload: {} },
    { id: "e4", tenant_id: null, industry: "pharma", source: "fred", kind: "economic_indicator", series_key: "PPIACO", category_tags: [], sku_tags: [], region: null, raw_value: 132.4, normalized_score: 0.11, confidence: 0.88, captured_at: new Date().toISOString(), payload: {} },
  ],
};

const MOCK_SOCIAL: Record<IndustryCode, TrendSignal[]> = {
  agrocenter: [
    { id: "s1", tenant_id: null, industry: "agrocenter", source: "google_trends", kind: "search_interest", series_key: "google:seed planting season", category_tags: [], sku_tags: [], region: null, raw_value: 84, normalized_score: 0.28, confidence: 0.81, captured_at: new Date().toISOString(), payload: {} },
    { id: "s2", tenant_id: null, industry: "agrocenter", source: "google_trends", kind: "search_interest", series_key: "google:best fertilizer 2026", category_tags: [], sku_tags: [], region: null, raw_value: 71, normalized_score: 0.21, confidence: 0.77, captured_at: new Date().toISOString(), payload: {} },
    { id: "s3", tenant_id: null, industry: "agrocenter", source: "news_api", kind: "news_sentiment", series_key: "news:crop yield forecast", category_tags: [], sku_tags: [], region: null, raw_value: null, normalized_score: 0.15, confidence: 0.72, captured_at: new Date().toISOString(), payload: {} },
    { id: "s4", tenant_id: null, industry: "agrocenter", source: "synthetic", kind: "news_sentiment", series_key: "competitor:syngenta_price_cut", category_tags: [], sku_tags: [], region: null, raw_value: null, normalized_score: -0.14, confidence: 0.68, captured_at: new Date().toISOString(), payload: {} },
  ],
  electronics: [
    { id: "s1", tenant_id: null, industry: "electronics", source: "google_trends", kind: "search_interest", series_key: "google:best smartphone 2026", category_tags: [], sku_tags: [], region: null, raw_value: 91, normalized_score: 0.38, confidence: 0.87, captured_at: new Date().toISOString(), payload: {} },
    { id: "s2", tenant_id: null, industry: "electronics", source: "reddit", kind: "social_buzz", series_key: "reddit:r/gadgets", category_tags: [], sku_tags: [], region: null, raw_value: null, normalized_score: 0.21, confidence: 0.75, captured_at: new Date().toISOString(), payload: {} },
    { id: "s3", tenant_id: null, industry: "electronics", source: "google_trends", kind: "search_interest", series_key: "google:laptop deals", category_tags: [], sku_tags: [], region: null, raw_value: 76, normalized_score: 0.19, confidence: 0.81, captured_at: new Date().toISOString(), payload: {} },
    { id: "s4", tenant_id: null, industry: "electronics", source: "news_api", kind: "news_sentiment", series_key: "news:chip shortage 2026", category_tags: [], sku_tags: [], region: null, raw_value: null, normalized_score: -0.35, confidence: 0.88, captured_at: new Date().toISOString(), payload: {} },
    { id: "s5", tenant_id: null, industry: "electronics", source: "synthetic", kind: "social_buzz", series_key: "competitor:samsung_price_drop", category_tags: [], sku_tags: [], region: null, raw_value: null, normalized_score: -0.28, confidence: 0.79, captured_at: new Date().toISOString(), payload: {} },
  ],
  fashion: [
    { id: "s1", tenant_id: null, industry: "fashion", source: "twitter", kind: "social_buzz", series_key: "tiktok:ootd", category_tags: [], sku_tags: [], region: null, raw_value: null, normalized_score: 0.52, confidence: 0.89, captured_at: new Date().toISOString(), payload: {} },
    { id: "s2", tenant_id: null, industry: "fashion", source: "twitter", kind: "social_buzz", series_key: "pinterest:quiet_luxury_aesthetic", category_tags: [], sku_tags: [], region: null, raw_value: null, normalized_score: 0.47, confidence: 0.85, captured_at: new Date().toISOString(), payload: {} },
    { id: "s3", tenant_id: null, industry: "fashion", source: "twitter", kind: "social_buzz", series_key: "instagram:y2k_fashion", category_tags: [], sku_tags: [], region: null, raw_value: null, normalized_score: 0.38, confidence: 0.82, captured_at: new Date().toISOString(), payload: {} },
    { id: "s4", tenant_id: null, industry: "fashion", source: "reddit", kind: "social_buzz", series_key: "reddit:r/femalefashionadvice", category_tags: [], sku_tags: [], region: null, raw_value: null, normalized_score: 0.31, confidence: 0.77, captured_at: new Date().toISOString(), payload: {} },
    { id: "s5", tenant_id: null, industry: "fashion", source: "google_trends", kind: "search_interest", series_key: "google:summer fashion trends 2026", category_tags: [], sku_tags: [], region: null, raw_value: 88, normalized_score: 0.29, confidence: 0.83, captured_at: new Date().toISOString(), payload: {} },
    { id: "s6", tenant_id: null, industry: "fashion", source: "reddit", kind: "social_buzz", series_key: "reddit:r/streetwear", category_tags: [], sku_tags: [], region: null, raw_value: null, normalized_score: 0.24, confidence: 0.74, captured_at: new Date().toISOString(), payload: {} },
  ],
  pharma: [
    { id: "s1", tenant_id: null, industry: "pharma", source: "news_api", kind: "news_sentiment", series_key: "news:fda_approval_oncology", category_tags: [], sku_tags: [], region: null, raw_value: null, normalized_score: 0.41, confidence: 0.91, captured_at: new Date().toISOString(), payload: {} },
    { id: "s2", tenant_id: null, industry: "pharma", source: "google_trends", kind: "search_interest", series_key: "google:flu season forecast", category_tags: [], sku_tags: [], region: null, raw_value: 78, normalized_score: 0.34, confidence: 0.85, captured_at: new Date().toISOString(), payload: {} },
    { id: "s3", tenant_id: null, industry: "pharma", source: "google_trends", kind: "search_interest", series_key: "google:allergy medication shortage", category_tags: [], sku_tags: [], region: null, raw_value: 62, normalized_score: 0.29, confidence: 0.81, captured_at: new Date().toISOString(), payload: {} },
    { id: "s4", tenant_id: null, industry: "pharma", source: "news_api", kind: "news_sentiment", series_key: "news:generic_competition_metformin", category_tags: [], sku_tags: [], region: null, raw_value: null, normalized_score: -0.22, confidence: 0.78, captured_at: new Date().toISOString(), payload: {} },
    { id: "s5", tenant_id: null, industry: "pharma", source: "news_api", kind: "news_sentiment", series_key: "news:insurance_coverage_change", category_tags: [], sku_tags: [], region: null, raw_value: null, normalized_score: 0.11, confidence: 0.73, captured_at: new Date().toISOString(), payload: {} },
  ],
};

// ─────────────────────────────────────────────────────────────────────────────
// Helper utilities
// ─────────────────────────────────────────────────────────────────────────────
const SERIES_LABEL: Record<string, string> = {
  CPIAUCSL: "Consumer Price Index",
  CPIMEDSL: "Medical CPI",
  PPIACO: "Producer Price Index",
  UNRATE: "Unemployment Rate",
  UMCSENT: "Consumer Sentiment",
  PCE: "Personal Consumption",
  INDPRO: "Industrial Production",
};

const KIND_LABEL: Record<string, string> = {
  economic_indicator: "Economy",
  social_buzz: "Social Media",
  search_interest: "Search Trends",
  news_sentiment: "News & Media",
  commodity_price: "Commodity Prices",
  weather: "Weather",
  regulatory: "Regulatory",
};

function cleanLabel(key: string): string {
  const knownLabels: Record<string, string> = {
    "reddit:r/femalefashionadvice": "Women's Fashion",
    "reddit:r/malefashionadvice": "Men's Fashion",
    "reddit:r/streetwear": "Streetwear",
    "reddit:r/sneakers": "Sneakers",
    "reddit:r/gadgets": "Gadgets",
    "tiktok:ootd": "Outfit-of-the-Day (TikTok)",
    "pinterest:quiet_luxury_aesthetic": "Quiet Luxury Aesthetic",
    "pinterest:minimalist_wardrobe": "Minimalist Wardrobe",
    "instagram:y2k_fashion": "Y2K Fashion Revival",
    "weather:la_nina_cooling": "La Niña Cooling Front",
    "weather:rainfall_index_west": "Rainfall Index (West)",
    "commodity:urea_fertilizer": "Urea Fertilizer Price",
    "commodity:lithium_price": "Lithium Battery Cost",
    "competitor:syngenta_price_cut": "Competitor Price Cut",
    "competitor:samsung_price_drop": "Samsung Price Drop",
    "news:chip shortage 2026": "Chip Shortage Report",
    "news:fda_approval_oncology": "FDA Oncology Approval",
    "news:generic_competition_metformin": "Generic Metformin Competition",
    "news:insurance_coverage_change": "Insurance Coverage Change",
    "news:crop yield forecast": "Crop Yield Forecast",
  };
  const lk = key.toLowerCase();
  if (knownLabels[lk]) return knownLabels[lk];
  return key
    .replace(/^(google:|reddit:r\/|reddit:|fred:|news:|weather:|pinterest:|tiktok:|instagram:|competitor:[a-z]+:)/, "")
    .replace(/[_:-]/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

function sourceTag(key: string, source: string): string {
  const k = key.toLowerCase();
  if (k.startsWith("google:")) return "Google";
  if (k.startsWith("reddit:")) return "Reddit";
  if (k.startsWith("pinterest:")) return "Pinterest";
  if (k.startsWith("tiktok:")) return "TikTok";
  if (k.startsWith("instagram:")) return "Instagram";
  if (k.startsWith("weather:")) return "Weather";
  if (k.startsWith("competitor:")) return "Competitor";
  if (k.startsWith("commodity:")) return "Commodity";
  if (k.startsWith("news:")) return "News";
  if (source === "fred") return "FRED";
  if (source === "google_trends") return "Google";
  if (source === "news_api") return "News";
  return source.replace(/_/g, " ");
}

function dirOf(val: number) {
  return val > 0.05 ? "up" : val < -0.05 ? "down" : "flat";
}

function scoreToPercent(score: number) {
  // score is -1..+1, map to 0..100
  return Math.round(((score + 1) / 2) * 100);
}

function verdict(score: number) {
  if (score >= 0.25) return { text: "Demand is strongly heating up", sub: "Multiple signals confirm a significant demand surge", tone: "up" };
  if (score >= 0.08) return { text: "Demand is ticking upward", sub: "Positive momentum across most signal sources", tone: "up" };
  if (score >= -0.08) return { text: "Demand looks stable", sub: "Signals are mixed — no strong directional pull", tone: "flat" };
  if (score >= -0.25) return { text: "Demand is softening slightly", sub: "Watch for further cooling in the coming weeks", tone: "down" };
  return { text: "Demand is cooling down", sub: "Multiple signals point to a meaningful demand dip", tone: "down" };
}

function strengthLabel(val: number) {
  const abs = Math.abs(val);
  if (abs < 0.05) return "Neutral";
  if (val > 0) return abs >= 0.5 ? "Strong lift" : abs >= 0.2 ? "Lift" : "Slight lift";
  return abs >= 0.5 ? "Strong drag" : abs >= 0.2 ? "Drag" : "Slight drag";
}

// ─────────────────────────────────────────────────────────────────────────────
// Sub-components
// ─────────────────────────────────────────────────────────────────────────────

/** Big trend score gauge card */
function TrendScoreGauge({ score, loading, industry }: { score: TrendScore | undefined; loading: boolean; industry: IndustryCode }) {
  const cfg = INDUSTRY_CONFIG[industry];
  const data = score ?? MOCK_SCORES[industry];
  const pct = scoreToPercent(data.score);
  const v = verdict(data.score);
  const agreement = Math.round((1 - data.volatility) * 100);

  const STROKE = 10;
  const R = 54;
  const CIRC = 2 * Math.PI * R;
  const dash = (pct / 100) * CIRC;

  const dirColor =
    v.tone === "up" ? "#10b981" : v.tone === "down" ? "#ef4444" : "#94a3b8";
  const DirIcon = v.tone === "up" ? TrendingUp : v.tone === "down" ? TrendingDown : Minus;

  return (
    <div className="glass rounded-2xl p-6 shadow-lg shadow-slate-100/80 dark:shadow-none relative overflow-hidden">
      <div className={clsx("absolute top-0 left-0 right-0 h-1 bg-gradient-to-r", cfg.gradient)} />

      <div className="flex items-center gap-2 mb-5">
        <span className={cfg.accent}>{cfg.icon}</span>
        <h3 className="text-sm font-bold text-slate-900 dark:text-white tracking-tight">
          Overall Demand Trend
        </h3>
        {loading && (
          <span className="ml-auto text-[10px] text-amber-600 dark:text-amber-400 font-semibold animate-pulse">
            Syncing…
          </span>
        )}
      </div>

      {/* Gauge ring */}
      <div className="flex items-center gap-5">
        <div className="relative shrink-0" style={{ width: 128, height: 128 }}>
          <svg width={128} height={128} viewBox="0 0 128 128">
            {/* Track */}
            <circle cx={64} cy={64} r={R} fill="none" stroke="#e2e8f0" strokeWidth={STROKE} className="dark:stroke-slate-700" />
            {/* Fill */}
            <circle
              cx={64} cy={64} r={R}
              fill="none"
              stroke={dirColor}
              strokeWidth={STROKE}
              strokeLinecap="round"
              strokeDasharray={`${dash} ${CIRC}`}
              strokeDashoffset={CIRC * 0.25}
              style={{ transition: "stroke-dasharray 1s cubic-bezier(0.34,1.56,0.64,1)", filter: `drop-shadow(0 0 6px ${dirColor}40)` }}
            />
          </svg>
          {/* Center value */}
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <DirIcon size={16} style={{ color: dirColor }} />
            <span className="text-2xl font-black tabular-nums" style={{ color: dirColor }}>
              {data.score >= 0 ? "+" : ""}{Math.round(data.score * 100)}
            </span>
            <span className="text-[9px] text-slate-400 dark:text-slate-500 font-semibold uppercase tracking-wider">score</span>
          </div>
        </div>

        <div className="flex-1 min-w-0 space-y-3">
          <div>
            <p className="text-base font-bold text-slate-800 dark:text-slate-100 leading-snug">{v.text}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{v.sub}</p>
          </div>
          <div className="flex items-center gap-3 text-xs">
            <div className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              <span className="text-slate-500 dark:text-slate-400">
                <strong className="text-slate-700 dark:text-slate-200">{data.sample_count.toLocaleString()}</strong> signals
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-violet-400" />
              <span className="text-slate-500 dark:text-slate-400">{data.horizon_days}d horizon</span>
            </div>
          </div>
        </div>
      </div>

      {/* Agreement bar */}
      <div className="mt-5">
        <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-1.5">
          <span>Signal agreement</span>
          <span className={agreement >= 70 ? "text-emerald-600 dark:text-emerald-400" : agreement >= 50 ? "text-amber-600 dark:text-amber-400" : "text-rose-500 dark:text-rose-400"}>
            {agreement >= 70 ? "High" : agreement >= 50 ? "Moderate" : "Low"} ({agreement}%)
          </span>
        </div>
        <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-700/60 overflow-hidden">
          <div
            className="h-2 rounded-full bg-gradient-to-r from-rose-300 via-amber-300 to-emerald-400 transition-all duration-700"
            style={{ width: `${agreement}%` }}
          />
        </div>
        <p className="text-[10px] text-slate-400 dark:text-slate-500 mt-1">
          {agreement >= 70 ? "Sources are largely aligned — high confidence" : agreement >= 50 ? "Mixed signals — treat forecasts as directional" : "Sources conflict — treat as rough estimate"}
        </p>
      </div>
    </div>
  );
}

/** By-kind breakdown bars */
function SignalBreakdown({ score, industry }: { score: TrendScore | undefined; industry: IndustryCode }) {
  const data = score ?? MOCK_SCORES[industry];
  const entries = Object.entries(data.by_kind);

  return (
    <div className="glass rounded-2xl p-6 shadow-lg shadow-slate-100/80 dark:shadow-none">
      <div className="flex items-center gap-2 mb-5">
        <BarChart2 size={15} className="text-violet-500 dark:text-violet-400" />
        <h3 className="text-sm font-bold text-slate-900 dark:text-white tracking-tight">
          Signal Breakdown
        </h3>
        <span className="ml-auto text-[10px] text-slate-400 dark:text-slate-500 font-medium">
          by source type
        </span>
      </div>

      <div className="space-y-3">
        {entries.map(([kind, val]) => {
          const dir = dirOf(val);
          const DirIcon = dir === "up" ? TrendingUp : dir === "down" ? TrendingDown : Minus;
          const color = dir === "up" ? "#10b981" : dir === "down" ? "#ef4444" : "#94a3b8";
          const barPct = Math.min(100, Math.abs(val) * 100);

          return (
            <div key={kind}>
              <div className="flex items-center justify-between mb-1">
                <div className="flex items-center gap-2">
                  <DirIcon size={11} style={{ color }} />
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    {KIND_LABEL[kind] ?? kind}
                  </span>
                </div>
                <span className="text-[10px] font-bold" style={{ color }}>
                  {strengthLabel(val)}
                </span>
              </div>
              {/* Diverging bar centred at 50% */}
              <div className="relative h-1.5 rounded-full bg-slate-100 dark:bg-slate-700/60 overflow-hidden">
                <div className="absolute top-0 left-1/2 w-px h-full bg-slate-300 dark:bg-slate-600" />
                <div
                  className="absolute top-0 h-full rounded-full transition-all duration-700"
                  style={{
                    background: color,
                    width: `${barPct / 2}%`,
                    left: val >= 0 ? "50%" : `${50 - barPct / 2}%`,
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Top demand drivers */
function TopDrivers({ score, industry }: { score: TrendScore | undefined; industry: IndustryCode }) {
  const data = score ?? MOCK_SCORES[industry];
  const all = [...(data.drivers ?? []), ...(data.demand_factors ?? [])];
  const sorted = [...all].sort((a, b) => Math.abs(b.score) - Math.abs(a.score)).slice(0, 6);

  return (
    <div className="glass rounded-2xl p-6 shadow-lg shadow-slate-100/80 dark:shadow-none">
      <div className="flex items-center gap-2 mb-5">
        <Zap size={15} className="text-amber-500 dark:text-amber-400" />
        <h3 className="text-sm font-bold text-slate-900 dark:text-white tracking-tight">
          Top Demand Drivers
        </h3>
        <span className="ml-auto text-[10px] text-slate-400 dark:text-slate-500 font-medium">
          ranked by impact
        </span>
      </div>

      <div className="space-y-2">
        {sorted.map((d, i) => {
          const dir = dirOf(d.score);
          const DirIcon = dir === "up" ? TrendingUp : dir === "down" ? TrendingDown : Minus;
          const color = dir === "up" ? "#10b981" : dir === "down" ? "#ef4444" : "#94a3b8";
          const bgClass = dir === "up"
            ? "bg-emerald-50 dark:bg-emerald-900/20"
            : dir === "down"
            ? "bg-rose-50 dark:bg-rose-900/20"
            : "bg-slate-50 dark:bg-slate-800/40";
          const borderClass = dir === "up"
            ? "border-emerald-100 dark:border-emerald-800/40"
            : dir === "down"
            ? "border-rose-100 dark:border-rose-800/40"
            : "border-slate-100 dark:border-slate-700/40";
          const label = cleanLabel(d.series_key) || d.source.replace(/_/g, " ");
          const src = sourceTag(d.series_key, d.source);
          const pct = Math.round(Math.abs(d.score) * 100);

          return (
            <div
              key={i}
              className={clsx("flex items-center gap-3 p-2.5 rounded-xl border transition-all hover:shadow-sm", bgClass, borderClass)}
            >
              <div className="shrink-0 w-6 h-6 rounded-lg flex items-center justify-center" style={{ background: `${color}18` }}>
                <DirIcon size={12} style={{ color }} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 truncate">{label}</span>
                  <span className="shrink-0 text-[9px] font-bold uppercase tracking-wide text-slate-400 dark:text-slate-500 bg-slate-100 dark:bg-slate-700/60 px-1.5 py-0.5 rounded">
                    {src}
                  </span>
                </div>
                <div className="h-1 mt-1.5 rounded-full bg-slate-200 dark:bg-slate-700/60 overflow-hidden">
                  <div className="h-1 rounded-full transition-all duration-700" style={{ width: `${pct}%`, background: color }} />
                </div>
              </div>
              <span className="shrink-0 text-[10px] font-bold tabular-nums" style={{ color }}>
                {d.score >= 0 ? "+" : ""}{pct}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Economic indicators table */
function EconomicPanel({ signals, loading, industry }: { signals: TrendSignal[]; loading: boolean; industry: IndustryCode }) {
  const rows = signals.length > 0 ? signals : MOCK_ECONOMIC[industry];
  const deduped = new Map<string, TrendSignal>();
  rows.forEach((s) => {
    const ex = deduped.get(s.series_key);
    if (!ex || new Date(s.captured_at) > new Date(ex.captured_at)) deduped.set(s.series_key, s);
  });
  const sorted = Array.from(deduped.values()).sort((a, b) => Math.abs(b.normalized_score) - Math.abs(a.normalized_score));

  return (
    <div className="glass rounded-2xl p-6 shadow-lg shadow-slate-100/80 dark:shadow-none">
      <div className="flex items-center gap-2 mb-5">
        <Globe size={15} className="text-cyan-500 dark:text-cyan-400" />
        <h3 className="text-sm font-bold text-slate-900 dark:text-white tracking-tight">
          Economic Indicators
        </h3>
        <span className="ml-auto text-[10px] bg-cyan-50 dark:bg-cyan-900/30 text-cyan-600 dark:text-cyan-400 border border-cyan-200 dark:border-cyan-800/40 px-2 py-0.5 rounded-full font-semibold">
          FRED Data
        </span>
      </div>

      {loading && rows.length === 0 ? (
        <div className="space-y-2 animate-pulse">
          {[0, 1, 2, 3].map((i) => <div key={i} className="h-12 rounded-xl bg-slate-100 dark:bg-slate-800/40" />)}
        </div>
      ) : (
        <div className="space-y-2">
          {sorted.map((s) => {
            const score = Number(s.normalized_score);
            const dir = dirOf(score);
            const DirIcon = dir === "up" ? TrendingUp : dir === "down" ? TrendingDown : Minus;
            const color = dir === "up" ? "#10b981" : dir === "down" ? "#ef4444" : "#94a3b8";
            const bgClass = dir === "up" ? "bg-emerald-50 dark:bg-emerald-900/15" : dir === "down" ? "bg-rose-50 dark:bg-rose-900/15" : "bg-slate-50 dark:bg-slate-800/30";
            const borderClass = dir === "up" ? "border-emerald-100 dark:border-emerald-800/30" : dir === "down" ? "border-rose-100 dark:border-rose-800/30" : "border-slate-100 dark:border-slate-700/30";
            const conf = Math.round((s.confidence ?? 0.8) * 100);

            return (
              <div key={s.id} className={clsx("flex items-center gap-3 p-3 rounded-xl border", bgClass, borderClass)}>
                <div className="shrink-0 h-8 w-8 rounded-lg flex items-center justify-center" style={{ background: `${color}15` }}>
                  <DirIcon size={14} style={{ color }} />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 truncate">
                      {SERIES_LABEL[s.series_key] ?? s.series_key}
                    </span>
                    {s.raw_value !== null && (
                      <span className="text-[10px] tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                        {Number(s.raw_value).toLocaleString(undefined, { maximumFractionDigits: 2 })}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 mt-1">
                    <div className="flex-1 h-1 rounded-full bg-slate-200 dark:bg-slate-700/60 overflow-hidden">
                      <div className="h-1 rounded-full" style={{ width: `${conf}%`, background: color }} />
                    </div>
                    <span className="text-[9px] font-semibold text-slate-400 dark:text-slate-500 shrink-0">{conf}% conf.</span>
                    <span className="text-[10px] font-bold shrink-0" style={{ color }}>{strengthLabel(score)}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Social & search signals */
function SocialPanel({ signals, loading, industry }: { signals: TrendSignal[]; loading: boolean; industry: IndustryCode }) {
  const rows = signals.length > 0 ? signals : MOCK_SOCIAL[industry];
  const deduped = new Map<string, TrendSignal>();
  rows.forEach((s) => {
    const ex = deduped.get(s.series_key);
    if (!ex || new Date(s.captured_at) > new Date(ex.captured_at)) deduped.set(s.series_key, s);
  });
  const sorted = Array.from(deduped.values()).sort((a, b) => Number(b.normalized_score) - Number(a.normalized_score));

  const SOURCE_COLORS: Record<string, { bg: string; text: string; border: string }> = {
    Google: { bg: "bg-blue-50 dark:bg-blue-900/20", text: "text-blue-700 dark:text-blue-400", border: "border-blue-200 dark:border-blue-800/40" },
    Reddit: { bg: "bg-orange-50 dark:bg-orange-900/20", text: "text-orange-700 dark:text-orange-400", border: "border-orange-200 dark:border-orange-800/40" },
    TikTok: { bg: "bg-slate-900/5 dark:bg-slate-100/5", text: "text-slate-700 dark:text-slate-300", border: "border-slate-200 dark:border-slate-700/40" },
    Pinterest: { bg: "bg-red-50 dark:bg-red-900/20", text: "text-red-700 dark:text-red-400", border: "border-red-200 dark:border-red-800/40" },
    Instagram: { bg: "bg-purple-50 dark:bg-purple-900/20", text: "text-purple-700 dark:text-purple-400", border: "border-purple-200 dark:border-purple-800/40" },
    News: { bg: "bg-amber-50 dark:bg-amber-900/20", text: "text-amber-700 dark:text-amber-400", border: "border-amber-200 dark:border-amber-800/40" },
    Competitor: { bg: "bg-rose-50 dark:bg-rose-900/20", text: "text-rose-700 dark:text-rose-400", border: "border-rose-200 dark:border-rose-800/40" },
    Commodity: { bg: "bg-yellow-50 dark:bg-yellow-900/20", text: "text-yellow-700 dark:text-yellow-400", border: "border-yellow-200 dark:border-yellow-800/40" },
    Weather: { bg: "bg-sky-50 dark:bg-sky-900/20", text: "text-sky-700 dark:text-sky-400", border: "border-sky-200 dark:border-sky-800/40" },
  };

  return (
    <div className="glass rounded-2xl p-6 shadow-lg shadow-slate-100/80 dark:shadow-none">
      <div className="flex items-center gap-2 mb-5">
        <MessageSquare size={15} className="text-violet-500 dark:text-violet-400" />
        <h3 className="text-sm font-bold text-slate-900 dark:text-white tracking-tight">
          Social, Search & News
        </h3>
        <span className="ml-auto text-[10px] text-slate-400 dark:text-slate-500 font-medium">
          real-time signals
        </span>
      </div>

      {loading && rows.length === 0 ? (
        <div className="space-y-2 animate-pulse">
          {[0, 1, 2, 3].map((i) => <div key={i} className="h-12 rounded-xl bg-slate-100 dark:bg-slate-800/40" />)}
        </div>
      ) : (
        <div className="space-y-2">
          {sorted.map((s) => {
            const score = Number(s.normalized_score);
            const dir = dirOf(score);
            const DirIcon = dir === "up" ? TrendingUp : dir === "down" ? TrendingDown : Minus;
            const color = dir === "up" ? "#10b981" : dir === "down" ? "#ef4444" : "#94a3b8";
            const label = cleanLabel(s.series_key);
            const src = sourceTag(s.series_key, s.source);
            const srcStyle = SOURCE_COLORS[src] ?? { bg: "bg-slate-50 dark:bg-slate-800/30", text: "text-slate-600 dark:text-slate-400", border: "border-slate-200 dark:border-slate-700/30" };
            const pct = Math.round(Math.abs(score) * 100);
            const conf = Math.round((s.confidence ?? 0.75) * 100);

            return (
              <div key={s.id} className="flex items-center gap-3 p-3 rounded-xl border border-slate-100 dark:border-slate-700/40 hover:bg-slate-50/50 dark:hover:bg-slate-800/20 transition-colors">
                <div className="shrink-0 h-8 w-8 rounded-lg flex items-center justify-center" style={{ background: `${color}15` }}>
                  <DirIcon size={14} style={{ color }} />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 truncate">{label}</span>
                    <span className={clsx("shrink-0 text-[9px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded border", srcStyle.bg, srcStyle.text, srcStyle.border)}>
                      {src}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="flex-1 h-1 rounded-full bg-slate-200 dark:bg-slate-700/60 overflow-hidden">
                      <div className="h-1 rounded-full transition-all duration-700" style={{ width: `${conf}%`, background: color }} />
                    </div>
                    <span className="text-[9px] font-semibold text-slate-400 dark:text-slate-500 shrink-0">{conf}% conf.</span>
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <span className="text-[10px] font-bold block" style={{ color }}>
                    {score >= 0 ? "+" : ""}{pct}
                  </span>
                  <span className="text-[9px] text-slate-400 dark:text-slate-500">{strengthLabel(score)}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** "How this works" explainer — contextual to industry */
function HowItWorksCard({ industry }: { industry: IndustryCode }) {
  const STEPS: Record<IndustryCode, { color: string; title: string; desc: string }[]> = {
    agrocenter: [
      { color: "emerald", title: "Weather & Seasonal Overlay", desc: "La Niña / El Niño patterns, rainfall indices, and early-frost alerts are mapped to input categories to predict demand spikes weeks in advance." },
      { color: "teal", title: "Commodity Price Tracking", desc: "Live FRED commodity feeds (urea, potash, diesel) are normalised and weighted to adjust baseline demand quantiles up or down." },
      { color: "amber", title: "Planting-Cycle Integration", desc: "A proprietary planting-season calendar auto-widens the P10–P90 forecast band during peak uncertainty windows (pre-planting ± 2 weeks)." },
    ],
    electronics: [
      { color: "cyan", title: "Component Supply Sensing", desc: "Supplier lead-time feeds and commodity prices (lithium, TSMC wafer indices) are merged to detect supply-side constraints before they impact shelves." },
      { color: "blue", title: "Search & Launch Signals", desc: "Google Trends spikes for product categories are cross-referenced with known launch calendars to separate genuine demand from hype." },
      { color: "rose", title: "Competitor Price Response", desc: "Detected price changes from major competitors automatically widen uncertainty bands and flag potential market-share shifts." },
    ],
    fashion: [
      { color: "pink", title: "Social Trend Velocity", desc: "TikTok, Pinterest, and Instagram trend momentum scores are combined into a single velocity index that leads sell-through by 2–4 weeks." },
      { color: "fuchsia", title: "Runway & Press Signals", desc: "Fashion-week coverage sentiment and editorial mentions are processed via NLP to detect emerging styles before they hit mainstream search." },
      { color: "violet", title: "Sell-Through Seasonality", desc: "Category-level sell-through history is overlaid with trend scores to automatically calibrate the forecast band for seasonal volatility." },
    ],
    pharma: [
      { color: "teal", title: "Disease Prevalence Tracking", desc: "Flu-season forecasts, allergy indices, and CDC prevalence reports are integrated to shift demand projections for relevant drug categories." },
      { color: "cyan", title: "Regulatory Event Detection", desc: "FDA approval announcements and patent-cliff events are automatically flagged and mapped to affected SKUs for proactive stock adjustment." },
      { color: "emerald", title: "Generic Competition Signals", desc: "Generic entry detection (patent expirations + first-to-file ANDA filings) triggers automatic downside scenario modelling for branded SKUs." },
    ],
  };

  const steps = STEPS[industry];

  return (
    <Card
      title={
        <span className="flex items-center gap-2 text-slate-800 dark:text-slate-100">
          <Activity size={15} className="text-violet-500 dark:text-violet-400" />
          How Trend Signals Shape Your Forecasts
        </span>
      }
      description="These signals automatically adjust your baseline demand projections in real time."
    >
      <div className="space-y-4 mt-1">
        {steps.map(({ color, title, desc }, i) => (
          <div key={i} className="flex items-start gap-4 group">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center font-black text-sm shrink-0 transition-transform duration-200 group-hover:scale-110`}
              style={{
                background: `var(--tw-${color}-50, rgba(99,102,241,0.08))`,
                border: `1px solid var(--tw-${color}-200, rgba(99,102,241,0.2))`,
              }}
            >
              <span className={`text-${color}-600 dark:text-${color}-400 font-black`}>{i + 1}</span>
            </div>
            <div>
              <div className="text-sm font-bold text-slate-800 dark:text-slate-100">{title}</div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed mt-0.5">{desc}</p>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-4 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-700/40 flex items-start gap-2">
        <Info size={13} className="text-slate-400 dark:text-slate-500 shrink-0 mt-0.5" />
        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
          Signals run −100 to +100. Positive = demand lift, Negative = demand drag. High volatility = wider P10–P90 forecast band.
        </p>
      </div>
    </Card>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Main page
// ─────────────────────────────────────────────────────────────────────────────
export const TrendAnalysisPage = () => {
  const industry = useIndustryStore((s) => s.activeIndustry);
  const qc = useQueryClient();
  const cfg = INDUSTRY_CONFIG[industry];

  const score = useQuery({
    queryKey: ["trends", "score", industry],
    queryFn: () => trendsApi.score({ horizon_days: 90, lookback_hours: 168 }),
    refetchInterval: 60_000,
    retry: 1,
  });
  const economic = useQuery({
    queryKey: ["trends", "economic", industry],
    queryFn: () => trendsApi.economic(40),
    refetchInterval: 120_000,
    retry: 1,
  });
  const social = useQuery({
    queryKey: ["trends", "social", industry],
    queryFn: () => trendsApi.social(40),
    refetchInterval: 120_000,
    retry: 1,
  });

  const refresh = useMutation({
    mutationFn: () => trendsApi.refresh(),
    onSuccess: (data) => {
      const total = Object.values(data.counts ?? {}).reduce((a, b) => a + b, 0);
      toast.success(`Refreshed ${total} signals across all industries`);
      qc.invalidateQueries({ queryKey: ["trends"] });
    },
    onError: (e: { response?: { data?: { detail?: string } } }) => {
      toast.error(e?.response?.data?.detail ?? "Refresh failed");
    },
  });

  const isBackendDown = score.isError && economic.isError && social.isError;
  const isLoading = score.isPending || economic.isPending || social.isPending;
  const lastUpdated = score.dataUpdatedAt
    ? new Date(score.dataUpdatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : null;

  // Use real data if available, else rich mock
  const scoreData = score.data ?? MOCK_SCORES[industry];
  const economicData = (economic.data?.length ?? 0) > 0 ? economic.data! : MOCK_ECONOMIC[industry];
  const socialData = (social.data?.length ?? 0) > 0 ? social.data! : MOCK_SOCIAL[industry];

  return (
    <div className="space-y-6" data-industry={industry}>
      {/* ── Page header ── */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 animate-fade-in stagger-1">
        <div>
          {/* Industry label */}
          <div className={clsx("inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-widest border mb-3", cfg.accentLight, cfg.accent, cfg.accentBorder)}>
            {cfg.icon}
            {cfg.label}
          </div>
          <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Market Trends
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1.5 max-w-2xl leading-relaxed">
            {cfg.description}{" "}
            <span className="text-slate-400 dark:text-slate-500 font-medium">Auto-syncs every 15 minutes.</span>
          </p>
        </div>

        {/* Controls */}
        <div className="flex items-center gap-3 shrink-0">
          {/* Live status pill */}
          <div className={clsx(
            "flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-semibold",
            isBackendDown
              ? "bg-rose-50 border-rose-200 text-rose-600 dark:bg-rose-900/20 dark:border-rose-800/40 dark:text-rose-400"
              : isLoading
              ? "bg-amber-50 border-amber-200 text-amber-600 dark:bg-amber-900/20 dark:border-amber-800/40 dark:text-amber-400"
              : "bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-900/20 dark:border-emerald-800/40 dark:text-emerald-400"
          )}>
            <span className={clsx("h-1.5 w-1.5 rounded-full", isBackendDown ? "bg-rose-500" : isLoading ? "bg-amber-500 animate-pulse" : "bg-emerald-500 animate-pulse")} />
            {isBackendDown ? "Offline — using demo data" : isLoading ? "Syncing…" : `Live · ${lastUpdated ?? "—"}`}
          </div>

          <Button
            icon={<RefreshCw size={13} className={refresh.isPending ? "animate-spin" : ""} />}
            onClick={() => refresh.mutate()}
            loading={refresh.isPending}
            variant="secondary"
            size="sm"
            className="tactile-press border border-slate-200 dark:border-slate-700 shadow-sm rounded-xl px-4 py-2 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
          >
            Refresh
          </Button>
        </div>
      </div>

      {/* ── Row 1: Score gauge + Signal breakdown + Drivers ── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 animate-fade-in stagger-2">
        <TrendScoreGauge score={scoreData} loading={isLoading} industry={industry} />
        <SignalBreakdown score={scoreData} industry={industry} />
        <TopDrivers score={scoreData} industry={industry} />
      </div>

      {/* ── Row 2: Economic + Social panels ── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 animate-fade-in stagger-3">
        <EconomicPanel signals={economicData} loading={economic.isPending} industry={industry} />
        <SocialPanel signals={socialData} loading={social.isPending} industry={industry} />
      </div>

      {/* ── Row 3: How it works (industry-specific) ── */}
      <div className="animate-fade-in stagger-4">
        <HowItWorksCard industry={industry} />
      </div>
    </div>
  );
};
