import {
  AnalyticsBusyError,
  analyticsTrend,
  analyticsView,
  bucketStart,
  completedRange,
  dateRange,
  shiftDate,
  TREND_MAX_DAYS,
} from "@tomokichi/application";
import {
  analyticsAffiliateHosts,
  analyticsArticleLabels,
  cachedAnalyticsView,
  createAnalyticsStore,
  isD1LimitError,
  secondsToUtcMidnight,
} from "@tomokichi/infra-d1";
import {
  type AffiliateImportResultDto,
  type AffiliatePreviewResultDto,
  type AffiliateStatusResultDto,
  type AnalyticsDashboardResultDto,
  type AnalyticsReportResultDto,
  type AnalyticsTrendResultDto,
  type AnalyticsViewDto,
  analyticsSections,
  type AnalyticsSectionDto,
  type LEGACY_ANALYTICS_SECTIONS,
} from "@tomokichi/contracts";
import { OpError, type Handlers, type OpScope } from "../scope.js";
import { call, remoteConfig, remoteSections, toLegacyView } from "./analytics-remote.js";

type Names =
  | "analytics.report"
  | "analytics.dashboard"
  | "analytics.trend"
  | "analytics.savedReports"
  | "analytics.recollect"
  | "analytics.affiliateStatus"
  | "analytics.affiliatePreview"
  | "analytics.affiliateImport";

const TREND_NOTES = [
  "日付は GA4・Search Console とも米国太平洋時間。日本時間とは16〜17時間ずれる",
  "entrances は訪問（セッション）を開始日に1回だけ数えたもの。日・週で足せる",
  "channel の organic_search には Google Discover も入る。Discover だけは by: search_type で分かれる",
  "記事の entrances はその記事から訪問が始まった回数、pageViews は途中で読まれた分も含む",
  "直近4日は暫定値。complete が false の週・月は途中までの合計",
];

function rangeOf(start: string, end: string, maxDays: number, message: string) {
  try {
    return dateRange(start, end, maxDays);
  } catch {
    throw new OpError("ANALYTICS_INVALID_RANGE", message, 400);
  }
}

interface Paging {
  limit?: number | undefined;
  offset?: number | undefined;
  sections?: readonly (AnalyticsSectionDto | keyof typeof LEGACY_ANALYTICS_SECTIONS)[] | undefined;
}

const BUSY_MESSAGES = {
  ANALYTICS_BUSY: "同じ集計を作成中です。少し待ってから読み直してください",
  ANALYTICS_BUDGET_EXCEEDED:
    "今日の集計回数の上限に達しました。検索語の一覧は日本時間9時以降に作り直せます。sections から queries と querySummary を外せば今すぐ読めます",
  ANALYTICS_D1_LIMIT:
    "データベースの1日の読み取り上限に達しています。日本時間9時以降に読み直してください。続けて呼び出さないでください",
} as const;

/** Refusals that protect D1 become 429/503 with Retry-After, so callers wait instead of retrying at once. */
async function guarded<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof AnalyticsBusyError)
      throw new OpError(
        error.code,
        BUSY_MESSAGES[error.code],
        error.code === "ANALYTICS_BUSY" ? 503 : 429,
        undefined,
        error.retryAfter,
      );
    if (isD1LimitError(error))
      throw new OpError(
        "ANALYTICS_D1_LIMIT",
        BUSY_MESSAGES.ANALYTICS_D1_LIMIT,
        503,
        undefined,
        secondsToUtcMidnight(),
      );
    throw error;
  }
}

/** The one view, with articles named and affiliate clicks told apart; the same for the admin and ChatGPT. */
function view(
  scope: OpScope,
  range: ReturnType<typeof dateRange>,
  articleId: string | undefined,
  { limit, offset, sections: asked }: Paging,
) {
  const db = scope.db();
  const sections = asked ? analyticsSections(asked) : undefined;
  const key = JSON.stringify([
    "view/2",
    range.start,
    range.end,
    articleId ?? null,
    limit ?? null,
    offset ?? null,
    sections ?? null,
  ]);
  return guarded(() =>
    cachedAnalyticsView(db, key, () =>
      analyticsView(createAnalyticsStore(db), range, articleId, {
        labels: (ids) => analyticsArticleLabels(db, ids),
        affiliateHosts: () => analyticsAffiliateHosts(db),
        sections,
        ...(limit !== undefined ? { limit } : {}),
        ...(offset !== undefined ? { offset } : {}),
      }),
    ),
  );
}

/** A completed week (Monday–Sunday) or month starting on `start`, or the latest one. */
function reportRange(period: "weekly" | "monthly", start: string | undefined) {
  const latest = completedRange(period);
  if (start === undefined) return latest;
  const invalid = () =>
    new OpError(
      "ANALYTICS_INVALID_RANGE",
      period === "weekly"
        ? "週次の start は完了した週の月曜日にしてください"
        : "月次の start は完了した月の1日にしてください",
      400,
    );
  let end: string;
  try {
    if (period === "weekly") {
      if (new Date(`${start}T00:00:00Z`).getUTCDay() !== 1) throw invalid();
      end = shiftDate(start, 6);
    } else {
      if (!start.endsWith("-01")) throw invalid();
      end = shiftDate(`${shiftDate(start, 31).slice(0, 7)}-01`, -1);
    }
    if (end > latest.end) throw invalid();
    return dateRange(start, end);
  } catch (error) {
    throw error instanceof OpError ? error : invalid();
  }
}

