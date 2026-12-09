import {
  AnalyticsBusyError,
  dateRange,
  factsOf,
  shiftDate,
  TREND_MAX_DAYS,
  VIEW_GRAINS,
  viewSummary,
} from "@tomokichi/application";
import type {
  AnalyticsArticleLabel,
  AnalyticsDay,
  AnalyticsPeriodCounts,
  AnalyticsSource,
  AnalyticsStatus,
  AnalyticsStore,
  DateRange,
  FactSeriesRow,
  FactTotalRow,
  QueryEntry,
  QueryList,
  QueryListRequest,
  SearchSums,
} from "@tomokichi/application";
import type { SqlDatabase } from "./sql.js";

const part = (column: string) => `SUM(CASE WHEN date BETWEEN ? AND ? THEN ${column} END)`;
const FACT_SUMS = `SUM(page_views) AS pageViews,SUM(entrances) AS entrances,SUM(engaged_entrances) AS engagedEntrances,
  SUM(new_entrances) AS newEntrances,SUM(clicks) AS clicks,SUM(impressions) AS impressions,
  SUM(position_sum) AS positionSum,SUM(earnings_jpy) AS earningsJPY`;

/** Published title, canonical path, first publication and tag names, for naming and classifying articles. */
export async function analyticsArticleLabels(db: SqlDatabase, ids: readonly string[]) {
  const labels = new Map<string, AnalyticsArticleLabel>();
  if (!ids.length) return labels;
  const rows = await db
    .prepare(
      `SELECT a.id,a.published_at AS publishedAt,r.title,
         (SELECT path FROM routes WHERE target_type='article' AND target_id=a.id AND is_canonical=1 ORDER BY path LIMIT 1) AS path,
         (SELECT json_group_array(t.name) FROM publication_metadata m, json_each(m.metadata,'$.tags') j
            JOIN tags t ON t.id=json_extract(j.value,'$.tagId') WHERE m.revision_id=r.id) AS tags
       FROM articles a LEFT JOIN article_revisions r ON r.id=a.published_revision_id
       WHERE a.id IN (SELECT value FROM json_each(?))`,
    )
    .bind(JSON.stringify(ids))
    .all<{
      id: string;
      publishedAt: string | null;
      title: string | null;
      path: string | null;
      tags: string | null;
    }>();
  for (const row of rows)
    labels.set(row.id, {
      title: row.title,
      path: row.path,
      publishedAt: row.publishedAt,
      tags: row.tags ? (JSON.parse(row.tags) as string[]) : [],
    });
  return labels;
}
/** Hosts the affiliate offers link to (any status: an archived offer's clicks still count). Never the URLs. */
export async function analyticsAffiliateHosts(db: SqlDatabase) {
  const rows = await db
    .prepare(
      "SELECT json_extract(payload,'$.provider') AS provider,json_extract(payload,'$.url') AS url FROM affiliate_offers",
    )
    .all<{ provider: string | null; url: string | null }>();
  const hosts = new Map<string, string>();
  for (const row of rows) {
    if (!URL.canParse(row.url ?? "")) continue;
    const host = new URL(row.url!).hostname.toLowerCase();
    if (!hosts.has(host)) hosts.set(host, row.provider ?? host);
  }
  return [...hosts].map(([host, provider]) => ({ host, provider }));
}

/** How long a finished answer is reused although no source changed (titles, offers, period counts). */
export const ANALYTICS_VIEW_TTL_MS = 60 * 60 * 1000;
/** Larger answers are worked out each time rather than stored. */
const VIEW_CACHE_MAX_CHARS = 512 * 1024;

/**
 * Reuses a finished answer while no collection has run since and it is under
 * an hour old. A hit reads the status rows and one cache row instead of every
 * day's search rows. Saving is best effort: a failure still answers.
 */
