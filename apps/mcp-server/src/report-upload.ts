import { AFFILIATE_MAX_FILE_BYTES, type AffiliateReportDto } from "@tomokichi/contracts";
import { escapeHtml } from "./analytics-auth.js";
import { OperationCallError, operationCaller } from "./tools.js";
import type { OperatorEnv } from "./operator-auth.js";

/**
 * An ordinary file form for one announced report, for a client that cannot put
 * a file into a tool call. The caller has already verified the owner's Access
 * login; the upload id says which announcement the file belongs to, and the
 * platform refuses one it did not issue, one that expired, or a second file.
 */
const page = (body: string, status = 200) =>
  new Response(
    `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>レポートの送信</title><style>body{font:17px/1.8 system-ui;max-width:640px;padding:32px 20px;margin:auto;color:#24313b;background:#fbfaf7}button{font:inherit;padding:10px 22px;border-radius:8px;border:1px solid #456;background:#23443b;color:white}code{overflow-wrap:anywhere}</style>${body}</html>`,
    {
      status,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "private, no-store",
        "referrer-policy": "same-origin",
        "x-robots-tag": "noindex, nofollow",
        "content-security-policy":
          "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      },
    },
  );

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

const what = (r: AffiliateReportDto) =>
  `<p>${escapeHtml(r.provider)} / ${escapeHtml(r.reportType)} / ${escapeHtml(r.periodStart)}〜${escapeHtml(r.periodEnd)}<br>受付: <code>${escapeHtml(r.uploadId)}</code></p>`;

export async function uploadPage(
  request: Request,
  env: OperatorEnv,
  subject: string,
  uploadId: string,
): Promise<Response> {
  const api = env.OPERATOR_API;
  if (!api) return new Response("Operator unavailable", { status: 503 });
  const call = operationCaller((req) => api.fetch(req), "https://api.tomokichidiary.com", {
    "x-request-id": crypto.randomUUID(),
    "x-operator-audit-context": JSON.stringify({
      actorType: "remote-operator",
      actorSubject: subject,
      clientName: "report upload page",
      clientTrust: "confirmed",
      operatorWrite: false,
      operatorIngest: true,
    }),
  });
  try {
    if (request.method === "GET") {
      const report = (await call("affiliateReport.status", { uploadId })) as AffiliateReportDto;
      if (report.status !== "awaiting_upload")
        return page(
          `<h1>この受付には送れません</h1>${what(report)}<p>状態: ${escapeHtml(report.status)}</p>`,
          409,
        );
      return page(
        `<h1>レポートの送信</h1>${what(report)}<form method="post" enctype="multipart/form-data"><p><label>ダウンロードした元ファイル（5MBまで）<br><input type="file" name="file" accept=".xlsx,.csv" required></label></p><button>送信</button></form>`,
      );
    }
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
    if (request.headers.get("origin") !== new URL(request.url).origin)
      return new Response("Invalid origin", { status: 403 });
    // Refused before the body is read; a body of unknown length is not a browser's form.
    const length = Number(request.headers.get("content-length") ?? NaN);
    if (!(length <= AFFILIATE_MAX_FILE_BYTES + 64 * 1024))
      return page("<h1>送信できません</h1><p>ファイルは5MBまでです。</p>", 413);
    const file: unknown = (await request.formData()).get("file");
    if (!(file instanceof File) || file.size === 0 || file.size > AFFILIATE_MAX_FILE_BYTES)
      return page("<h1>送信できません</h1><p>5MBまでのファイルを1つ選んでください。</p>", 400);
    const report = (await call("affiliateReport.upload", {
      uploadId,
      contentBase64: toBase64(await file.arrayBuffer()),
    })) as AffiliateReportDto;
    return page(
      `<h1>受け取りました</h1>${what(report)}<p>サイズ: ${report.receivedSize ?? 0} バイト<br>SHA-256: <code>${escapeHtml(report.sha256 ?? "")}</code></p><p>まだ検証も取り込みもしていません。続けて finalize_affiliate_report_upload を呼んでください。</p>`,
    );
  } catch (error) {
    if (!(error instanceof OperationCallError)) throw error;
    return page(`<h1>送信できませんでした</h1><p>${escapeHtml(error.message)}</p>`, 400);
  }
}
