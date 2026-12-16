import type { IndustryCode } from "@/types/api";

/* ════════════════════════════════════════════════════════════════════════════
   Single source of truth for industry accents.
   These semantic aliases follow the global theme in
   styles/index.css; industry identity never overrides the interaction palette.
   ════════════════════════════════════════════════════════════════════════════ */

export interface IndustryTheme {
  /** Solid accent (light mode) */
  accent: string;
  /** Darker accent for hovers / strong text */
  accentStrong: string;
  /** Linear gradient used for hero icon tiles, logos, etc. */
  gradient: string;
  /** Human-readable workspace name */
  display: string;
}

export const INDUSTRY_THEME: Record<IndustryCode, IndustryTheme> = {
  fashion: {
    accent: "var(--accent)",
    accentStrong: "var(--accent-strong)",
    gradient: "var(--accent)",
    display: "Apparel & Fashion",
  },
  electronics: {
    accent: "var(--accent)",
    accentStrong: "var(--accent-strong)",
    gradient: "var(--accent)",
    display: "Consumer Electronics",
  },
  pharma: {
    accent: "var(--accent)",
    accentStrong: "var(--accent-strong)",
    gradient: "var(--accent)",
    display: "Pharmaceuticals",
  },
  agrocenter: {
    accent: "var(--accent)",
    accentStrong: "var(--accent-strong)",
    gradient: "var(--accent)",
    display: "Agricultural Inputs",
  },
  hardware: {
    accent: "var(--accent)",
    accentStrong: "var(--accent-strong)",
    gradient: "var(--accent)",
    display: "Hardware & Industrial Supply",
  },
};

export const industryTheme = (code: IndustryCode): IndustryTheme =>
  INDUSTRY_THEME[code] ?? INDUSTRY_THEME.fashion;

export const industryDisplay: Record<IndustryCode, string> = Object.fromEntries(
  (Object.keys(INDUSTRY_THEME) as IndustryCode[]).map((k) => [k, INDUSTRY_THEME[k].display]),
) as Record<IndustryCode, string>;
