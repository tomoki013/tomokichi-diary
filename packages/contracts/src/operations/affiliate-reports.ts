import { AFFILIATE_MAX_FILE_BYTES, type AffiliatePreviewResultDto } from "./analytics.js";
import { plainDate } from "./fields.js";
import { operation } from "./spec.js";
import { v } from "../validation.js";

/**
 * Report files a client downloaded from a provider without a reporting API and hands over: announce, send, finalize, read the state. The analytics
 * platform keeps the file and does every check; importing it is the owner's
 * step in the admin. Nothing here returns a row of the file except `preview`.
 */
const target = { type: "affiliate-report", idField: "uploadId" } as const;

export const AFFILIATE_REPORT_STATUSES = [
  "awaiting_upload",
  "uploaded",
  "validating",
  "preview_ready",
  "needs_review",
  "committing",
  "succeeded",
  "failed",
  "expired",
] as const;
export type AffiliateReportStatus = (typeof AFFILIATE_REPORT_STATUSES)[number];

/** Which provider has which of these, and how far each can go, is the analytics platform's table. */
export const AFFILIATE_REPORT_TYPES = [
  "booking",
  "departure",
  "commission",
  "ticket",
  "monthly",
] as const;
export type AffiliateReportType = (typeof AFFILIATE_REPORT_TYPES)[number];

export interface AffiliateReportReasonDto {
  readonly code: string;
  readonly message: string;
}
export interface AffiliateReportDto {
  readonly uploadId: string;
  readonly provider: string;
  readonly reportType: AffiliateReportType;
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly basis?: string;
  readonly reportTimezone: string;
  readonly scope: string;
  readonly acquisitionMethod: string;
  readonly fileName: string;
  readonly status: AffiliateReportStatus;
  readonly reasons: readonly AffiliateReportReasonDto[];
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly receivedAt?: string;
  readonly receivedSize?: number;
  /** Of the bytes received, never of what the client says. */
  readonly sha256?: string;
  readonly transferMethod?: string;
  /** The client's own hash of its file equals the received one. */
  readonly hashVerified: boolean;
  readonly records: number | null;
  readonly new: number;
  readonly changed: number;
  readonly unchanged: number;
  readonly money: AffiliatePreviewResultDto["money"];
  readonly warnings: readonly string[];
  readonly importId?: string;
  readonly committedAt?: string;
  readonly autoCommit: boolean;
  readonly duplicateOf?: string;
  /** After `succeeded`: whether the reports' tables were rebuilt since. */
  readonly reflection?: "pending" | "reflected" | "failed";
}
export interface AffiliateReportUploadDto extends AffiliateReportDto {
  /** Where the file may go: the MCP tool, or a page the owner's browser opens. */
  readonly transfer: {
    readonly methods: readonly ["mcp", "browser"];
    readonly tool: string;
    readonly uploadUrl: string;
    readonly maxBytes: number;
  };
}
export interface AffiliateReportCollectionDto {
  readonly reports: readonly {
    readonly provider: string;
    readonly reportType: AffiliateReportType;
    readonly state: "never" | "ok" | "stale" | "attention";
    readonly certainty: "provisional" | "confirmed";
    /** import: can be confirmed. preview: format not proven, look only. store: original kept. */
    readonly support?: "import" | "preview" | "store";
    readonly lastSucceededAt: string | null;
    readonly coveredThrough: string | null;
    /** Not collected, never zero. */
    readonly missing: readonly { readonly start: string; readonly end: string }[];
    readonly waiting: number;
    readonly last: {
      readonly uploadId: string;
      readonly status: AffiliateReportStatus;
      readonly periodStart: string;
      readonly periodEnd: string;
      readonly createdAt: string;
      readonly reasons: readonly AffiliateReportReasonDto[];
    } | null;
  }[];
  readonly recent: readonly AffiliateReportDto[];
  readonly generatedAt: string;
}

const provider = v.literalUnion(["tripcom", "agoda", "klook"] as const);
const uploadId = v.describe(
  v.string({ min: 52, max: 52, pattern: /^up_\d{8}t\d{6}z_[0-9a-f]{32}$/ }),
  "create_affiliate_report_upload が返した uploadId",
);
const sha256 = v.string({ min: 64, max: 64, pattern: /^[0-9a-fA-F]{64}$/ });

