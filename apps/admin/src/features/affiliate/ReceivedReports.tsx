import { useState } from "react";
import type {
  AffiliatePreviewResultDto,
  AffiliateReportCollectionDto,
  AffiliateReportDto,
  AffiliateReportStatus,
  AffiliateReportType,
} from "@tomokichi/contracts";
import { op } from "../../data/client";
import { useAction, useOp } from "../../data/hooks";
import { formatDateTime } from "../../lib/labels";
import type { Tone } from "../../lib/article-state";
import { Badge, Button, Empty, Loaded, Panel, confirmed } from "../../ui/parts";
import { Preview } from "./AffiliateImport";

const STATUSES: Record<AffiliateReportStatus, [string, Tone]> = {
  awaiting_upload: ["ファイル待ち", "neutral"],
  uploaded: ["受信済み・未検証", "neutral"],
  validating: ["検証中", "neutral"],
  preview_ready: ["確定待ち", "warn"],
  needs_review: ["要確認", "warn"],
  committing: ["取り込み中", "neutral"],
  succeeded: ["取り込み済み", "ok"],
  failed: ["失敗", "danger"],
  expired: ["期限切れ", "neutral"],
};
const STATES: Record<AffiliateReportCollectionDto["reports"][number]["state"], [string, Tone]> = {
  never: ["未取得", "neutral"],
  ok: ["取得できています", "ok"],
  stale: ["データが古い", "warn"],
  attention: ["要確認", "warn"],
};
const TYPES: Record<AffiliateReportType, string> = {
  booking: "予約",
  departure: "宿泊完了",
  commission: "報酬",
  ticket: "チケット",
  monthly: "月次",
};
const SUPPORT = { import: "", preview: "・形式未確認（確認だけ）", store: "・原本の保管だけ" };
/** Files the platform refuses to import whatever the owner says. */
const BLOCKED = ["REPORT_TYPE_UNSUPPORTED", "FORMAT_UNVERIFIED", "ADJUSTMENT_LINES"];

const has = (r: AffiliateReportDto, codes: readonly string[]) =>
  r.reasons.some((x) => codes.includes(x.code));
/** Whether its rows can be shown. A failed import may be tried again. */
const readable = (r: AffiliateReportDto) =>
  !has(r, ["REPORT_TYPE_UNSUPPORTED"]) &&
  (r.status === "preview_ready" ||
    r.status === "needs_review" ||
    (r.status === "failed" && Boolean(r.importId)));

/**
 * Report files handed over through the Operator MCP. Checking them is
 * automatic; putting them into the analytics is the owner's button here.
 */
export function ReceivedReports() {
  const list = useOp("affiliateReport.collection", {});
  return (
    <Panel
      title="受け取ったレポート"
      hint="MCP から届いたファイル。Trip.com は検証を通れば自動で取り込み、確認が要るものだけ残ります"
    >
      <Loaded resource={list} lines={3}>
        {(data) => (
          <>
            <ul className="state-lines">
              {data.reports.map((r) => {
                const [label, tone] = STATES[r.state];
                return (
                  <li key={`${r.provider}/${r.reportType}`}>
                    {r.provider} {TYPES[r.reportType]} <Badge tone={tone}>{label}</Badge>{" "}
                    {r.coveredThrough ? `${r.coveredThrough} まで取得済み` : "取得済みの期間なし"}
                    {r.support && SUPPORT[r.support]}
                    {r.missing.length > 0 &&
                      `・未取得 ${r.missing.map((m) => `${m.start}〜${m.end}`).join("、")}`}
                  </li>
                );
              })}
            </ul>
            {data.recent.length === 0 ? (
              <Empty>届いたレポートはありません。</Empty>
            ) : (
              data.recent.map((r) => <Report key={r.uploadId} report={r} />)
            )}
          </>
        )}
      </Loaded>
    </Panel>
  );
}

function Report({ report }: { report: AffiliateReportDto }) {
  const { busy, run } = useAction();
  const [preview, setPreview] = useState<AffiliatePreviewResultDto | null>(null);
  const [label, tone] = STATUSES[report.status];
  return (
    <div>
      <p>
        <Badge tone={tone}>{label}</Badge> {report.provider} {TYPES[report.reportType]}{" "}
        {report.periodStart}〜{report.periodEnd}
        {report.records != null && `・${report.records}件`}{" "}
        <span className="muted">
          {formatDateTime(report.createdAt)}・{report.fileName}
          {report.sha256 && !report.hashVerified && "・送信元とのハッシュ照合なし"}
          {report.duplicateOf && "・取り込み済みの同じファイル"}
        </span>
      </p>
      {report.reasons.map((r) => (
        <p key={r.code} className="muted">
          ⚠ {r.message}
        </p>
      ))}
      {readable(report) && (
        <div className="inline">
          <Button
            busy={busy === "preview"}
            onClick={() =>
              void run("preview", () =>
                op("affiliateReport.preview", { uploadId: report.uploadId }),
              ).then((result) => result && setPreview(result))
            }
          >
            内容を確認
          </Button>
          <Button
            kind="primary"
            disabled={!preview || Boolean(preview.importBlocked) || has(report, BLOCKED)}
            busy={busy === "commit"}
            onClick={() => {
              if (!preview) return;
              if (
                report.status === "needs_review" &&
                !confirmed("確認が必要な点があります。このまま取り込みますか？")
              )
                return;
              void run(
                "commit",
                () =>
                  op("affiliateReport.commit", {
                    uploadId: report.uploadId,
                    sha256: preview.fileSha256,
                  }),
                {
                  // The answer says whether it was stored; the refreshed list shows why not.
                  done: "取り込みを実行しました。結果は一覧の状態で確認してください",
                  touches: [
                    "affiliateReport.collection",
                    "analytics.affiliateStatus",
                    "analytics.dashboard",
                  ],
                },
              ).then((result) => result && setPreview(null));
            }}
          >
            取り込む
          </Button>
        </div>
      )}
      {preview && <Preview data={preview} />}
    </div>
  );
}
