# Buy plan clarity — evidence

Date: 2026-11-08 · Branch `design/premium-minimal-pass-2`
Spec: `docs/superpowers/specs/2026-11-08-buy-plan-clarity-design.md`
Plan: `docs/superpowers/plans/2026-11-08-buy-plan-clarity.md`

## What changed for the customer

| Screen | Before | After |
|---|---|---|
| Buying sheet | Three grey formula lines, then a 42-article table | A plan panel: **8,837 units to make** across 84 colours in 42 articles, a demand bar (stock 14,639 · on order 683 · to make 8,837 = demand 24,159), 25 sold-out sizes, 2 low, and the cost, or what is missing for it |
| Buying sheet | Sold-out sizes scattered as small red numbers | A "Buy first" list: six most-sold sold-out sizes, each opening its article in the table, plus "Show all 25" |
| Buying sheet | Article headers held only code and name | "Make 672 units · 1 sold out" on each article |
| Dashboard | "No open order decision currently requires approval" while the sheet asked for thousands of units | A "Buy plan · next 45 days" line in the planning card with the same numbers, and a subtitle that says the plan is ready |

## Live check (sample-ethnicwear, stack on :5180 / :8020 / :8002)

- `GET /buying-sheet?horizon=45` `summary.units_to_make` = 8,837 = the sum of every Net cell in Winning and Moderate (8,837) = the sum of the style totals (8,837).
- Demand bar: 14,639 + 683 + 8,837 = 24,159 = `summary.demand`, exactly.
- `cost_reason` = `missing_cost`, with 330 sizes lacking a unit cost. This workspace has no unit costs, so the panel says "Add unit costs to see the cost" and shows no number.
- Clicking "Show Ruhani Muslin Thread Embroidery Kurti, Black, M in the table" selected Winning, set the search to `SKU-1042`, and left exactly that article in the table.
- "Show the 25 sold-out sizes" cleared the search, turned on "Broken sizes only" and kept Winning: 18 articles shown, 22 red cells. The other 3 sold-out sizes are on Moderate.
- Layout: no horizontal page overflow at 375, 768 and 1440 px. Checked in light at 375 and 1440 px, and in dark at 768 px.
- The dashboard brief read "8,837 units to make across 42 articles · 25 sizes sold out and still selling".

Screenshots from the Browser pane were taken during the session. None are stored here, because the pane intermittently rendered tiled frames while hidden. Layout facts were also confirmed through DOM measurements.

## Code review (superpowers:requesting-code-review)

An independent reviewer found no critical issues and passed it "with fixes". Fixed, each with a test:

- **All sizes unknown.** The panel said "Nothing to buy" and "None" when no size could be worked out. The server now returns `cost: null` with `cost_reason: "unknown_units"`, and all three facts say "Not known".
- **Horizon switch.** While a new horizon loaded, the panel put the new horizon's label on the old numbers. The text now uses the sheet's own horizon, and the panel is dimmed and `aria-busy` while it loads.
- **Dashboard and unknown sizes.** The dashboard claimed stock covered sizes it could not work out. It now says "Nothing to make for the sizes worked out" and how many sizes are unknown.
- **Unknown sizes reported twice.** The page now says it once, in the panel, and adds that those sizes are not in the export.
- **Filter button labels.** The labels overpromised what the filter does. Both now read "Show broken sizes in the table", after the client's own filter.
- **Buy first matching.** Buy first used a substring search. It now selects one article by product id, shows a "Showing X only · Show all articles" status, and moves focus to the table.
- **Dashboard subtitle.** The subtitle still asked for data when the plan was ready with nothing to make.
- **Shared horizon constant.** The 45-day horizon is now one constant shared by the page and the dashboard.
- **Cost conversion note.** A converted cost now shows the app's conversion note.
- **Backend tests.** Added the demand identity with surplus, the equal-cost merged cell, and a sold-out size with unknown Net.

**Not changed:** the reviewer's item 12 (an old payload without `unknown_metrics`). The server always sends it, and the table's existing Total cell uses the same check.

Re-checked live after the fixes:

- **Opening one article.** Opening Kavya from Buy first showed only that article, with the status line, and moved focus to the table. "Show all articles" brought back all 30.
- **Switching horizon.** Choosing 30 days kept "45 days" and `aria-busy=true` while loading, then showed 3,398 units to make against 16,160 units of demand over 30 days.

## Automated checks

See the final report in the session for exact counts. Suites: backend `tests/test_buying_sheet*.py`; frontend Vitest full run; `npm run typecheck`; `npm run lint` (0 errors; the 5 warnings are in files this change did not touch).

## Not done or not verified

- Decisions (`purchase_order`, reorder policy) and the Buying sheet (horizon Net to Produce) still give two different "what to buy" answers. On 8 Nov the dashboard showed 19 orders / 1,348 units from Decisions beside 8,837 units from the sheet. Reconciling them is a product decision (spec §8).
- The cost figure was not seen on screen. `sample-ethnicwear` has no unit costs, and there was no sign-in for `swecha-demo`. Instead, `load_sheet` was run read-only inside swecha-demo's own RLS tenant session. It returned state `ready`, `units_to_make` 593, `cost` 261,535.0 INR, `cost_reason` none, and 6,966 + 555 + 593 = 8,114 = demand.
- Cost is not yet in the procurement export or the daily email.
