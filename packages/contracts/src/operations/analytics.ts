import { v } from "../validation.js";
import { plainDate } from "./fields.js";
import { operation } from "./spec.js";

const target = { type: "analytics" } as const;

/** Affiliate providers and imports, as the analytics platform reports them. Never carries credentials. */
export const AFFILIATE_MAX_FILE_BYTES = 5 * 1024 * 1024;
export const AFFILIATE_BASES = ["day", "event", "departure", "payment", "update"] as const;
export interface AffiliateCoverageDto {
  readonly provider: string;
  readonly coveredDays: number;
  readonly expectedDays: number;
  readonly lastSucceededAt: string | null;
  readonly lastAttemptAt: string | null;
  readonly lastStatus: string;
  readonly lastError: string | null;
  readonly lastOrigin: string;
  readonly latestCoveredDate: string | null;
}
export interface AffiliateProviderDto {
  readonly id: string;
  readonly label: string;
  readonly adapter: string;
  readonly mode: "api" | "file";
  readonly disabled: boolean;
  /** unsupported: the platform has no working import for it yet. */
  readonly state: "ok" | "error" | "not_configured" | "never" | "disabled" | "unsupported";
  /** Why it is unsupported, for the owner. */
  readonly stateReason?: string;
  readonly fileAdapters: readonly string[];
  readonly coverage: AffiliateCoverageDto | null;
}
export interface AffiliateImportDto {
  readonly importId: string;
  readonly importedAt: string;
  readonly provider: string;
  readonly adapter: string;
  readonly origin: string;
  readonly trigger: string | null;
  readonly status: string;
  readonly windowStart: string | null;
  readonly windowEnd: string | null;
  readonly dateBasis: string | null;
  readonly complete: boolean;
  readonly records: number;
  readonly fileName: string | null;
  readonly fileSha256: string | null;
  readonly error: string | null;
}
/** The registry copy the platform holds. */
export interface AffiliateRegistryCopyDto {
  /** off: not used. shadow: received and compared only. active: decides the providers. */
  readonly mode: "off" | "shadow" | "active";
  readonly revision: number | null;
  readonly receivedAt: string | null;
  /** How it differs from the platform's own settings file. */
  readonly differences: readonly string[];
}
export interface AffiliateStatusResultDto {
  readonly property: string;
  readonly enabled: boolean;
  readonly providers: readonly AffiliateProviderDto[];
  /** Absent before the platform knew the registry. */
  readonly registry?: AffiliateRegistryCopyDto | null;
  readonly imports: readonly AffiliateImportDto[] | null;
  readonly maxFileMB: number;
  readonly generatedAt: string;
}
export interface AffiliateWindowDto {
  readonly start: string;
  readonly end: string;
  readonly basis: string;
  readonly complete: boolean;
}
export interface AffiliateMoneyDto {
  readonly currency: string;
  readonly pendingReward: number | null;
  readonly confirmedReward: number | null;
  readonly paidReward: number | null;
  readonly saleAmount: number | null;
}
export interface AffiliatePreviewResultDto {
  readonly provider: string;
  readonly adapter: string;
  readonly fileName: string;
  readonly fileSha256: string;
  readonly parsed: {
    readonly window: AffiliateWindowDto;
    readonly format: string;
    readonly columns: Readonly<Record<string, string>> | null;
    readonly ignoredColumns: readonly string[] | null;
    readonly warnings: readonly string[] | null;
    readonly statusCounts: Readonly<Record<string, number>> | null;
    readonly rawStatuses: Readonly<Record<string, number>> | null;
    readonly currencies: readonly string[] | null;
    readonly skippedRows: number;
  };
  readonly records: number;
  readonly new: number;
  readonly changed: number;
  readonly unchanged: number;
  readonly money: readonly AffiliateMoneyDto[] | null;
  readonly sample:
    | readonly {
        readonly recordId: string;
        readonly date: string;
        readonly status: string;
        readonly statusRaw: string;
        readonly reward: number | null;
        readonly currency: string;
        readonly trackingId: string;
        readonly completeDate: string;
        readonly change: "new" | "changed" | "unchanged";
      }[]
    | null;
  readonly sameFile: AffiliateImportDto | null;
  /** Why this file may be looked at but not stored (its format is not verified yet). */
  readonly importBlocked?: string;
}
export interface AffiliateImportResultDto {
  readonly importId: string;
  readonly records: number;
  readonly window: AffiliateWindowDto;
  readonly aggregation: unknown;
  readonly aggregationError?: string;
}

/** One report file, sent as base64 inside JSON; the platform validates format, size and content. */
const affiliateFile = v.object({
  provider: v.string({ min: 1, max: 40, pattern: /^[a-z0-9][a-z0-9-]{0,39}$/ }),
  adapter: v.maybe(v.string({ min: 1, max: 40, pattern: /^[a-z0-9][a-z0-9-]{0,39}$/ })),
  fileName: v.string({ min: 1, max: 200 }),
  contentBase64: v.string({ min: 4, max: Math.ceil((AFFILIATE_MAX_FILE_BYTES * 4) / 3) + 8 }),
  basis: v.maybe(v.literalUnion(AFFILIATE_BASES)),
  start: v.maybe(plainDate),
  end: v.maybe(plainDate),
  complete: v.maybe(v.boolean()),
});

export const analyticsOperations = {
  "analytics.affiliateStatus": operation<AffiliateStatusResultDto>()({
    kind: "read",
    surface: "operator",
    input: v.object({}),
    description:
      "アフィリエイトの Provider ごとの接続状態・最終取得・取得済み期間・エラーと取り込み履歴を返します。認証情報は返しません。ファイルの取り込みは管理画面だけです。",
    tool: { name: "get_affiliate_import_status", title: "Get affiliate import status" },
    target,
  }),
  "analytics.affiliatePreview": operation<AffiliatePreviewResultDto>()({
    kind: "read",
    surface: "admin-only",
    input: affiliateFile,
    description:
      "アフィリエイトのレポートファイルを検証し、取り込む前の件数・新規/変更・金額・見本を返します。保存はしません。",
    target,
  }),
  "analytics.affiliateImport": operation<AffiliateImportResultDto>()({
    kind: "write",
    surface: "admin-only",
    input: affiliateFile,
    description:
      "検証したアフィリエイトのレポートファイルを取り込み、その期間を再集計します。同じ記録は重複せず新しい版に置き換わります。",
    target,
  }),
  "analytics.recollect": operation<{
    state: "queued";
    start: string;
    end: string;
    url: string;
  }>()({
    kind: "write",
    surface: "operator",
    input: v.object({
      start: plainDate,
      end: plainDate,
      scope: v.describe(
        v.literalUnion(["all", "counts"] as const),
        "どちらも31日以内の全指標の再集計（counts は古い呼び方で、all と同じ）",
      ),
    }),
    description:
      "分析データの再集計を起動します（Tomokichi Analytics の収集ジョブで実行され、数分かかります）。集計が抜けている期間があるときに使います。",
    tool: { name: "recollect_analytics", title: "Recollect analytics" },
    target,
  }),
};