export async function cachedAnalyticsView<T>(
  db: SqlDatabase,
  key: string,
  compute: () => Promise<T>,
  now = new Date(),
): Promise<T> {
  // Any collection, revenue import or failure changes a status row.
  const { version } = (await db
    .prepare(
      `SELECT COALESCE(group_concat(source||'|'||COALESCE(attempted_at,'')||'|'||COALESCE(succeeded_at,'')||'|'||COALESCE(error,''),';'),'') AS version
       FROM (SELECT * FROM analytics_status ORDER BY source)`,
    )
    .first<{ version: string }>()) ?? { version: "" };
  const fresh = new Date(now.getTime() - ANALYTICS_VIEW_TTL_MS).toISOString();
  const hit = await db
    .prepare("SELECT payload FROM analytics_view_cache WHERE key=? AND version=? AND created_at>?")
    .bind(key, version, fresh)
    .first<{ payload: string }>();
  if (hit) return JSON.parse(hit.payload) as T;
  const value = await compute();
  const payload = JSON.stringify(value);
  if (payload.length <= VIEW_CACHE_MAX_CHARS) {
    try {
      await db.batch([
        db.prepare("DELETE FROM analytics_view_cache WHERE created_at<=?").bind(fresh),
        db
          .prepare(
            `INSERT INTO analytics_view_cache(key,version,payload,created_at) VALUES(?,?,?,?)
             ON CONFLICT(key) DO UPDATE SET version=excluded.version,payload=excluded.payload,created_at=excluded.created_at`,
          )
          .bind(key, version, payload, now.toISOString()),
      ]);
    } catch {
      // The answer is right without the copy.
    }
  }
  return value;
}

/**
 * A day with only the rows of the given grains, picked out in SQLite (for days without a summary).
 * The subquery is wrapped in json(): from SQLite 3.54.1 a scalar subquery drops the JSON
 * subtype, so json_object would otherwise store the array as a string.
 */
const narrowed = (list: readonly string[]) =>
  `json_object('source',d.source,'date',d.date,'retrievedAt',json_extract(d.payload,'$.retrievedAt'),
         'provisional',json(CASE WHEN json_extract(d.payload,'$.provisional') THEN 'true' ELSE 'false' END),
         'rows',json((SELECT json_group_array(json(j.value)) FROM json_each(d.payload,'$.rows') j
                 WHERE json_extract(j.value,'$.grain') IN (${list.map(() => "?").join(",")}))))`;

