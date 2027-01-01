import { useMemo, useState } from "react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useChartTheme } from "./chartTheme";
import { Swap } from "./motion";
import {
  TREND_RANGES,
  compactAmount,
  dateTicks,
  longDate,
  pickRange,
  shortDate,
  summarize,
  valueDomain,
  withTime,
  type TimedPoint,
  type TrendPoint,
  type TrendRangeKey,
} from "./netWorthTrend";
import { money } from "./ui";

type TooltipProps = { active?: boolean; payload?: { payload: TimedPoint }[] };

function TrendTooltip({ active, payload }: TooltipProps) {
  const point = active && payload?.[0]?.payload;
  if (!point) return null;
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs shadow-md">
      <p className="text-slate-500">{longDate(point.ts)}</p>
      <p className="font-semibold tabular-nums text-ink">{money(point.net_worth)}</p>
    </div>
  );
}

/** Simple line chart like an exchange's asset page: range tabs, one line, hover for the day's value. */
export default function NetWorthTrendChart({ trend }: { trend: TrendPoint[] }) {
  const theme = useChartTheme();
  const all = useMemo(() => withTime(trend), [trend]);
  const [range, setRange] = useState<TrendRangeKey>("30");
  const points = useMemo(() => pickRange(all, range), [all, range]);
  const summary = summarize(points);

  if (all.length < 2) {
    return <p className="sr-only">累積兩天以上的餘額紀錄後，這裡會出現淨資產走勢</p>;
  }

  const days = TREND_RANGES.find((item) => item.key === range)?.days ?? 0;
  // With less history than the range (e.g. 365 天 but records start 4 months ago), say how long it really covers.
  const label = summary && summary.first.ts === all[0].ts && summary.spanDays < days ? `${summary.spanDays} 天` : `${days} 天`;
  const change = summary?.change ?? 0;
  const tone = change > 0 ? "text-emerald-700" : change < 0 ? "text-red-700" : "text-slate-500";

  return (
    <div className="mt-4" data-trend>
      <div className="flex items-center justify-between gap-2" data-trend-head>
        <p className={`text-xs font-medium tabular-nums ${tone}`}>
          {summary ? `近 ${label} ${change === 0 ? "持平" : `${change > 0 ? "+" : "−"}${money(Math.abs(change))}`}` : `近 ${label} 只有一筆紀錄`}
        </p>
        <div className="flex gap-3 text-xs" role="group" aria-label="走勢區間">
          {TREND_RANGES.map((item) => (
            <button
              key={item.key}
              type="button"
              aria-pressed={range === item.key}
              onClick={() => setRange(item.key)}
              className={range === item.key ? "font-semibold text-ink" : "text-slate-400 hover:text-ink"}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {summary && (
        <Swap id={range} className="-ml-1 mt-2 h-40" role="img" aria-label={`淨資產走勢，近 ${label}從 ${money(summary.first.net_worth)} 到 ${money(summary.last.net_worth)}`}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={points} margin={{ top: 16, right: 4, bottom: 0, left: 16 }} accessibilityLayer={false}>
              <defs>
                <linearGradient id="heroTrendFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={theme.hero.line} stopOpacity={theme.hero.fill} />
                  <stop offset="100%" stopColor={theme.hero.line} stopOpacity={0} />
                </linearGradient>
              </defs>
              <XAxis
                dataKey="ts"
                type="number"
                scale="time"
                domain={["dataMin", "dataMax"]}
                ticks={dateTicks(points, 3)}
                interval={0}
                tickFormatter={shortDate}
                tickLine={false}
                axisLine={false}
                tick={{ fontSize: 11 }}
              />
              <YAxis orientation="right" domain={valueDomain(points.map((point) => point.net_worth))} tickCount={3} tickFormatter={compactAmount} tickLine={false} axisLine={false} width={46} tick={{ fontSize: 11, dy: -7 }} />
              <Tooltip content={<TrendTooltip />} cursor={{ stroke: theme.muted, strokeDasharray: "3 3" }} />
              <Area type="linear" dataKey="net_worth" stroke={theme.hero.line} strokeWidth={theme.hero.width} fill="url(#heroTrendFill)" isAnimationActive={false} activeDot={{ r: 4 }} />
            </AreaChart>
          </ResponsiveContainer>
        </Swap>
      )}
    </div>
  );
}
