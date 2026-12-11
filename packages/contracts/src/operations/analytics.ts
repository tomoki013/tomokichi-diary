import {
  ANALYTICS_SECTIONS,
  LEGACY_ANALYTICS_SECTIONS,
  type AnalyticsListPageDto,
  type AnalyticsViewDto,
} from "../analytics.js";
import { v } from "../validation.js";
import { plainDate } from "./fields.js";
import { operation } from "./spec.js";

const target = { type: "analytics" } as const;

export interface AnalyticsRangeDto {
  readonly start: string;
  readonly end: string;
}
export interface AnalyticsReportResultDto {
  readonly period: "weekly" | "monthly";
  readonly range: AnalyticsRangeDto;
  readonly timeZone: "Asia/Tokyo";
  readonly generatedAt: string;
  /** Whether the report was saved when the period closed; the numbers below are always current. */
  readonly snapshot: {
    readonly state: "saved" | "not_generated";
    readonly generatedAt: string | null;
  };
  readonly dashboard: AnalyticsViewDto;
}
export interface AnalyticsDashboardResultDto {
  readonly generatedAt: string;
  readonly timeZone: "Asia/Tokyo";
  readonly dashboard: AnalyticsViewDto;
}
export const TREND_GRAINS = ["site", "channel", "article", "search_type"] as const;
export interface AnalyticsTrendSeriesDto {
  /** "" for the site, a channel name, a search type or an article id. */
  readonly key: string;
  /** For articles: the published title, path and first publication time. */
  readonly title?: string | null;
  readonly path?: string | null;
  readonly publishedAt?: string | null;
  /** Sums over the two halves in `compared`, to rank what fell or grew. */
  readonly compared?: {
    readonly pageViews: { readonly earlier: number | null; readonly recent: number | null };
    readonly clicks: { readonly earlier: number | null; readonly recent: number | null };
  };
  /** One array per metric, aligned with `buckets`. null = not collected, never 0. */
  readonly values: Readonly<Record<string, readonly (number | null)[]>>;
}
export interface AnalyticsTrendResultDto {
  readonly generatedAt: string;
  readonly range: AnalyticsRangeDto;
  readonly bucket: "week" | "month";
  readonly by: (typeof TREND_GRAINS)[number];
  /** `complete` is false when the range cuts the week or month short. */
  readonly buckets: readonly {
    readonly start: string;
    readonly end: string;
    readonly days: number;
    readonly complete: boolean;
  }[];
  /** Collected days per source in each bucket; fewer than `days` means a gap, not a fall. */
  readonly coverage: readonly { readonly source: string; readonly days: readonly number[] }[];
  readonly compared: {
    readonly earlier: AnalyticsRangeDto;
    readonly recent: AnalyticsRangeDto;
  } | null;
  readonly series: readonly AnalyticsTrendSeriesDto[];
  readonly list: AnalyticsListPageDto | null;
  /** Site only: articles first published in each bucket (Japan time). */
  readonly published?: readonly number[];
  readonly notes: readonly string[];
}

/** One saved report, without its contents (read them with analytics.report). */
export interface SavedReportDto {
  readonly period: "weekly" | "monthly";
  readonly start: string;
  readonly end: string;
  readonly generatedAt: string;
}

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
  readonly state: "ok" | "error" | "not_configured" | "never" | "disabled";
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
export interface AffiliateStatusResultDto {
  readonly property: string;
  readonly enabled: boolean;
  readonly providers: readonly AffiliateProviderDto[];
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
}
export interface AffiliateImportResultDto {
  readonly importId: string;
  readonly records: number;
  readonly window: AffiliateWindowDto;
  readonly aggregation: unknown;
  readonly aggregationError?: string;
}