export function createAnalyticsStore(db: SqlDatabase): AnalyticsStore {
  return {
    queryList: (current, previous, request) => queryList(db, current, previous, request),
    factSeries: async (grain, range, bucket, keys) => {
      dateRange(range.start, range.end, TREND_MAX_DAYS);
      if (keys && !keys.length) return [];
      const start =
        bucket === "week" ? "date(date,'weekday 0','-6 days')" : "substr(date,1,7)||'-01'";
      return db
        .prepare(
          `SELECT source,key,${start} AS bucket,COUNT(*) AS days,${FACT_SUMS}
           FROM analytics_facts WHERE grain=? AND date BETWEEN ? AND ?
           ${keys ? `AND key IN (${keys.map(() => "?").join(",")})` : ""}
           GROUP BY source,key,bucket ORDER BY bucket`,
        )
        .bind(grain, range.start, range.end, ...(keys ?? []))
        .all<FactSeriesRow>();
    },
    factTotals: async (grain, range, earlier, recent) => {
      dateRange(range.start, range.end, TREND_MAX_DAYS);
      return db
        .prepare(
          `SELECT key,SUM(page_views) AS pageViews,SUM(clicks) AS clicks,SUM(entrances) AS entrances,
             ${part("page_views")} AS recentPageViews,${part("clicks")} AS recentClicks,
             ${part("page_views")} AS earlierPageViews,${part("clicks")} AS earlierClicks
           FROM analytics_facts WHERE grain=? AND date BETWEEN ? AND ? GROUP BY key`,
        )
        .bind(
          recent.start,
          recent.end,
          recent.start,
          recent.end,
          earlier.start,
          earlier.end,
          earlier.start,
          earlier.end,
          grain,
          range.start,
          range.end,
        )
        .all<FactTotalRow>();
    },
    readCounts: async (ranges) => {
      const rows = await db
        .prepare(
          `SELECT payload FROM analytics_period_counts WHERE ${ranges.map(() => "(start=? AND end=?)").join(" OR ")}`,
        )
        .bind(...ranges.flatMap((r) => [r.start, r.end]))
        .all<{ payload: string }>();
      return rows.map((row) => JSON.parse(row.payload) as AnalyticsPeriodCounts);
    },
    read: async (range, grains) => {
      dateRange(range.start, range.end, 186);
      const days: AnalyticsDay[] = [];
      const viewGrains: readonly string[] = VIEW_GRAINS;
      // The dashboard's grains are kept narrowed beside each day (summary), so
      // reading them touches one row per day instead of every search query in
      // it (D1 counts each json_each element as a row read). A day written
      // before the summary existed is narrowed here, as before.
      const summarized = grains?.every((g) => viewGrains.includes(g)) ?? false;
      const select = summarized
        ? `SELECT COALESCE(d.summary,${narrowed(VIEW_GRAINS)}) AS payload FROM analytics_days d WHERE d.date BETWEEN ? AND ? ORDER BY d.date`
        : grains
          ? `SELECT ${narrowed(grains)} AS payload FROM analytics_days d WHERE d.date BETWEEN ? AND ? ORDER BY d.date`
          : "SELECT payload FROM analytics_days WHERE date BETWEEN ? AND ? ORDER BY date";
      const params = summarized ? VIEW_GRAINS : (grains ?? []);
      // Bound each D1 result to a week of summaries instead of returning
      // months of search-query rows in one oversized database response.
      for (let start = range.start; start <= range.end; start = shiftDate(start, 7)) {
        const end = shiftDate(start, 6) < range.end ? shiftDate(start, 6) : range.end;
        const rows = await db
          .prepare(select)
          .bind(...params, start, end)
          .all<{ payload: string }>();
        for (const row of rows) {
          const day = JSON.parse(row.payload) as AnalyticsDay;
          days.push(
            summarized && grains!.length < VIEW_GRAINS.length
              ? { ...day, rows: day.rows.filter((r) => grains!.includes(r.grain)) }
              : day,
          );
        }
      }
      return days;
    },
    statuses: async () =>
      (
        await db.prepare("SELECT * FROM analytics_status").all<{
          source: AnalyticsSource;
          attempted_at: string | null;
          succeeded_at: string | null;
          latest_date: string | null;
          range_start: string | null;
          range_end: string | null;
          error: string | null;
        }>()
      ).map(
        (row) =>
          ({
            source: row.source,
            attemptedAt: row.attempted_at,
            succeededAt: row.succeeded_at,
            latestDate: row.latest_date,
            start: row.range_start,
            end: row.range_end,
            error: row.error,
          }) satisfies AnalyticsStatus,
      ),
  };
}
/** Shared parameterized statements for local SQLite and the D1 REST adapter. One atomic batch per source/range. */
export function analyticsReplacement(
  source: AnalyticsSource,
  range: DateRange,
  days: AnalyticsDay[],
  attemptedAt: string,
) {
  const latestDate =
    days
      .map((d) => d.date)
      .toSorted()
      .at(-1) ?? null;
  return [
    ...days.map((day) => ({
      sql: "DELETE FROM analytics_days WHERE source = ? AND date = ?",
      params: [source, day.date],
    })),
    ...days.map((day) => ({
      sql: "INSERT INTO analytics_days(source,date,payload,summary) VALUES (?,?,?,?)",
      params: [source, day.date, JSON.stringify(day), JSON.stringify(viewSummary(day))],
    })),
    // The same day again as compact lines for the long-range trend.
    ...days.map((day) => ({
      sql: "DELETE FROM analytics_facts WHERE source = ? AND date = ?",
      params: [source, day.date],
    })),
    ...days.map((day) => ({
      sql: `INSERT INTO analytics_facts(date,source,grain,key,page_views,entrances,engaged_entrances,new_entrances,clicks,impressions,position_sum,earnings_jpy)
      SELECT ?,?,json_extract(value,'$.grain'),json_extract(value,'$.key'),json_extract(value,'$.pageViews'),json_extract(value,'$.entrances'),
        json_extract(value,'$.engagedEntrances'),json_extract(value,'$.newEntrances'),json_extract(value,'$.clicks'),json_extract(value,'$.impressions'),
        json_extract(value,'$.positionSum'),json_extract(value,'$.earningsJPY') FROM json_each(?)`,
      params: [day.date, source, JSON.stringify(factsOf(day))],
    })),
    {
      sql: `INSERT INTO analytics_status(source,attempted_at,succeeded_at,latest_date,range_start,range_end,error) VALUES(?,?,?,?,?,?,NULL)
      ON CONFLICT(source) DO UPDATE SET attempted_at=excluded.attempted_at,succeeded_at=excluded.succeeded_at,latest_date=(SELECT MAX(date) FROM analytics_days WHERE source=excluded.source),range_start=excluded.range_start,range_end=excluded.range_end,error=NULL`,
      params: [
        source,
        attemptedAt,
        days[0]?.retrievedAt ?? attemptedAt,
        latestDate,
        range.start,
        range.end,
      ],
    },
  ];
}

