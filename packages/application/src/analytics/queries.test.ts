import { describe, expect, it } from "vitest";
import type { QueryEntry } from "./model.js";
import { queryRow, querySummary } from "./queries.js";

const sums = (clicks: number, impressions: number, position: number) => ({
  clicks,
  impressions,
  positionSum: (position - 1) * impressions,
});
const row = (
  term: string,
  articleId: string | null,
  current: ReturnType<typeof sums> | null,
  previous: ReturnType<typeof sums> | null,
): QueryEntry => ({ path: articleId && `/posts/${articleId}`, term, articleId, current, previous });

describe("search intent summary", () => {
  const entries = [
    row("chagee", "menu", sums(249, 20663, 8), sums(300, 18000, 7)),
    row("CHAGEE", "menu", sums(1, 100, 9), null),
    row("チャジー", "menu", sums(10, 500, 5), sums(10, 400, 5)),
    row("chagee おすすめ", "menu", sums(728, 1461, 1.8), sums(795, 1500, 1.47)),
    row("上海 空港", "shanghai", sums(5, 50, 3), sums(1, 10, 3)),
    row("???", null, null, sums(2, 20, 2)),
  ];
  const summary = querySummary(entries, { current: 1200, previous: 1300 });

  it("keeps the bare name typed as chagee apart from other spellings and from specific needs", () => {
    expect(summary.exactBrand.current).toMatchObject({ clicks: 250, impressions: 20763 });
    expect(summary.exactBrand.spellings).toEqual(["CHAGEE", "chagee"]);
    const brand = summary.intents.find((i) => i.intent === "brand")!;
    expect(brand.current.clicks).toBe(260);
    expect(brand.queries).toEqual({ current: 3, previous: 2 });
    const specific = summary.intents.find((i) => i.intent === "chagee_specific")!;
    expect(specific.current).toMatchObject({ clicks: 728, impressions: 1461 });
    expect(specific.current.ctr).toBeCloseTo(0.4983, 4);
    expect(specific.previous.position).toBeCloseTo(1.47);
  });

  it("never folds unknown into non-CHAGEE, and counts rows seen only before", () => {
    expect(summary.intents.find((i) => i.intent === "non_chagee")!.current.clicks).toBe(5);
    expect(summary.intents.find((i) => i.intent === "unknown")!.previous.clicks).toBe(2);
    expect(summary.rows).toEqual({ current: 5, previous: 5 });
    expect(summary.visibleClicks).toEqual({
      current: 993,
      previous: 1108,
      siteCurrent: 1200,
      sitePrevious: 1300,
    });
  });

  it("shows how much of each article's search clicks the bare brand brings, and what moved", () => {
    const menu = summary.articles[0]!;
    expect(menu.articleId).toBe("menu");
    expect(menu.byIntent.brand).toEqual({ current: 260, previous: 310 });
    expect(menu.brandShare).toBeCloseTo(260 / 988);
    expect(summary.movers.falls.map((m) => m.query)).toEqual(["chagee おすすめ", "chagee", "???"]);
    expect(summary.movers.rises.map((m) => m.query)).toEqual(["上海 空港", "CHAGEE"]);
    expect(summary.movers.falls[0]).toMatchObject({
      clicks: 728,
      clicksPrevious: 795,
      impressionsPrevious: 1500,
    });
  });

  it("gives each list row its previous impressions and position", () => {
    expect(queryRow(entries[3]!)).toMatchObject({
      intent: "chagee_specific",
      impressionsPrevious: 1500,
    });
    expect(queryRow(entries[3]!).position).toBeCloseTo(1.8);
    expect(queryRow(entries[3]!).positionPrevious).toBeCloseTo(1.47);
  });
});
