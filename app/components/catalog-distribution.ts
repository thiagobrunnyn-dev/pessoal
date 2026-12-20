/** Count each visible row once, including the remainder when a chart has more than six groups. */
export function catalogDistribution<T>(
  rows: readonly T[], group: (row: T) => string, remainder: string,
  describe: (key: string) => {label: string; active?: boolean; onClick?: () => void} = label => ({label}),
  series?: (matches:(row:T)=>boolean)=>number[],
) {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const key = group(row);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const ordered = Array.from(counts).sort(([a,x], [b,y]) => y - x || a.localeCompare(b, 'pt-BR'));
  const visible = ordered.length > 6 ? ordered.slice(0, 5) : ordered;
  const parts = visible.map(([key, value]) => ({...describe(key), value, series:series?.(row=>group(row)===key)}));
  if (visible.length < ordered.length) {
    const extra = new Set(ordered.slice(visible.length).map(([key])=>key));
    parts.push({
      label: remainder,
      value: ordered.slice(visible.length).reduce((total, [, n]) => total + n, 0),
      series: series?.(row=>extra.has(group(row))),
    });
  }
  return parts;
}