/** URL × query rows per stored part: a page of the list reads one or two parts. */
const SNAPSHOT_PART_ROWS = 400;
/** Lists worked out from the daily rows per UTC day. Each reads every search row of two periods (≈190k rows for a month beside the one before), so 8 stay under a third of the account's 5M. */
export const ANALYTICS_BUILDS_PER_DAY = 8;
/** How long one build holds its lock before another request may take over. */
const BUILD_LOCK_MS = 2 * 60 * 1000;
/** Lists not rebuilt for this long are removed when another is saved. */
const SNAPSHOT_KEEP_MS = 14 * 24 * 60 * 60 * 1000;

type Sums = [number | null, number | null, number | null];
type Stored = [string | null, string, string | null, Sums | null, Sums | null];
interface SnapshotMeta {
  total: number;
  rows: number;
  parts: number;
}

const toSums = (s: SearchSums | null): Sums | null =>
  s ? [s.clicks, s.impressions, s.positionSum] : null;
const fromSums = (s: Sums | null): SearchSums | null =>
  s ? { clicks: s[0], impressions: s[1], positionSum: s[2] } : null;
const stored = (e: QueryEntry): Stored => [
  e.path,
  e.term,
  e.articleId,
  toSums(e.current),
  toSums(e.previous),
];
const entry = (s: Stored): QueryEntry => ({
  path: s[0],
  term: s[1],
  articleId: s[2],
  current: fromSums(s[3]),
  previous: fromSums(s[4]),
});

/** Seconds until D1's daily allowance starts again (00:00 UTC). */
export function secondsToUtcMidnight(now = new Date()) {
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.max(60, Math.ceil((next - now.getTime()) / 1000));
}

/** D1 refuses reads for the rest of the UTC day once the account's free allowance is used up. */
export function isD1LimitError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return /exceeded D1|row (read|write) limit|\b7500\b/i.test(message);
}