/** Affiliate data lives only on the analytics platform; D1 never holds it. */
function affiliateRemote(scope: OpScope) {
  const remote = remoteConfig(scope.env);
  if (!remote)
    throw new OpError(
      "ANALYTICS_BACKEND_FAILED",
      "アフィリエイトは分析基盤（Tomokichi Analytics）に接続しているときだけ使えます",
      503,
    );
  return remote;
}

export const analyticsHandlers: Handlers<Names> = {
  "analytics.affiliateStatus": async (scope) =>
    call<AffiliateStatusResultDto>(affiliateRemote(scope), "affiliate"),
  "analytics.affiliatePreview": async (scope, input) =>
    call<AffiliatePreviewResultDto>(affiliateRemote(scope), "affiliate/imports/preview", {
      method: "POST",
      body: input,
    }),
  "analytics.affiliateImport": async (scope, input) =>
    call<AffiliateImportResultDto>(affiliateRemote(scope), "affiliate/imports", {
      method: "POST",
      body: input,
    }),
  "analytics.report": async (scope, { period, start, ...paging }) => {
    const remote = remoteConfig(scope.env);
    if (remote) {
      const r = await call<{
        period: string;
        range: { start: string; end: string };
        generatedAt: string;
        snapshot: unknown;
        analysis: unknown;
        dashboard: Record<string, unknown>;
      }>(remote, `reports/${period}`, {
        query: {
          start,
          limit: paging.limit,
          offset: paging.offset,
          sections: remoteSections(paging.sections),
        },
      });
      return {
        period,
        range: r.range,
        timeZone: "Asia/Tokyo",
        generatedAt: r.generatedAt,
        snapshot: r.snapshot,
        // The platform's computed findings (changes, anomalies, tests); interpretation is the reader's.
        analysis: r.analysis,
        dashboard: toLegacyView(r.dashboard, r.generatedAt) as unknown as AnalyticsViewDto,
      } as AnalyticsReportResultDto & { analysis: unknown };
    }
    const range = reportRange(period, start);
    const row = await scope
      .db()
      .prepare("SELECT generated_at FROM analytics_reports WHERE period=? AND start=? AND end=?")
      .bind(period, range.start, range.end)
      .first<{ generated_at: string }>();
    return {
      period,
      range,
      timeZone: "Asia/Tokyo",
      generatedAt: new Date().toISOString(),
      snapshot: {
        state: row ? "saved" : "not_generated",
        generatedAt: row?.generated_at ?? null,
      },
      dashboard: await view(scope, range, undefined, paging),
    };
  },

  "analytics.dashboard": async (scope, { start, end, articleId, ...paging }) => {
    const remote = remoteConfig(scope.env);
    if (!remote) return d1Dashboard(scope, { start, end, articleId, ...paging });
    const r = await call<{ generatedAt: string; dashboard: Record<string, unknown> }>(
      remote,
      "dashboard",
      {
        query: {
          start,
          end,
          articleId,
          limit: paging.limit,
          offset: paging.offset,
          sections: remoteSections(paging.sections),
        },
      },
    );
    return {
      generatedAt: r.generatedAt,
      timeZone: "Asia/Tokyo",
      dashboard: toLegacyView(r.dashboard, r.generatedAt) as unknown as AnalyticsViewDto,
    } satisfies AnalyticsDashboardResultDto;
  },

  "analytics.trend": async (scope, { start, end, bucket = "week", by = "site", ...rest }) => {
    const remote = remoteConfig(scope.env);
    if (remote) {
      const trend = await call(remote, "trend", {
        query: { start, end, bucket, by, ...rest },
      });
      delete trend["property"];
      return trend as unknown as AnalyticsTrendResultDto;
    }
    return d1Trend(scope, { start, end, bucket, by, ...rest });
  },

  // Only which reports exist: their contents are read one at a time, by period.
  "analytics.savedReports": async (scope) => {
    const remote = remoteConfig(scope.env);
    if (!remote) return d1SavedReports(scope);
    const r = await call<{
      items: { period: "weekly" | "monthly"; start: string; end: string; generatedAt: string }[];
    }>(remote, "reports");
    return {
      items: r.items
        .slice(0, 12)
        .map(({ period, start, end, generatedAt }) => ({ period, start, end, generatedAt })),
    };
  },

  "analytics.recollect": async (scope, input) => {
    const remote = remoteConfig(scope.env);
    if (!remote) return d1Recollect(scope, input);
    // The platform counts period users from GA4 directly, so "counts" is a plain re-run too.
    const range = rangeOf(input.start, input.end, 31, "再集計は31日以内で指定してください");
    await call(remote, "jobs/recollect", { method: "POST", body: range });
    return {
      state: "queued" as const,
      start: range.start,
      end: range.end,
      url: "https://console.cloud.google.com/run/jobs/details/us-central1/tomokichi-analytics-collector/executions?project=tomokichidiary-analytics",
    };
  },
};

