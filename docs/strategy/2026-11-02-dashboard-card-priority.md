# Dashboard card priority

Status: approved and implemented on 2 November 2026. Verification results are
recorded in `docs/audit/2026-11-02-dashboard-priority.md`.

## User-directed revision

Implemented and verified; see `docs/audit/2026-11-02-dashboard-forecast-first.md`.

The user subsequently requested removal of Sales (before returns) and Items
sold, with Forecast snapshot and Best selling products on top, followed by
Fashion planning. This direct instruction authorizes the revised arrangement.

Revised layout: forecast and best sellers share the top row on wide screens
and stack in that order on mobile. Fashion planning follows, alongside the
inventory snapshot. Keep stockout risk and orders due within the planning
card. Remove the dashboard date selector and daily sales request, since they
no longer control any dashboard content. Best sellers retain their own period;
forecast history stays weekly.

Revision tasks (2–5 minutes each, excluding full-check runtime):

1. Update dashboard and responsive tests to demand the new order, removal of
   sales cards, and removal of the unused daily query. Verify RED.
2. Move the existing sections, retain the planning metrics and actions, and
   remove unused sales-only state and imports. Verify focused tests GREEN.
3. Update the documented composition, inspect desktop/mobile screenshots,
   run the required checks, and review the scoped diff.

## Purpose

Help a planner answer three questions quickly: how is the business doing,
what needs attention, and what demand should we prepare for?

## Proposed arrangement

1. A four-card overview: sales before returns, items sold, stockout risk,
   and orders due. Replace the sales-record count with orders due because
   the next purchasing action is more useful in the planning overview.
   Sales and items retain the selected date range; risk and orders retain
   explicit labels identifying them as current open decisions.
2. An action row: the stock recommendation in the wide column and the
   inventory snapshot in the narrow column. Put this before the forecast
   so urgent stock needs appear earlier. On mobile, show the recommendation
   before the inventory snapshot.
3. A full-width forecast snapshot with expected demand, recorded sales,
   dates, units, saved-run status, and the existing forecast detail link.
4. Best-selling products last, with their own period and sales-analytics link.

Remove the busiest-day chart, standalone data-readiness card, and embedded
AI assistant card from this screen. Keep their underlying components intact.
The sales-record count remains available through sales analytics.

Keep data-quality warnings, low-confidence SKU links, and assumed-lead-time
warnings together in a compact status area near the action row. Preserve
the distinction between data readiness and measured forecast accuracy.
Move the existing revenue-at-risk estimate into the action area, with its
estimate label and missing-price explanation. Remove the summary strip
under the forecast once its information has moved to these locations.

Preserve loading, unavailable, and empty states, existing recommendation
acceptance and refresh behavior, semantic colors, and responsive layout.
Do not introduce new metrics, API contracts, dependencies, or fallback data.

## Trade-offs

This layout prioritizes purchasing and stock decisions over sales-pattern
exploration. A sales-first alternative would keep the forecast and weekday
chart above inventory, but would leave urgent stock work further down.
A smaller change could reorder all existing cards, but would retain the
clutter the user asked to remove. The proposed arrangement addresses both
priority and unnecessary cards.

## Implementation plan after approval

1. Add dashboard tests for the retained metrics, reading order, removed
   cards, and preserved error/warning behavior. Run the focused Vitest
   tests and confirm they fail for the intended changes. (2–5 minutes.)
2. Update the dashboard metric composition and move existing sections
   into the approved order. Remove unused dashboard imports. Run the
   focused tests to green. (2–5 minutes.)
3. Update affected layout assertions and frontend/DESIGN.md to describe
   the final arrangement. Verify the isolated design-review fixture at
   desktop and mobile widths, including empty and unavailable states.
   (2–5 minutes.)
4. Run frontend typecheck, lint, and tests, plus backend pytest as required
   by AGENTS.md. Review the final task diff and report actual results;
   distinguish unrelated pre-existing failures. Checks may take longer
   than the task estimate. (2–5 minutes of review, plus check runtime.)

## Discovery notes

The working tree already contains many changes, including dashboard code,
tests, and DESIGN.md. Preserve those edits and apply only scoped changes.
The running application requires sign-in in the in-app Browser. Visual
inspection used the existing isolated dashboard fixture at
`/e2e/review.html?screen=Dashboard&fixture=planning`, visibly marked as
synthetic design-review data. No production data was changed.