/** Paging for the two lists (articles and search queries); shared by the report and the dashboard. */
const shape = {
  limit: v.describe(
    v.maybe(v.number({ min: 1, max: 100, integer: true })),
    "記事一覧・検索クエリ一覧それぞれの最大件数。省略時は20。全件数は各一覧の total",
  ),
  offset: v.describe(
    v.maybe(v.number({ min: 0, max: 100000, integer: true })),
    "一覧の何件目から返すか（次のページを読むとき）。省略時は0",
  ),
  sections: v.describe(
    v.maybe(
      v.array(
        v.literalUnion([
          ...ANALYTICS_SECTIONS,
          ...(Object.keys(LEGACY_ANALYTICS_SECTIONS) as (keyof typeof LEGACY_ANALYTICS_SECTIONS)[]),
        ]),
        { max: 20 },
      ),
    ),
    "返す部分。sources と totals はいつも入る。省略時は全部。[] は取得状況と全体だけ。queries は URL×検索語の一覧、querySummary は検索意図別・記事別の集計と増減の大きい検索語（全件を読まずに検索意図を比べるとき）。入れなかった部分は空で返り、その分の読み取りはしない",
  ),
};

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
  "analytics.report": operation<AnalyticsReportResultDto>()({
    kind: "read",
    surface: "analytics",
    input: v.object({
      period: v.literalUnion(["weekly", "monthly"] as const),
      start: v.describe(
        v.maybe(plainDate),
        "過去の週（月曜日）または月（1日）を読むときの開始日。省略時は完了した直近の週・月。保存済みの期間は list_analytics_reports で分かる",
      ),
      ...shape,
    }),
    description:
      "週次/月次分析や定期分析をするときに使います。完了した週（月〜日）または月について、get_analytics_dashboard と同じ形（取得状況・全体の前期比・CHAGEE/非CHAGEE・記事別・検索クエリ・流入と端末の内訳・日別・アンカー広告A/B）を返します。広告・記事の変更はできません。",
    tool: { name: "get_analytics_report", title: "週次・月次の非公開分析データ" },
    target,
  }),
  "analytics.dashboard": operation<AnalyticsDashboardResultDto>()({
    kind: "read",
    surface: "analytics",
    input: v.object({
      start: plainDate,
      end: plainDate,
      articleId: v.maybe(v.string({ min: 1, max: 100, pattern: /^[A-Za-z0-9_-]{1,100}$/ })),
      ...shape,
    }),
    description:
      "期間・記事を指定して調べるときに使います。両日を含む93日以内の期間について、いつも同じ形で返します（sections で部分を絞れます）：sources（取得元ごとの取得日数・暫定・エラー）、totals（PV・期間ユーザー・検索クリック/表示/CTR/順位・AdSense・アフィリエイトのクリックと報酬、当期と前期）、themes（CHAGEE/非CHAGEE/分類不明のPVと構成比）、articles（記事別のPV・検索・末尾到達率・次記事回遊率と導線・AdSense・アフィリクリック、前期つき）、queries（URL×検索語、検索意図・前期のクリック/表示/順位つき）、querySummary（検索意図別・ブランド単独 chagee・記事別の依存度・増減の大きい検索語）、breakdowns（端末・流入経路・参照元・入口記事・検索種別、前期つき）、daily（日別）、anchorTest（アンカー広告A/Bの全体と端末別）、notes。記事行には端末別の読了・回遊、本文75%到達、可視秒、訪問の入口数も入ります。null は未取得で0ではありません。一覧は limit/offset で続きを読みます（一覧は期間ごとに1回だけ集計され、続きのページは安く読めます）。検索意図の比較は querySummary を使い、queries を全ページ読まないでください。articleId を指定するとその記事だけになります。生の訪問者ID、秘密、問い合わせは返しません。",
    tool: { name: "get_analytics_dashboard", title: "期間・記事別の非公開集計" },
    target,
  }),
  "analytics.trend": operation<AnalyticsTrendResultDto>()({
    kind: "read",
    surface: "analytics",
    input: v.object({
      start: plainDate,
      end: plainDate,
      bucket: v.describe(
        v.maybe(v.literalUnion(["week", "month"] as const)),
        "週（月曜始まり）か月でまとめる。省略時は week",
      ),
      by: v.describe(
        v.maybe(v.literalUnion(TREND_GRAINS)),
        "何ごとの推移か。site（全体）・channel（流入経路）・article（記事）・search_type（Google の web/discover/image など）。省略時は site",
      ),
      key: v.describe(
        v.maybe(v.string({ min: 1, max: 100, pattern: /^[A-Za-z0-9_-]{1,100}$/ })),
        "1本だけ見るときの記事ID・経路名・検索種別",
      ),
      sort: v.describe(
        v.maybe(v.literalUnion(["total", "decline", "growth"] as const)),
        "並び順。total は期間合計、decline は落ち幅の大きい順、growth は伸び幅の大きい順（compared の前半と後半の差）。省略時は total",
      ),
      limit: v.describe(
        v.maybe(v.number({ min: 1, max: 100, integer: true })),
        "返す本数（記事・経路）。省略時は20",
      ),
      offset: v.describe(
        v.maybe(v.number({ min: 0, max: 10000, integer: true })),
        "何本目から返すか",
      ),
    }),
    description:
      "長い目で増減を見るときに使います。最長800日を週または月にまとめ、全体・流入経路別・記事別・検索種別の PV・訪問（入口）・検索クリック/表示/順位・推定収益の推移を返します。下がっているのがどの経路・どの記事かを sort: decline で探せます。値は buckets と同じ並びの配列で、未取得は null（0 ではない）。coverage の日数が少ない週は欠けであって減少ではありません。人数（ユーザー）は日をまたいで足せないのでここには無く、get_analytics_dashboard で読みます。",
    tool: { name: "get_analytics_trend", title: "長期の推移（週・月）" },
    target,
  }),
  "analytics.savedReports": operation<{ items: readonly SavedReportDto[] }>()({
    kind: "read",
    surface: "analytics",
    input: v.object({}),
    description:
      "保存済みの週次・月次レポートの一覧（期間と保存日時だけ）を新しい順に12件まで返します。中身は get_analytics_report に period と start を渡して読みます。",
    tool: { name: "list_analytics_reports", title: "保存済みの分析レポート" },
    target,
  }),
  "analytics.affiliateStatus": operation<AffiliateStatusResultDto>()({
    kind: "read",
    surface: "admin-only",
    input: v.object({}),
    description:
      "アフィリエイトの Provider ごとの接続状態・最終取得・取得済み期間・エラーと取り込み履歴を返します。認証情報は返しません。",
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
