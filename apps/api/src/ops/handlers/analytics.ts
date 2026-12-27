import type {
  AffiliateImportResultDto,
  AffiliatePreviewResultDto,
  AffiliateStatusResultDto,
} from "@tomokichi/contracts";
import { OpError, type Handlers, type OpScope } from "../scope.js";
import { call, remoteConfig } from "./analytics-remote.js";

type Names =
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
