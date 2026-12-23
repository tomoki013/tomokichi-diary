import {
  AFFILIATE_MAX_FILE_BYTES,
  type AffiliatePreviewResultDto,
  type AffiliateReportCollectionDto,
  type AffiliateReportDto,
} from "@tomokichi/contracts";
import type { Handlers } from "../scope.js";
import { backend } from "./analytics.js";
import { call } from "./analytics-remote.js";

type Names =
  | "affiliateReport.create"
  | "affiliateReport.upload"
  | "affiliateReport.finalize"
  | "affiliateReport.status"
  | "affiliateReport.collection"
  | "affiliateReport.preview"
  | "affiliateReport.commit";

/** The owner's upload page on the MCP Worker (apps/mcp-server/src/report-upload.ts). */
const UPLOAD_PAGE = "https://mcp.tomokichidiary.com/operator-connect";
const PATH = "affiliate/ingestions";
/** Checking and importing wait for BigQuery load jobs; the platform stops at 55 seconds. */
const SLOW = 58_000;

/** Received report files live on the analytics platform; this only forwards (docs/OPERATOR_MCP.md). */
export const affiliateReportHandlers: Handlers<Names> = {
  "affiliateReport.create": async (scope, input) => {
    const report = await call<AffiliateReportDto>(backend(scope), PATH, {
      method: "POST",
      body: input,
    });
    return {
      ...report,
      transfer: {
        methods: ["mcp", "browser"],
        tool: "upload_affiliate_report_file",
        uploadUrl: `${UPLOAD_PAGE}?upload=${report.uploadId}`,
        maxBytes: AFFILIATE_MAX_FILE_BYTES,
      },
    };
  },
  "affiliateReport.upload": (scope, { uploadId, contentBase64 }) =>
    call(backend(scope), `${PATH}/${uploadId}/file`, {
      method: "POST",
      // Only the upload page calls this without naming a tool.
      body: { contentBase64, transferMethod: scope.audit.mcpToolName ? "mcp" : "browser" },
    }),
  "affiliateReport.finalize": (scope, { uploadId, expectedSha256 }) =>
    call(backend(scope), `${PATH}/${uploadId}/finalize`, {
      method: "POST",
      body: { expectedSha256 },
      timeoutMs: SLOW,
    }),
  "affiliateReport.status": (scope, { uploadId }) => call(backend(scope), `${PATH}/${uploadId}`),
  "affiliateReport.collection": (scope, { provider }) =>
    call<AffiliateReportCollectionDto>(backend(scope), PATH, { query: { provider } }),
  "affiliateReport.preview": (scope, { uploadId }) =>
    call<AffiliatePreviewResultDto>(backend(scope), `${PATH}/${uploadId}/preview`),
  "affiliateReport.commit": (scope, { uploadId, sha256 }) =>
    call(backend(scope), `${PATH}/${uploadId}/commit`, {
      method: "POST",
      body: { sha256: sha256.toLowerCase() },
      timeoutMs: SLOW,
    }),
};
