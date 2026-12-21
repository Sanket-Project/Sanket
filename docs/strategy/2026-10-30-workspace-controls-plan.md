# Workspace controls and chart preferences

Approved direction: move workspace identity into the header; put notifications and appearance in the profile; align dropdowns; use readable sans headings inside the workspace; offer meaningful chart choices with saved preferences.

Execute sequentially with RED → GREEN → review. Existing uncommitted work is the baseline; preserve it.

1. Header and profile (2–5 minutes per small step): add interaction tests for workspace placement, profile-only controls, notification navigation, Escape and theme persistence; observe failures; relocate controls and preserve real alert queries. Verify focused layout tests.
2. Dropdown and typography (2–5 minutes per small step): add browser alignment checks and update the approved typography contract; observe failures; remove duplicate arrows and standardize vertical alignment; apply DM Sans, normal letter spacing and readable leading to workspace headings. Preserve landing display typography. Verify typography tests and dropdown browser checks in both themes.
3. Saved chart choice (2–5 minutes per small step): test valid/invalid saved preferences and storage failures; implement a shared chart control and preference hook without dependencies. Verify hook/control tests.
4. Trend charts (2–5 minutes per chart): test switching and remount persistence; add line/area/bar rendering to sales and shared forecasts, preserving data gaps, units, intervals and expanded views. Verify existing and new chart/page tests.
5. Category charts (2–5 minutes per small step): test category choice and rejection of negative/empty shares; add bar/pie/donut to identified branch/location comparisons with exact labels and a full-category denominator. Verify branch comparison tests.
6. Review and verification: run frontend typecheck, lint, full Vitest suite and backend pytest; visually inspect desktop/mobile in both themes, dropdown alignment and chart switching. Review the scoped diff and report actual results and any pre-existing failures.
