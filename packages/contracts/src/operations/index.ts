import { affiliateReportOperations } from "./affiliate-reports.js";
import { analyticsOperations } from "./analytics.js";
import { articleOperations } from "./articles.js";
import { curationOperations } from "./curation.js";
import { inquiryOperations } from "./inquiry.js";
import { knowledgeOperations } from "./knowledge.js";
import { mediaOperations } from "./media.js";
import { monetizationOperations } from "./monetization.js";
import { noteOperations } from "./notes.js";
import { providerOperations } from "./providers.js";
import { siteOperations } from "./site.js";
import type { OperationSpec } from "./spec.js";

export * from "./spec.js";
export * from "./articles.js";
export * from "./notes.js";
export * from "./curation.js";
export * from "./media.js";
export * from "./monetization.js";
export * from "./providers.js";
export * from "./knowledge.js";
export * from "./site.js";
export * from "./analytics.js";
export * from "./affiliate-reports.js";
export * from "./inquiry.js";

/** Every operation there is. The API, the admin and the MCP servers all read this. */
export const operations = {
  ...siteOperations,
  ...articleOperations,
  ...noteOperations,
  ...curationOperations,
  ...mediaOperations,
  ...monetizationOperations,
  ...providerOperations,
  ...knowledgeOperations,
  ...analyticsOperations,
  ...affiliateReportOperations,
  ...inquiryOperations,
};

export type OperationName = keyof typeof operations;
type SpecOf<N extends OperationName> = (typeof operations)[N];

/** What a caller sends. */
export type OperationInput<N extends OperationName> =
  SpecOf<N> extends OperationSpec<unknown, unknown, infer In> ? In : never;
/** What the handler receives, after validation and defaults. */
export type OperationParsed<N extends OperationName> =
  SpecOf<N> extends OperationSpec<infer Parsed, unknown, unknown> ? Parsed : never;
export type OperationOutput<N extends OperationName> =
  SpecOf<N> extends OperationSpec<unknown, infer Output, unknown> ? Output : never;

export const operationNames = Object.keys(operations) as OperationName[];

export function findOperation(name: string): OperationSpec | null {
  return Object.hasOwn(operations, name)
    ? (operations[name as OperationName] as unknown as OperationSpec)
    : null;
}

/**
 * The only operations the MCP servers may not have, and why. A test fails if
 * any other operation is `admin-only`, so "the MCP can do what the admin can"
 * is a property of the code, not a habit.
 */
export const ADMIN_ONLY_OPERATIONS: Readonly<Record<string, string>> = {
  "inquiry.*":
    "問い合わせの返信・状態の変更・メモ・署名と、MCP への閲覧の許可は管理画面だけ。MCP に出すのは返信テンプレートの一覧・作成・更新と、本人が許可したときの問い合わせの閲覧（一覧・1件）",
  "connection.revoke": "MCP 接続の失効は管理画面だけ",
  "knowledge.reviewFact": "事実の確認は管理画面の本人だけ",
  "analytics.affiliatePreview": "アフィリエイトのファイル検証は取り込みの一部なので管理画面だけ",
  "analytics.affiliateImport":
    "アフィリエイトの取り込みは管理画面だけ。MCP は取り込み・設定・認証情報に触れない",
  "affiliateReport.preview": "受け取ったレポートの明細（予約番号を含む）を見るのは管理画面だけ",
  "affiliateReport.commit":
    "受け取ったレポートを分析に入れる確定は管理画面の本人だけ。MCP は受付と状態の確認まで",
};
