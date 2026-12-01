import { useEffect, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useChartTheme } from "./chartTheme";
import {
  TREND_RANGES,
  compactAmount,
  dailyChanges,
  dateTicks,
  longDate,
  pickRange,
  shortDate,
  summarize,
  valueDomain,
  withTime,
  type TrendPoint,
  type TrendRangeKey,
} from "./netWorthTrend";
import { money } from "./ui";

type View = "trend" | "daily";
type ReporterProps = { active?: boolean; payload?: { payload?: { ts?: number } }[]; onChange: (ts: number | null) => void };

const toneClass = (value: number) => (value > 0 ? "text-emerald-700" : value < 0 ? "text-red-700" : "text-slate-500");
const changeText = (value: number) => (value === 0 ? "持平" : `${value > 0 ? "▲ 增加" : "▼ 減少"} ${money(Math.abs(value))}`);
/**
 * Rendered as the chart tooltip, but draws nothing: it only reports which day is under the
 * pointer, so mouse, touch and keyboard all drive the numbers above the chart the same way.
 */
function HoverReporter({ active, payload, onChange }: ReporterProps) {
  const ts = active ? (payload?.[0]?.payload?.ts ?? null) : null;
  useEffect(() => onChange(ts), [ts, onChange]);
  return null;
}

function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { key: T; label: string }[]; onChange: (key: T) => void }) {
  return (
    <div className="flex rounded-full bg-slate-100 p-0.5 text-xs" role="group" aria-label={label}>
      {options.map((item) => (
        <button
          key={item.key}
          type="button"
          aria-pressed={value === item.key}
          onClick={() => onChange(item.key)}
          className={`rounded-full px-2.5 py-1 font-medium transition ${value === item.key ? "bg-white text-ink shadow-sm" : "text-slate-500 hover:text-ink"}`}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Net-worth chart for the overview card, laid out like an exchange's asset page:
 * slide across the chart and the numbers above follow your finger; switch to daily bars
 * to see which days moved it.
 */
export default function NetWorthTrendChart({ trend }: { trend: TrendPoint[] }) {
  const theme = useChartTheme();
  const all = useMemo(() => withTime(trend), [trend]);
  const [range, setRange] = useState<TrendRangeKey>("30");
  const [view, setView] = useState<View>("trend");
  const [hoverTs, setHover] = useState<number | null>(null);
  const points = useMemo(() => pickRange(all, range), [all, range]);
  const daily = useMemo(() => dailyChanges(points), [points]);
  const summary = summarize(points);

  if (all.length < 2) {
    return <p className="mt-3 pb-2 text-xs text-slate-400">累積兩天以上的餘額紀錄後，這裡會出現淨資產走勢</p>;
  }

  const rangeLabel = range === "all" ? `近 ${summary?.spanDays ?? 0} 天` : `近 ${TREND_RANGES.find((item) => item.key === range)?.label}`;
  const pickRangeKey = (key: TrendRangeKey) => {
    setRange(key);
    setHover(null);
  };

  // What the two lines above the chart say: the window by default, the touched day while sliding.
  let headline = <p className="text-xs text-slate-400">這段期間只有一筆紀錄，請改看更長的區間</p>;
  if (summary && view === "trend") {
    const point = hoverTs !== null ? points.find((item) => item.ts === hoverTs) : null;
    headline = point ? (
      <>
        <p className="text-sm font-semibold tabular-nums text-ink">{longDate(point.ts)} {money(point.net_worth)}</p>
        <p className={`mt-0.5 text-xs font-medium tabular-nums ${toneClass(point.net_worth - summary.first.net_worth)}`}>
          比 {shortDate(summary.first.ts)} {changeText(point.net_worth - summary.first.net_worth)}
          <span className="font-normal text-slate-500"> · 資產 {money(point.assets)} · 負債 {money(point.liabilities)}</span>
        </p>
      </>
    ) : (
      <>
        <p className={`text-sm font-semibold tabular-nums ${toneClass(summary.change)}`}>{rangeLabel} {changeText(summary.change)}</p>
        <p className="mt-0.5 text-xs tabular-nums text-slate-500">
          {shortDate(summary.first.ts)} {money(summary.first.net_worth)} → {shortDate(summary.last.ts)} {money(summary.last.net_worth)}
        </p>
      </>
    );
  } else if (summary && view === "daily") {
    const day = hoverTs !== null ? daily.find((item) => item.ts === hoverTs) : null;
    const up = daily.filter((item) => item.change > 0).length;
    const down = daily.filter((item) => item.change < 0).length;
    const worst = daily.reduce((min, item) => (item.change < min.change ? item : min), daily[0]);
    const best = daily.reduce((max, item) => (item.change > max.change ? item : max), daily[0]);
    headline = day ? (
      <>
        <p className={`text-sm font-semibold tabular-nums ${toneClass(day.change)}`}>{longDate(day.ts)} 當天 {changeText(day.change)}</p>
        <p className="mt-0.5 text-xs text-slate-500">和前一筆紀錄相比（含存提款與花費，不只投資盈虧）</p>
      </>
    ) : (
      <>
        <p className="text-sm font-semibold tabular-nums text-ink">{rangeLabel} 增加 {up} 天、減少 {down} 天</p>
        <p className="mt-0.5 text-xs tabular-nums text-slate-500">
          {best.change > 0 && <>單日最多增加 <span className="text-emerald-700">{money(best.change)}</span>（{shortDate(best.ts)}）</>}
          {best.change > 0 && worst.change < 0 && " · "}
          {worst.change < 0 && <>最多減少 <span className="text-red-700">{money(Math.abs(worst.change))}</span>（{shortDate(worst.ts)}）</>}
        </p>
      </>
    );
  }

  const domain = valueDomain(points.map((point) => point.net_worth));
  const showLow = summary && summary.low.ts !== summary.high.ts;
  // Bars start at the second snapshot, so their axis needs its own ticks.
  const ticks = dateTicks(view === "daily" ? daily : points);
  const xAxis = (
    <XAxis
      dataKey="ts"
      type="number"
      scale="time"
      domain={["dataMin", "dataMax"]}
      ticks={ticks}
      interval={0}
      tickFormatter={shortDate}
      tickLine={false}
      axisLine={false}
      tick={{ fontSize: 11 }}
      padding={view === "daily" ? { left: 8, right: 8 } : { left: 4, right: 4 }}
    />
  );
  const margin = { top: 10, right: 4, bottom: 0, left: 16 };

  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented
          label="圖表類型"
          value={view}
          options={[{ key: "trend", label: "走勢" }, { key: "daily", label: "每日變化" }]}
          onChange={(key) => { setView(key); setHover(null); }}
        />
        <Segmented label="走勢區間" value={range} options={TREND_RANGES.map((item) => ({ key: item.key, label: item.label }))} onChange={pickRangeKey} />
      </div>

      <div className="mt-3 min-h-[2.5rem]" aria-live="polite">{headline}</div>

      {summary && (
        <>
          <div
            className="-ml-1 mt-2 h-44 touch-pan-y select-none"
            role="img"
            aria-label={`淨資產${view === "trend" ? "走勢" : "每日變化"}，${rangeLabel}從 ${money(summary.first.net_worth)} 到 ${money(summary.last.net_worth)}`}
          >
            <ResponsiveContainer width="100%" height="100%">
              {view === "trend" ? (
                <AreaChart data={points} margin={margin} accessibilityLayer={false} onMouseLeave={() => setHover(null)}>
                  <defs>
                    <linearGradient id="heroTrendFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={theme.ink} stopOpacity={0.22} />
                      <stop offset="100%" stopColor={theme.ink} stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid vertical={false} stroke={theme.grid} />
                  {xAxis}
                  <YAxis orientation="right" domain={domain} tickCount={3} tickFormatter={compactAmount} tickLine={false} axisLine={false} width={46} tick={{ fontSize: 11 }} />
                  <ReferenceLine y={summary.first.net_worth} stroke={theme.muted} strokeDasharray="4 4" />
                  <Tooltip content={<HoverReporter onChange={setHover} />} cursor={{ stroke: theme.ink, strokeOpacity: 0.5, strokeDasharray: "3 3" }} />
                  <Area type="monotoneX" dataKey="net_worth" stroke={theme.ink} strokeWidth={2} fill="url(#heroTrendFill)" isAnimationActive={false} activeDot={{ r: 4.5, strokeWidth: 2 }} />
                  <ReferenceDot x={summary.high.ts} y={summary.high.net_worth} r={3.5} fill={theme.accent} stroke="none" />
                  {showLow && <ReferenceDot x={summary.low.ts} y={summary.low.net_worth} r={3.5} fill={theme.danger} stroke="none" />}
                </AreaChart>
              ) : (
                <BarChart data={daily} margin={margin} accessibilityLayer={false} onMouseLeave={() => setHover(null)}>
                  <CartesianGrid vertical={false} stroke={theme.grid} />
                  {xAxis}
                  <YAxis orientation="right" tickCount={3} tickFormatter={compactAmount} tickLine={false} axisLine={false} width={46} tick={{ fontSize: 11 }} />
                  <ReferenceLine y={0} stroke={theme.muted} />
                  <Tooltip content={<HoverReporter onChange={setHover} />} cursor={{ fill: theme.ink, fillOpacity: 0.08 }} />
                  <Bar dataKey="change" maxBarSize={14} radius={[3, 3, 3, 3]} isAnimationActive={false}>
                    {daily.map((item) => (
                      <Cell key={item.ts} fill={item.change >= 0 ? theme.accent : theme.danger} />
                    ))}
                  </Bar>
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 pb-1 text-xs tabular-nums text-slate-500">
            {view === "trend" ? (
              <>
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
                <span className="flex items-center gap-1.5">
                  <i className="h-0 w-3 border-t border-dashed" style={{ borderColor: theme.muted }} />
                  起點 {shortDate(summary.first.ts)}
                </span>
              </>
            ) : (
              <span>把滑鼠移到（或手指滑過）長條上看當天金額</span>
            )}
          </div>
        </>
      )}
    </div>
  );
}