/* The D1 implementation, kept as the rollback path until the cutover is confirmed. */

type HandlerInput<N extends Names> = Parameters<Handlers<N>[N]>[1];

const d1Dashboard = async (
  scope: OpScope,
  { start, end, articleId, ...paging }: HandlerInput<"analytics.dashboard">,
) => ({
  generatedAt: new Date().toISOString(),
  timeZone: "Asia/Tokyo" as const,
  dashboard: await view(
    scope,
    rangeOf(start, end, 93, "期間は実在する日付で93日以内にしてください"),
    articleId,
    paging,
  ),
});

const d1Trend = async (
  scope: OpScope,
  {
    start,
    end,
    bucket,
    by,
    ...rest
  }: HandlerInput<"analytics.trend"> & {
    bucket: NonNullable<HandlerInput<"analytics.trend">["bucket"]>;
    by: NonNullable<HandlerInput<"analytics.trend">["by"]>;
  },
) => {
  const range = rangeOf(
    start,
    end,
    TREND_MAX_DAYS,
    `期間は実在する日付で${TREND_MAX_DAYS}日以内にしてください`,
  );
  const trend = await guarded(() =>
    analyticsTrend(createAnalyticsStore(scope.db()), range, {
      bucket,
      by,
      ...(rest.key !== undefined ? { key: rest.key } : {}),
      ...(rest.sort !== undefined ? { sort: rest.sort } : {}),
      ...(rest.limit !== undefined ? { limit: rest.limit } : {}),
      ...(rest.offset !== undefined ? { offset: rest.offset } : {}),
    }),
  );
  const labels =
    by === "article"
      ? await analyticsArticleLabels(
          scope.db(),
          trend.series.map((line) => line.key),
        )
      : null;
  let published: number[] | undefined;
  if (by === "site") {
    // How much was written is the first thing to hold against a fall.
    const rows = await scope
      .db()
      .prepare(
        "SELECT published_at FROM articles WHERE status='published' AND published_at IS NOT NULL",
      )
      .all<{ published_at: string }>();
    const at = new Map(trend.buckets.map((b, i) => [b.start, i]));
    published = trend.buckets.map(() => 0);
    for (const row of rows) {
      const time = Date.parse(row.published_at);
      if (!Number.isFinite(time)) continue;
      const day = new Date(time).toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" });
      if (day < range.start || day > range.end) continue;
      const slot = at.get(bucketStart(day, bucket));
      if (slot !== undefined) published[slot]! += 1;
    }
  }
  return {
    generatedAt: new Date().toISOString(),
    ...trend,
    series: trend.series.map((line) => {
      const label = labels?.get(line.key);
      return label
        ? { ...line, title: label.title, path: label.path, publishedAt: label.publishedAt }
        : line;
    }),
    ...(published ? { published } : {}),
    notes: TREND_NOTES,
  };
};

const d1SavedReports = async (scope: OpScope) => {
  const rows = await scope
    .db()
    .prepare(
      "SELECT period,start,end,generated_at FROM analytics_reports ORDER BY generated_at DESC LIMIT 12",
    )
    .all<{ period: "weekly" | "monthly"; start: string; end: string; generated_at: string }>();
  return {
    items: rows.map((row) => ({
      period: row.period,
      start: row.start,
      end: row.end,
      generatedAt: row.generated_at,
    })),
  };
};

// Runs in GitHub Actions: the collectors hold the credentials, not this Worker.
const d1Recollect = async (
  { env }: OpScope,
  { start, end, scope: what }: HandlerInput<"analytics.recollect">,
) => {
  const countsOnly = what === "counts";
  const range = rangeOf(
    start,
    end,
    countsOnly ? 93 : 31,
    countsOnly ? "期間人数は93日以内で指定してください" : "再集計は31日以内で指定してください",
  );
  const token = env.ANALYTICS_GITHUB_TOKEN?.trim();
  if (!token) throw new OpError("ANALYTICS_UNCONFIGURED", "再集計の認証設定が未完了です", 503);
  const workflow = countsOnly ? "analytics-periods.yml" : "analytics-collect.yml";
  const base = "github.com/repos/tomoki013/tomokichi-diary/actions/workflows";
  try {
    const response = await fetch(`https://api.${base}/${workflow}/dispatches`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/vnd.github+json",
        "content-type": "application/json",
        "user-agent": "tomokichi-diary-api",
      },
      body: JSON.stringify({ ref: "main", inputs: { start: range.start, end: range.end } }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error();
  } catch {
    throw new OpError("ANALYTICS_DISPATCH_FAILED", "GitHubの再集計起動に失敗しました", 502);
  }
  return {
    state: "queued" as const,
    start: range.start,
    end: range.end,
    url: `https://github.com/tomoki013/tomokichi-diary/actions/workflows/${workflow}`,
  };
};
