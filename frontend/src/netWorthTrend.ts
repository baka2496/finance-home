// Helpers that turn the raw valuation snapshots into something a person can read:
// a chosen time window, the change over it, the high / low, and axes on real dates.

export type TrendPoint = { date: string; assets: number; liabilities: number; net_worth: number };
export type TimedPoint = TrendPoint & { ts: number };

export const TREND_RANGES = [
  { key: "7", label: "7 天", days: 7 },
  { key: "30", label: "30 天", days: 30 },
  { key: "90", label: "90 天", days: 90 },
  { key: "all", label: "全部", days: null },
] as const;
export type TrendRangeKey = (typeof TREND_RANGES)[number]["key"];

const DAY = 86_400_000;

/** "2026-11-03" → UTC midnight, so spacing on the axis matches the real calendar gap. */
export const dateTs = (value: string) => Date.parse(`${value.slice(0, 10)}T00:00:00Z`);

export function withTime(points: TrendPoint[]): TimedPoint[] {
  return points
    .map((point) => ({ ...point, ts: dateTs(point.date) }))
    .filter((point) => Number.isFinite(point.ts))
    .sort((a, b) => a.ts - b.ts);
}

/** Keep the points inside the window ending at the newest snapshot. */
export function pickRange(points: TimedPoint[], range: TrendRangeKey): TimedPoint[] {
  const days = TREND_RANGES.find((item) => item.key === range)?.days ?? null;
  if (!points.length || days === null) return points;
  const start = points[points.length - 1].ts - days * DAY;
  return points.filter((point) => point.ts >= start);
}

export type TrendSummary = {
  first: TimedPoint;
  last: TimedPoint;
  change: number;
  high: TimedPoint;
  low: TimedPoint;
  spanDays: number;
};

export function summarize(points: TimedPoint[]): TrendSummary | null {
  if (points.length < 2) return null;
  const first = points[0];
  const last = points[points.length - 1];
  let high = first;
  let low = first;
  for (const point of points) {
    if (point.net_worth > high.net_worth) high = point;
    if (point.net_worth < low.net_worth) low = point;
  }
  return { first, last, change: last.net_worth - first.net_worth, high, low, spanDays: Math.round((last.ts - first.ts) / DAY) };
}

export type DailyChange = { ts: number; date: string; change: number };

/**
 * Change from the previous snapshot, one bar per snapshot after the first. This is the
 * movement of net worth, so deposits and spending count too — it is not investment profit.
 */
export function dailyChanges(points: TimedPoint[]): DailyChange[] {
  return points.slice(1).map((point, index) => ({
    ts: point.ts,
    date: point.date,
    change: Math.round((point.net_worth - points[index].net_worth) * 100) / 100,
  }));
}

/**
 * Y range with breathing room. Without padding, a 5% dip fills the whole card and looks
 * like a crash; the padding keeps small moves looking small while the labels give scale.
 */
export function valueDomain(values: number[]): [number, number] {
  if (!values.length) return [0, 1];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min;
  const pad = Math.max(span * 0.25, Math.abs(max) * 0.05, 1000);
  const lower = min >= 0 ? Math.max(0, min - pad) : min - pad;
  return [Math.floor(lower / 1000) * 1000, Math.ceil((max + pad) / 1000) * 1000];
}

/** Up to `count` evenly spaced date ticks that always include the first and last day. */
export function dateTicks(points: { ts: number }[], count = 4): number[] {
  if (!points.length) return [];
  const first = points[0].ts;
  const last = points[points.length - 1].ts;
  if (first === last) return [first];
  const steps = Math.max(1, count - 1);
  const ticks = Array.from({ length: steps + 1 }, (_, index) => Math.round((first + ((last - first) * index) / steps) / DAY) * DAY);
  return [...new Set(ticks)];
}

export const shortDate = (ts: number) => {
  const d = new Date(ts);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
};

export const longDate = (ts: number) => {
  const d = new Date(ts);
  return `${d.getUTCFullYear()}/${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
};

/** 102,370 → "10.2萬"; 8,500 → "8.5k" — short labels for chart axes. */
export function compactAmount(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  const trim = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, ""));
  if (abs >= 100_000_000) return `${sign}${trim(Math.round(abs / 10_000_000) / 10)}億`;
  if (abs >= 10_000) return `${sign}${trim(Math.round(abs / 1_000) / 10)}萬`;
  if (abs >= 1_000) return `${sign}${trim(Math.round(abs / 100) / 10)}k`;
  return `${sign}${Math.round(abs)}`;
}