async function digestHex(text: string) {
  const bytes = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
  );
  return Array.from(bytes.slice(0, 12), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Which collected search days the list stands on: one row per day, no search rows walked. */
async function searchVersion(db: SqlDatabase, range: DateRange) {
  const row = await db
    .prepare(
      `SELECT COALESCE(group_concat(date||'@'||COALESCE(json_extract(COALESCE(summary,payload),'$.retrievedAt'),''),','),'') AS days
       FROM (SELECT date,summary,payload FROM analytics_days WHERE source='gsc_url' AND date BETWEEN ? AND ? ORDER BY date)`,
    )
    .bind(range.start, range.end)
    .first<{ days: string }>();
  return digestHex(row?.days ?? "");
}

/** Takes a lock or a unit of the day's budget; null when it is not available. */
async function claim(db: SqlDatabase, key: string, limit: number, expiresAt: string, now: string) {
  const row = await db
    .prepare(
      `INSERT INTO analytics_guard(key,count,expires_at) VALUES(?,1,?)
       ON CONFLICT(key) DO UPDATE SET
         count=CASE WHEN analytics_guard.expires_at<=? THEN 1 ELSE analytics_guard.count+1 END,
         expires_at=CASE WHEN analytics_guard.expires_at<=? THEN excluded.expires_at ELSE analytics_guard.expires_at END
       WHERE analytics_guard.expires_at<=? OR analytics_guard.count<?
       RETURNING count`,
    )
    .bind(key, expiresAt, now, now, now, limit)
    .first<{ count: number }>();
  return row?.count ?? null;
}

const rank = (s: SearchSums | null) => s?.clicks ?? 0;
const order = (a: QueryEntry, b: QueryEntry) =>
  (a.path ?? "").localeCompare(b.path ?? "") || a.term.localeCompare(b.term);

/** Every URL × query of both periods, grouped once from the daily rows: the only heavy read. */
async function buildEntries(db: SqlDatabase, current: DateRange, previous: DateRange) {
  const grouped = await db
    .prepare(
      `SELECT d.date >= ? AS recent, json_extract(j.value,'$.path') AS path,
         json_extract(j.value,'$.key') AS term, MIN(json_extract(j.value,'$.articleId')) AS articleId,
         SUM(json_extract(j.value,'$.metrics.clicks')) AS clicks,
         SUM(json_extract(j.value,'$.metrics.impressions')) AS impressions,
         SUM(json_extract(j.value,'$.metrics.positionSum')) AS positionSum
       FROM analytics_days d, json_each(d.payload,'$.rows') j
       WHERE d.source='gsc_url' AND d.date BETWEEN ? AND ? AND json_extract(j.value,'$.grain')='query'
       GROUP BY recent,json_extract(j.value,'$.path'),term`,
    )
    .bind(current.start, previous.start, current.end)
    .all<{
      recent: number;
      path: string | null;
      term: string | null;
      articleId: string | null;
      clicks: number | null;
      impressions: number | null;
      positionSum: number | null;
    }>();
  const byKey = new Map<string, QueryEntry>();
  for (const row of grouped) {
    if (row.term === null) continue;
    const key = `${row.path ?? ""}\u0000${row.term}`;
    let found = byKey.get(key);
    if (!found)
      byKey.set(
        key,
        (found = {
          path: row.path,
          term: row.term,
          articleId: row.articleId,
          current: null,
          previous: null,
        }),
      );
    const sums = { clicks: row.clicks, impressions: row.impressions, positionSum: row.positionSum };
    if (row.recent) {
      found.current = sums;
      // The current period names the article, as the list always did.
      found.articleId = row.articleId;
    } else found.previous = sums;
  }
  const all = [...byKey.values()];
  // Current rows first, most clicks first, in a fixed order so pages never overlap;
  // rows only seen in the previous period after them.
  return [
    ...all
      .filter((e) => e.current)
      .toSorted((a, b) => rank(b.current) - rank(a.current) || order(a, b)),
    ...all
      .filter((e) => !e.current)
      .toSorted((a, b) => rank(b.previous) - rank(a.previous) || order(a, b)),
  ];
}

/**
 * The URL × query list for a period beside the previous one. It is worked out
 * once per set of collected days and kept in parts; every later page, article
 * or intent summary reads the parts instead of every day's search rows. A
 * rebuild is capped per UTC day and locked so concurrent requests do not
 * repeat it; while refused, the last list is returned marked stale.
 */
async function queryList(
  db: SqlDatabase,
  current: DateRange,
  previous: DateRange,
  request: QueryListRequest,
  now = new Date(),
): Promise<QueryList> {
  const key = `${current.start}..${current.end}/${previous.start}..${previous.end}`;
  const version = await searchVersion(db, { start: previous.start, end: current.end });
  const meta = await db
    .prepare(
      "SELECT version,payload,created_at AS createdAt FROM analytics_query_snapshots WHERE key=? AND part=-1",
    )
    .bind(key)
    .first<{ version: string; payload: string; createdAt: string }>();

  let entries: QueryEntry[] | null = null;
  let builtAt = meta?.createdAt ?? null;
  let stale = false;
  if (!meta || meta.version !== version) {
    const at = now.toISOString();
    const refuse = (error: AnalyticsBusyError) => {
      if (!meta) throw error;
      stale = true;
    };
    const lock = `lock:${key}`;
    if (!(await claim(db, lock, 1, new Date(now.getTime() + BUILD_LOCK_MS).toISOString(), at)))
      refuse(new AnalyticsBusyError("ANALYTICS_BUSY", 15));
    else if (
      !(await claim(
        db,
        `builds:${at.slice(0, 10)}`,
        ANALYTICS_BUILDS_PER_DAY,
        new Date(now.getTime() + secondsToUtcMidnight(now) * 1000).toISOString(),
        at,
      ))
    ) {
      await db.prepare("DELETE FROM analytics_guard WHERE key=?").bind(lock).run();
      refuse(new AnalyticsBusyError("ANALYTICS_BUDGET_EXCEEDED", secondsToUtcMidnight(now)));
    } else {
      try {
        entries = await buildEntries(db, current, previous);
      } finally {
        if (!entries)
          await db
            .prepare("DELETE FROM analytics_guard WHERE key=?")
            .bind(lock)
            .run()
            .catch(() => undefined);
      }
      builtAt = at;
      const total = entries.filter((e) => e.current).length;
      const parts: Stored[][] = [];
      for (let i = 0; i < entries.length; i += SNAPSHOT_PART_ROWS)
        parts.push(entries.slice(i, i + SNAPSHOT_PART_ROWS).map(stored));
      const insert = (index: number, payload: unknown) =>
        db
          .prepare(
            "INSERT INTO analytics_query_snapshots(key,part,version,payload,created_at) VALUES(?,?,?,?,?)",
          )
          .bind(key, index, version, JSON.stringify(payload), at);
      try {
        await db.batch([
          db.prepare("DELETE FROM analytics_query_snapshots WHERE key=?").bind(key),
          db
            .prepare("DELETE FROM analytics_query_snapshots WHERE created_at<?")
            .bind(new Date(now.getTime() - SNAPSHOT_KEEP_MS).toISOString()),
          ...parts.map((rows, index) => insert(index, rows)),
          insert(-1, { total, rows: entries.length, parts: parts.length } satisfies SnapshotMeta),
          db.prepare("DELETE FROM analytics_guard WHERE key=? OR expires_at<=?").bind(lock, at),
        ]);
      } catch {
        // The answer is right without the copy; the lock expires on its own.
      }
    }
  }

  if (!entries) {
    const info = JSON.parse(meta!.payload) as SnapshotMeta;
    const whole = request.articleId !== undefined || request.everything;
    const first = whole ? 0 : Math.floor(request.offset / SNAPSHOT_PART_ROWS);
    const last = whole
      ? info.parts - 1
      : Math.min(
          info.parts - 1,
          Math.floor((request.offset + Math.max(request.limit, 1) - 1) / SNAPSHOT_PART_ROWS),
        );
    const rows =
      request.limit === 0 && !whole
        ? []
        : await db
            .prepare(
              "SELECT part,payload FROM analytics_query_snapshots WHERE key=? AND part BETWEEN ? AND ? ORDER BY part",
            )
            .bind(key, first, last)
            .all<{ part: number; payload: string }>();
    const loaded = rows.flatMap((row) => (JSON.parse(row.payload) as Stored[]).map(entry));
    if (!whole) {
      const start = request.offset - first * SNAPSHOT_PART_ROWS;
      return {
        total: info.total,
        rows: loaded.slice(start, start + request.limit).filter((e) => e.current),
        builtAt,
        stale,
      };
    }
    entries = loaded;
  }
  const scoped =
    request.articleId === undefined
      ? entries
      : entries.filter((e) => e.articleId === request.articleId);
  const currentRows = scoped.filter((e) => e.current);
  return {
    total: currentRows.length,
    rows: currentRows.slice(request.offset, request.offset + request.limit),
    ...(request.everything ? { all: scoped } : {}),
    builtAt,
    stale,
  };
}
