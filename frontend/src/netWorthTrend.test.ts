import { describe, expect, it } from "vitest";
import { compactAmount, dailyChanges, dateTicks, pickRange, shortDate, summarize, valueDomain, withTime } from "./netWorthTrend";

const point = (date: string, net_worth: number) => ({ date, assets: net_worth, liabilities: 0, net_worth });

describe("net worth trend helpers", () => {
  const series = withTime([
    point("2026-12-01", 102370),
    point("2026-08-01", 120000),
    point("2026-11-10", 131000),
    point("2026-11-20", 128000),
  ]);

  it("sorts by real date and windows on the newest snapshot", () => {
    expect(series.map((item) => item.date)).toEqual(["2026-08-01", "2026-11-10", "2026-11-20", "2026-12-01"]);
    expect(pickRange(series, "30").map((item) => item.date)).toEqual(["2026-11-10", "2026-11-20", "2026-12-01"]);
    expect(pickRange(series, "all")).toHaveLength(4);
  });

  it("reports the change, high and low in money over the window", () => {
    const summary = summarize(pickRange(series, "30"))!;
    expect(summary.change).toBe(102370 - 131000);
    expect(summary.high.date).toBe("2026-11-10");
    expect(summary.low.date).toBe("2026-12-01");
    expect(summary.spanDays).toBe(21);
    expect(summarize(series.slice(0, 1))).toBeNull();
  });

  it("daily bars are the change from the previous snapshot", () => {
    expect(dailyChanges(series).map((item) => [item.date, item.change])).toEqual([
      ["2026-11-10", 11000],
      ["2026-11-20", -3000],
      ["2026-12-01", -25630],
    ]);
    expect(dailyChanges(series.slice(0, 1))).toEqual([]);
  });

  it("pads the y range so a small dip does not fill the whole chart", () => {
    const [low, high] = valueDomain([100000, 102000]);
    expect(low).toBeLessThan(100000);
    expect(high).toBeGreaterThan(102000);
    // the 2,000 move should take up well under half of the visible height
    expect(2000 / (high - low)).toBeLessThan(0.5);
    expect(valueDomain([500, 800])[0]).toBe(0);
  });

  it("labels axes with dates and short amounts", () => {
    const ticks = dateTicks(series);
    expect(ticks[0]).toBe(series[0].ts);
    expect(ticks[ticks.length - 1]).toBe(series[3].ts);
    expect(shortDate(series[3].ts)).toBe("12/1");
    expect(compactAmount(102370)).toBe("10.2萬");
    expect(compactAmount(130000)).toBe("13萬");
    expect(compactAmount(8500)).toBe("8.5k");
    expect(compactAmount(-12000)).toBe("-1.2萬");
  });
});
