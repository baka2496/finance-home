import { useMemo, useState } from "react";
import { Area, AreaChart, CartesianGrid, ReferenceDot, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useChartTheme } from "./chartTheme";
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
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg">
      <p className="text-slate-500">{longDate(point.ts)}</p>
      <p className="mt-0.5 text-sm font-semibold tabular-nums text-ink">{money(point.net_worth)}</p>
      <p className="mt-1 tabular-nums text-slate-500">資產 {money(point.assets)} · 負債 {money(point.liabilities)}</p>
    </div>
  );
}

/** Net-worth line for the overview card: pick a window, see the change, the high/low and real dates. */
export default function NetWorthTrendChart({ trend }: { trend: TrendPoint[] }) {
  const theme = useChartTheme();
  const all = useMemo(() => withTime(trend), [trend]);
  const [range, setRange] = useState<TrendRangeKey>("90");
  const points = useMemo(() => pickRange(all, range), [all, range]);
  const summary = summarize(points);

  if (all.length < 2) {
    return <p className="mt-3 pb-2 text-xs text-slate-400">累積兩天以上的餘額紀錄後，這裡會出現淨資產走勢</p>;
  }

  const rangeLabel = range === "all" ? `近 ${summary?.spanDays ?? 0} 天` : `近 ${TREND_RANGES.find((item) => item.key === range)?.label}`;
  const up = (summary?.change ?? 0) > 0;
  const flat = (summary?.change ?? 0) === 0;
  const changeTone = flat ? "text-slate-500" : up ? "text-emerald-700" : "text-red-700";
  const domain = valueDomain(points.map((point) => point.net_worth));
  const showLow = summary && summary.low.ts !== summary.high.ts;

  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div aria-live="polite">
          {summary ? (
            <>
              <p className={`text-sm font-semibold tabular-nums ${changeTone}`}>
                {rangeLabel} {flat ? "持平" : `${up ? "▲ 增加" : "▼ 減少"} ${money(Math.abs(summary.change))}`}
              </p>
              <p className="mt-0.5 text-xs tabular-nums text-slate-500">
                {shortDate(summary.first.ts)} {money(summary.first.net_worth)} → {shortDate(summary.last.ts)} {money(summary.last.net_worth)}
              </p>
            </>
          ) : (
            <p className="text-xs text-slate-400">這段期間只有一筆紀錄，請改看更長的區間</p>
          )}
        </div>
        <div className="flex rounded-full bg-slate-100 p-0.5 text-xs" role="group" aria-label="走勢區間">
          {TREND_RANGES.map((item) => (
            <button
              key={item.key}
              type="button"
              aria-pressed={range === item.key}
              onClick={() => setRange(item.key)}
              className={`rounded-full px-2.5 py-1 font-medium transition ${range === item.key ? "bg-white text-ink shadow-sm" : "text-slate-500 hover:text-ink"}`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {summary && (
        <>
          <div className="-ml-1 mt-3 h-44" role="img" aria-label={`淨資產走勢，${rangeLabel}從 ${money(summary.first.net_worth)} 到 ${money(summary.last.net_worth)}`}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={points} margin={{ top: 10, right: 4, bottom: 0, left: 16 }} accessibilityLayer={false}>
                <defs>
                  <linearGradient id="heroTrendFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={theme.ink} stopOpacity={0.2} />
                    <stop offset="100%" stopColor={theme.ink} stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke={theme.grid} />
                <XAxis
                  dataKey="ts"
                  type="number"
                  scale="time"
                  domain={["dataMin", "dataMax"]}
                  ticks={dateTicks(points)}
                  interval={0}
                  tickFormatter={shortDate}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fontSize: 11 }}
                  padding={{ left: 4, right: 4 }}
                />
                <YAxis
                  orientation="right"
                  domain={domain}
                  tickCount={3}
                  tickFormatter={compactAmount}
                  tickLine={false}
                  axisLine={false}
                  width={46}
                  tick={{ fontSize: 11 }}
                />
                <Tooltip content={<TrendTooltip />} cursor={{ stroke: theme.muted, strokeDasharray: "3 3" }} />
                <Area type="monotoneX" dataKey="net_worth" stroke={theme.ink} strokeWidth={2} fill="url(#heroTrendFill)" isAnimationActive={false} activeDot={{ r: 4 }} />
                <ReferenceDot x={summary.high.ts} y={summary.high.net_worth} r={3.5} fill={theme.accent} stroke="none" />
                {showLow && <ReferenceDot x={summary.low.ts} y={summary.low.net_worth} r={3.5} fill={theme.danger} stroke="none" />}
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 pb-1 text-xs tabular-nums text-slate-500">
            <span className="flex items-center gap-1.5">
              <i className="size-2 rounded-full" style={{ background: theme.accent }} />
              最高 {money(summary.high.net_worth)}（{shortDate(summary.high.ts)}）
            </span>
            {showLow && (
              <span className="flex items-center gap-1.5">
                <i className="size-2 rounded-full" style={{ background: theme.danger }} />
                最低 {money(summary.low.net_worth)}（{shortDate(summary.low.ts)}）
              </span>
            )}
          </div>
        </>
      )}
    </div>
  );
}
