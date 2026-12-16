import type { CSSProperties, ReactNode } from "react";
import { Theme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";
import "@astryxdesign/core/astryx.css";
import "@astryxdesign/theme-neutral/theme.css";
import { useTheme } from "@/stores/theme";

/**
 * Astryx tokens pointed at Sanket's own CSS variables, so Astryx components wear the ink-and-cream
 * theme and follow the app's light/dark switch (the variables flip with `.dark`, not Astryx's mode).
 */
const sanketAstryxTokens = {
  "--color-background-body": "var(--canvas)",
  "--color-background-card": "var(--surface)",
  "--color-background-surface": "var(--surface)",
  "--color-background-muted": "var(--surface-2)",
  "--color-background-popover": "var(--surface)",
  "--color-text-primary": "var(--text)",
  "--color-text-secondary": "var(--text-muted)",
  "--color-text-accent": "var(--accent)",
  "--color-text-success": "var(--success)",
  "--color-text-error": "var(--danger)",
  "--color-text-warning": "var(--warning)",
  "--color-accent": "var(--accent)",
  "--color-accent-muted": "var(--accent-soft)",
  "--color-on-accent": "var(--accent-fg)",
  "--color-icon-primary": "var(--text)",
  "--color-icon-secondary": "var(--text-muted)",
  "--color-icon-accent": "var(--accent)",
  "--color-icon-success": "var(--success)",
  "--color-icon-error": "var(--danger)",
  "--color-icon-warning": "var(--warning)",
  "--color-success": "var(--success)",
  "--color-error": "var(--danger)",
  "--color-warning": "var(--warning)",
  "--color-border": "var(--border)",
  "--color-border-emphasized": "var(--border-strong)",
  "--font-family-body": '"DM Sans", sans-serif',
  "--font-family-heading": '"DM Sans", sans-serif',
  "--font-family-code": '"DM Mono", monospace',
  "--radius-container": "var(--radius)",
  "--radius-element": "var(--radius-sm)",
} as CSSProperties;

/** Renders Astryx components in Sanket's theme. Use once around a page or console. */
export function SanketAstryx({ children, className }: { children: ReactNode; className?: string }) {
  const dark = useTheme((state) => state.dark);
  return (
    <Theme theme={neutralTheme} mode={dark ? "dark" : "light"}>
      <div style={sanketAstryxTokens} className={className ?? "min-w-0"}>{children}</div>
    </Theme>
  );
}
