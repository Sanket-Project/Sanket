# Chart readability redesign

**Status:** approved direction (Approach A), 1 November 2026.
**Scope:** frontend only. No API, schema or dependency changes.

## Problem

Customers can choose a chart type, but what they see is hard to understand:

- **Sales over time** is one line with no reference point. Nothing says whether a
  value is good or bad, and exact values need a hover or the history table.
- **Forecast demand** keeps the P10–P90 shading behind Bar and Area views, where
  it reads as decoration. Its explanation is small print or hidden.
- **Sales by branch/location** adds Pie and Donut above the same ranked list, so
  every number appears twice.

AGENTS.md §6 requires data to lead with meaning, show units and dates, and keep
detail available without clutter.

## Shared pattern

Every chart, in every chart type, reads in the same order:

1. **Headline:** one plain sentence saying what happened.
2. **Key numbers:** two to four figures in a row, each with a unit or date.
3. **Plot:** important values are written on the chart itself.
4. **Tooltip:** date or name and value, plus a comparison where the chart has one.
5. **Exact values:** the existing tables and lists stay available.

When a figure cannot be calculated honestly it is left out, never estimated.

## Shared units

- `components/charts/chartInsights.ts` (new): pure, tested calculations.
  - `seriesStats(points)` returns total, average, highest, lowest and latest.
    Nulls are excluded. Zeros are included. The highest and lowest are returned
    only with at least three values and when they differ. A tie goes to the most
    recent point.
  - `percentFromAverage(value, average)` returns null when the average is zero.
- `components/charts/kit/ChartStats.tsx` (new): the key-numbers row. It wraps at
  phone width. Exported from `kit/index.ts`.
- `ChartTooltip` keeps its current API. The comparison uses a series of kind
  `other` with its own `format`.

## Sales over time (`pages/SalesAnalytics.tsx`)

- **Headline:** the existing `trend` sentence. When there is no comparison, it
  falls back to the period total.
- **Key numbers:** Total, Average per period, Best period, Latest completed
  period, plus the existing "Current · incomplete" figure when a period is still
  open. Total is the same figure as the KPI card above, so the two always match,
  and it includes the current period. Average, Best and Latest use completed
  periods only.
- **Plot:** a dashed reference line labelled with the average, plus labelled
  highest and lowest points.
- **Bar view:** values are shown on the bars when there are 12 bars or fewer.
- **Current period:** it is drawn from a separate `partial` key as a faded,
  unconnected point (a faded bar in Bar view), labelled "so far". It is excluded
  from the average, highest, lowest and trend. The note below the chart changes
  to match.
- **Tooltip:** adds "x% above/below average".
- **Mixed currencies:** the existing fallback to items sold still applies.
- The expanded modal uses the same headline, numbers and plot.

## Forecast demand (`components/charts/ForecastChart.tsx`)

- **Headline:** "In the week of 26 Oct, we expect about X units", adding how that
  compares with the average of the last four recorded weeks before the forecast starts. It names the
  first forecast week's date, not "next week", because a stale forecast's first
  week may not be next week.
- **Key numbers:** Recent weekly average (last four weeks with records, left out
  when there is no history), Expected that week, Expected total across the
  forecast, Likely range for that week.
- **Range honesty:** the range tile shows the first week's P10–P90 only. Bounds
  are never summed across weeks, and the wording stays "model estimate", not a
  guarantee, as DESIGN.md's chart contract requires.
- **Plot:** the existing divider, plus "Past" and "Estimate" labels on each side.
  With no history, there is no divider or labels.
- **Line and Area views:** keep the shaded band.
- **Bar view:** remove the band. Forecast bars get thin P10–P90 range lines.
- **Range explanation:** one plain sentence sits directly under the plot, and
  the fuller `rangeDescription` stays in its disclosure.
- **`compact`:** drops the key numbers and keeps everything else, including the
  headline, legend and range explanation. The Dashboard snapshot uses it because
  its own card already headlines expected demand.
- `chartSummary` stays as the detailed caption.

## Sales by branch/location (`components/charts/BranchSales.tsx`)

- **Headline:** the existing `takeaway`.
- **Key numbers:** Top branch or location with its share as a note, Total, Number
  of branches or locations. The share note is left out when `canShare` is false.
  Total uses the measure on screen, which is items when currencies are mixed.
- **Bar view:** the existing ranked list, with value and share on each row.
- **Pie and Donut views:** the chart and one legend replace the ranked list, so
  each number appears once. The legend shows name, value and share.
- **Donut:** the centre shows the total and what it measures.
- **"Other" group:** with more than six rows, smaller rows stay grouped as
  "Other" and the legend can expand to list them.
- **Compact variant:** "View all" stays. Key numbers are kept.
- Negative values still restrict the view to Bar. The "no name" exclusion note
  still shows.

## Unchanged

Null buckets stay gaps. Observed zeros stay zeros. Stored chart-type preferences,
`useChartType`, `ChartTypeSelect` and all exact-value tables are unchanged.
`ChartFrame` keeps its fixed-height plot, so loading states do not shift layout.

## Testing

- Unit tests for `chartInsights`: nulls, zeros, ties, too few points, zero average.
- Component tests for each chart: headline, key numbers, omitted figures, the
  current-period exclusion, Bar-view range lines, the single legend in Pie and
  Donut, and the expandable "Other" group.
- Existing tests that assert replaced copy or the old layout are updated
  deliberately, not deleted.
- Before completion: `npm run typecheck`, `npm run lint` and `npm test` in
  `frontend/`, then a check in the running app of all views in light and dark
  themes and at phone width.

## Out of scope

A per-period previous-period overlay (Approach B). It needs an API change and
can be added later on top of this work.
