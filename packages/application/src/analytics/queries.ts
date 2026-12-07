import type {
  AnalyticsComparedSumsDto,
  AnalyticsQueryIntentDto,
  AnalyticsQueryRowDto,
  AnalyticsQuerySummaryDto,
  AnalyticsSearchSumsDto,
} from "@tomokichi/contracts";
import { normalizeQuery, queryIntent } from "./classify.js";
import { ratio, type QueryEntry, type SearchSums } from "./model.js";

const INTENTS = ["brand", "chagee_specific", "non_chagee", "unknown"] as const;
const ARTICLES = 30;
const MOVERS = 10;

const ctr = (s: SearchSums | null) =>
  s?.clicks == null ? null : ratio(s.clicks, s.impressions ?? 0);
const position = (s: SearchSums | null) => {
  const mean = s?.positionSum == null ? null : ratio(s.positionSum, s.impressions ?? 0);
  return mean == null ? null : mean + 1;
};

/** One list row as the dashboard shows it. */
export function queryRow(entry: QueryEntry): AnalyticsQueryRowDto {
  return {
    query: entry.term,
    intent: queryIntent(entry.term),
    path: entry.path,
    articleId: entry.articleId,
    clicks: entry.current?.clicks ?? null,
    impressions: entry.current?.impressions ?? null,
    ctr: ctr(entry.current),
    position: position(entry.current),
    clicksPrevious: entry.previous?.clicks ?? null,
    impressionsPrevious: entry.previous?.impressions ?? null,
    positionPrevious: position(entry.previous),
  };
}

class Sums {
  clicks = 0;
  impressions = 0;
  positionSum = 0;
  add(s: SearchSums | null) {
    if (!s) return;
    this.clicks += s.clicks ?? 0;
    this.impressions += s.impressions ?? 0;
    this.positionSum += s.positionSum ?? 0;
  }
  dto(): AnalyticsSearchSumsDto {
    return {
      clicks: this.clicks,
      impressions: this.impressions,
      ctr: ctr(this),
      position: position(this),
    };
  }
}
const pair = () => ({ current: new Sums(), previous: new Sums() });
const compared = (p: ReturnType<typeof pair>): AnalyticsComparedSumsDto => ({
  current: p.current.dto(),
  previous: p.previous.dto(),
});

/** Path, then query: a fixed order for rows with the same change. */
const order = (a: QueryEntry, b: QueryEntry) =>
  (a.path ?? "").localeCompare(b.path ?? "") || a.term.localeCompare(b.term);

/**
 * Search intent over every URL × query row of both periods. Worked out from the
 * list already in hand, so comparing brand-only and specific searches costs no
 * extra database reads and never needs the whole list paged through.
 */
export function querySummary(
  entries: readonly QueryEntry[],
  site: { current: number | null; previous: number | null },
): AnalyticsQuerySummaryDto {
  const intents = new Map(
    INTENTS.map((i) => [i, { ...pair(), queries: { current: 0, previous: 0 } }]),
  );
  const exact = pair();
  const spellings = new Set<string>();
  const articles = new Map<
    string,
    {
      articleId: string | null;
      path: string | null;
      byIntent: Record<AnalyticsQueryIntentDto, { current: number; previous: number }>;
    }
  >();
  const rows = { current: 0, previous: 0 };
  const visible = { current: 0, previous: 0 };
  const moved: { entry: QueryEntry; delta: number }[] = [];
  for (const entry of entries) {
    const intent = queryIntent(entry.term);
    const slot = intents.get(intent)!;
    slot.current.add(entry.current);
    slot.previous.add(entry.previous);
    if (entry.current) {
      rows.current++;
      slot.queries.current++;
    }
    if (entry.previous) {
      rows.previous++;
      slot.queries.previous++;
    }
    visible.current += entry.current?.clicks ?? 0;
    visible.previous += entry.previous?.clicks ?? 0;
    if (normalizeQuery(entry.term) === "chagee") {
      exact.current.add(entry.current);
      exact.previous.add(entry.previous);
      spellings.add(entry.term);
    }
    const key = entry.articleId ?? `path:${entry.path ?? ""}`;
    let article = articles.get(key);
    if (!article)
      articles.set(
        key,
        (article = {
          articleId: entry.articleId,
          path: entry.path,
          byIntent: Object.fromEntries(
            INTENTS.map((i) => [i, { current: 0, previous: 0 }]),
          ) as Record<AnalyticsQueryIntentDto, { current: number; previous: number }>,
        }),
      );
    article.byIntent[intent].current += entry.current?.clicks ?? 0;
    article.byIntent[intent].previous += entry.previous?.clicks ?? 0;
    const delta = (entry.current?.clicks ?? 0) - (entry.previous?.clicks ?? 0);
    if (delta) moved.push({ entry, delta });
  }
  const falls = moved
    .filter((m) => m.delta < 0)
    .toSorted((a, b) => a.delta - b.delta || order(a.entry, b.entry))
    .slice(0, MOVERS);
  const rises = moved
    .filter((m) => m.delta > 0)
    .toSorted((a, b) => b.delta - a.delta || order(a.entry, b.entry))
    .slice(0, MOVERS);
  return {
    rows,
    visibleClicks: { ...visible, siteCurrent: site.current, sitePrevious: site.previous },
    intents: INTENTS.map((intent) => {
      const slot = intents.get(intent)!;
      return { intent, ...compared(slot), queries: slot.queries };
    }),
    exactBrand: { ...compared(exact), spellings: [...spellings].toSorted() },
    articles: [...articles.values()]
      .map((a) => {
        const clicks = { current: 0, previous: 0 };
        for (const i of INTENTS) {
          clicks.current += a.byIntent[i].current;
          clicks.previous += a.byIntent[i].previous;
        }
        return {
          ...a,
          clicks,
          brandShare: ratio(a.byIntent.brand.current, clicks.current),
          brandSharePrevious: ratio(a.byIntent.brand.previous, clicks.previous),
        };
      })
      .toSorted(
        (a, b) =>
          Math.max(b.clicks.current, b.clicks.previous) -
            Math.max(a.clicks.current, a.clicks.previous) ||
          (a.articleId ?? a.path ?? "").localeCompare(b.articleId ?? b.path ?? ""),
      )
      .slice(0, ARTICLES),
    movers: {
      falls: falls.map((m) => queryRow(m.entry)),
      rises: rises.map((m) => queryRow(m.entry)),
    },
  };
}
