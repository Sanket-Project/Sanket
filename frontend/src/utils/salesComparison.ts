/** Fractional change against an earlier value; null when there is no positive baseline to compare with. */
export function percentChange(current: number | null, previous: number | null): number | null {
  if (current == null || previous == null || previous <= 0) return null;
  return (current - previous) / previous;
}

interface SparkBox { width: number; height: number; pad: number }

const n = (value: number) => String(+value.toFixed(2));

/**
 * SVG path data for a card sparkline, or null when fewer than two points were recorded.
 *
 * Leading nulls are dropped (before the first sale there is nothing to draw), and a null
 * inside the series breaks the line rather than being joined across or drawn as zero.
 */
export function sparklinePaths(values: (number | null)[], { width, height, pad }: SparkBox): { line: string; area: string } | null {
  const first = values.findIndex(value => value != null);
  const recorded = first < 0 ? [] : values.slice(first);
  if (recorded.length < 2) return null;
  const present = recorded.filter((value): value is number => value != null);
  const low = Math.min(...present);
  const span = Math.max(...present) - low;
  const x = (index: number) => index / (recorded.length - 1) * width;
  const y = (value: number) => span === 0 ? height / 2 : pad + (1 - (value - low) / span) * (height - 2 * pad);

  const runs: { x: number; y: number }[][] = [];
  recorded.forEach((value, index) => {
    if (value == null) { runs.push([]); return; }
    if (!runs.length) runs.push([]);
    runs[runs.length - 1].push({ x: x(index), y: y(value) });
  });
  const drawn = runs.filter(run => run.length > 0);
  const trace = (run: { x: number; y: number }[]) => run.map((p, i) => `${i ? "L" : "M"}${n(p.x)},${n(p.y)}`).join(" ");
  return {
    line: drawn.map(trace).join(" "),
    area: drawn.filter(run => run.length > 1)
      .map(run => `${trace(run)} L${n(run[run.length - 1].x)},${height} L${n(run[0].x)},${height} Z`).join(" "),
  };
}
