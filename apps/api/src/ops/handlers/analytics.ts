import type {
  AffiliateImportResultDto,
  AffiliatePreviewResultDto,
  AffiliateStatusResultDto,
  AnalyticsDashboardResultDto,
  AnalyticsReportResultDto,
  AnalyticsTrendResultDto,
  AnalyticsViewDto,
  ExperimentListResultDto,
  ExperimentReportResultDto,
} from "@tomokichi/contracts";
import { OpError, type Handlers, type OpScope } from "../scope.js";
import { call, remoteConfig, remoteSections, toLegacyView } from "./analytics-remote.js";

type Names =
  | "analytics.report"
  | "analytics.dashboard"
  | "analytics.trend"
  | "analytics.savedReports"
  | "analytics.experiments"
  | "analytics.experiment"
  | "analytics.recollect"
  | "analytics.affiliateStatus"
  | "analytics.affiliatePreview"
  | "analytics.affiliateImport";

/**
 * Every analytics operation is answered by Tomokichi Analytics (docs/analytics.md).
 * The Worker holds no analytics data; without the backend settings it refuses.
 */
export function backend(scope: OpScope) {
  const remote = remoteConfig(scope.env);
  if (!remote)
    throw new OpError(
      "ANALYTICS_UNCONFIGURED",
      "分析基盤（Tomokichi Analytics）の接続設定が未完了です",
      503,
    );
  return remote;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const dayOf = (value: string) => {
  const time = DAY.test(value) ? Date.parse(`${value}T00:00:00Z`) : NaN;
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? time : null;
};

/** Real calendar days, start ≤ end, at most `maxDays`; checked before anything is sent. */
function range(start: string, end: string, maxDays: number, message: string) {
  const from = dayOf(start);
  const to = dayOf(end);
  if (from === null || to === null || to < from || (to - from) / 86400000 + 1 > maxDays)
    throw new OpError("ANALYTICS_INVALID_RANGE", message, 400);
  return { start, end };
}

export const analyticsHandlers: Handlers<Names> = {
  "analytics.affiliateStatus": async (scope) =>
    call<AffiliateStatusResultDto>(backend(scope), "affiliate"),
  "analytics.affiliatePreview": async (scope, input) =>
    call<AffiliatePreviewResultDto>(backend(scope), "affiliate/imports/preview", {
      method: "POST",
      body: input,
    }),
  "analytics.affiliateImport": async (scope, input) =>
    call<AffiliateImportResultDto>(backend(scope), "affiliate/imports", {
      method: "POST",
      body: input,
    }),

  "analytics.report": async (scope, { period, start, ...paging }) => {
    const r = await call<{
      period: string;
      range: { start: string; end: string };
      generatedAt: string;
      snapshot: unknown;
      analysis: unknown;
      dashboard: Record<string, unknown>;
    }>(backend(scope), `reports/${period}`, {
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
  },

  "analytics.dashboard": async (scope, { start, end, articleId, ...paging }) => {
    const remote = backend(scope);
    range(start, end, 93, "期間は実在する日付で93日以内にしてください");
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
    const trend = await call(backend(scope), "trend", {
      query: { start, end, bucket, by, ...rest },
    });
    delete trend["property"];
    return trend as unknown as AnalyticsTrendResultDto;
  },

  // Only which reports exist: their contents are read one at a time, by period.
  "analytics.savedReports": async (scope) => {
    const r = await call<{
      items: { period: "weekly" | "monthly"; start: string; end: string; generatedAt: string }[];
    }>(backend(scope), "reports");
    return {
      items: r.items
        .slice(0, 12)
        .map(({ period, start, end, generatedAt }) => ({ period, start, end, generatedAt })),
    };
  },

  // The platform judges each experiment over its whole run; this only forwards.
  "analytics.experiments": async (scope) => {
    const r = await call<ExperimentListResultDto & { property?: string }>(
      backend(scope),
      "experiments",
    );
    delete r.property;
    return r;
  },

  "analytics.experiment": async (scope, { experimentId, week }) => {
    const r = await call<ExperimentReportResultDto & { property?: string }>(
      backend(scope),
      `experiments/${encodeURIComponent(experimentId)}`,
      { query: { week } },
    );
    delete r.property;
    return r;
  },

  "analytics.recollect": async (scope, input) => {
    const remote = backend(scope);
    // The platform counts period users from GA4 directly, so "counts" is a plain re-run too.
    const days = range(input.start, input.end, 31, "再集計は31日以内で指定してください");
    await call(remote, "jobs/recollect", { method: "POST", body: days });
    return {
      state: "queued" as const,
      start: days.start,
      end: days.end,
      url: "https://console.cloud.google.com/run/jobs/details/us-central1/tomokichi-analytics-collector/executions?project=tomokichidiary-analytics",
    };
  },
};