export const affiliateReportOperations = {
  "affiliateReport.create": operation<AffiliateReportUploadDto>()({
    kind: "write",
    grant: "ingest",
    surface: "operator",
    input: v.object({
      provider,
      reportType: v.describe(
        v.literalUnion(AFFILIATE_REPORT_TYPES),
        "tripcom は booking（予約）と commission（報酬）、agoda は booking（Booking Date）・departure（Departure Date）・commission（Payment Date）、klook は ticket（チケット一覧）と monthly（月次）。agoda と klook は実物の形式を確認するまで検証と確認だけで、取り込まれない",
      ),
      periodStart: v.describe(plainDate, "提携先の画面で選んだ期間の開始日（表示のまま）"),
      periodEnd: v.describe(
        plainDate,
        "終了日。終わった日まで。tripcom は GMT+8 で最大3か月、commission は月初から月末まで。agoda と klook は時間帯が不明なので2日前までなら確実",
      ),
      basis: v.describe(
        v.maybe(v.literalUnion(["event", "departure", "payment"] as const)),
        "tripcom の booking の日付の種類。予約日=event（省略時）、利用日=departure、支払日=payment。ほかのレポートでは省略する",
      ),
      scope: v.describe(
        v.string({ min: 1, max: 40, pattern: /^[A-Za-z0-9_-]{1,40}$/ }),
        "管理画面で全サイトを選んだなら account、1サイトならその Site ID",
      ),
      acquisitionMethod: v.literalUnion(["muse", "manual"] as const),
      fileName: v.string({ min: 1, max: 200, pattern: /^[^/\\]{1,200}$/ }),
      sizeBytes: v.describe(
        v.maybe(v.number({ min: 1, max: AFFILIATE_MAX_FILE_BYTES, integer: true })),
        "元ファイルのバイト数。分かるときは必ず渡す（受信側と照合する）",
      ),
    }),
    description:
      "アフィリエイト管理画面からダウンロードしたレポートの受付を作ります（30分有効）。続けて元ファイルを upload_affiliate_report_file か、返された uploadUrl の画面のファイル選択で送り、finalize_affiliate_report_upload で検証します。受付だけでは何も取り込まれません。",
    tool: {
      name: "create_affiliate_report_upload",
      title: "Announce an affiliate report file",
    },
    target: { type: "affiliate-report" },
  }),
  "affiliateReport.upload": operation<AffiliateReportDto>()({
    kind: "write",
    grant: "ingest",
    surface: "operator",
    input: v.object({
      uploadId,
      contentBase64: v.describe(
        v.string({ min: 4, max: Math.ceil((AFFILIATE_MAX_FILE_BYTES * 4) / 3) + 8 }),
        "元ファイルのバイト列をプログラムで Base64 にしたもの。文字起こし・再生成・推測で作らない。作れないときはこのツールを使わず uploadUrl の画面で送る",
      ),
    }),
    description:
      "受付済みのレポートの元ファイルを直接送ります（5MBまで）。ファイルのバイト列を機械的に読み取れるクライアントだけが使えます。受信側で計算したサイズと SHA-256 を返すので、元ファイルのものと比べてください。同じファイルの再送は安全です。",
    tool: { name: "upload_affiliate_report_file", title: "Send an affiliate report file" },
    target,
  }),
  "affiliateReport.finalize": operation<AffiliateReportDto>()({
    kind: "write",
    grant: "ingest",
    surface: "operator",
    input: v.object({
      uploadId,
      expectedSha256: v.describe(
        v.maybe(sha256),
        "元ファイルから計算した SHA-256。自動の取り込みに必要。受信側と違えば処理を止める。計算できないときは省略し、返された sha256 を写して渡さない",
      ),
    }),
    description:
      "送ったレポートを検証します。tripcom は expectedSha256 が一致し問題が無ければ、そのまま分析に取り込みます（本人の確定は不要）。結果の status は succeeded（取り込み済み）、needs_review（確認が必要。取り込まれていない）、preview_ready（検証は通ったが自動では取り込まない。expectedSha256 が無いときなど）、failed（取り込めない）です。確認待ちや取り込み失敗（IMPORT_FAILED）は、もう一度呼ぶと検証か取り込みをやり直します。何度呼んでも二重に取り込まれません。",
    tool: {
      name: "finalize_affiliate_report_upload",
      title: "Check a sent affiliate report file",
    },
    target,
  }),
  "affiliateReport.status": operation<AffiliateReportDto>()({
    kind: "read",
    surface: "operator",
    input: v.object({ uploadId }),
    description:
      "送ったレポート1件の状態を返します：status、理由と次の対応、件数、通貨別の合計、SHA-256。succeeded は BigQuery への保存まで、reflection が reflected なら分析の集計にも反映済みです。明細は返しません。",
    tool: { name: "get_affiliate_ingestion_status", title: "Get affiliate report status" },
    target,
  }),
  "affiliateReport.collection": operation<AffiliateReportCollectionDto>()({
    kind: "read",
    surface: "operator",
    input: v.object({ provider: v.maybe(provider) }),
    description:
      "レポートの種類ごとの収集状況を返します：最終成功、取得済みの最終日、未取得の期間（missing。0件ではない）、本人の確認待ちの件数、直近の受付とエラー。state は never（未取得）、ok、stale（古い）、attention（直近の受付が失敗・期限切れ・確認待ち）。次に取得する期間を決めるときに使います。",
    tool: {
      name: "get_affiliate_collection_status",
      title: "Get affiliate report collection status",
    },
    target: { type: "affiliate-report" },
  }),
  "affiliateReport.preview": operation<AffiliatePreviewResultDto>()({
    kind: "read",
    surface: "admin-only",
    input: v.object({ uploadId }),
    description: "受け取ったレポートの内容を、手動の取り込みと同じ検証で見本つきで返します。",
    target,
  }),
  "affiliateReport.commit": operation<AffiliateReportDto>()({
    kind: "write",
    surface: "admin-only",
    input: v.object({ uploadId, sha256 }),
    description:
      "内容を確認したレポートを分析に取り込みます。sha256 は確認したファイルのもの。二重には取り込みません。",
    target,
  }),
};
