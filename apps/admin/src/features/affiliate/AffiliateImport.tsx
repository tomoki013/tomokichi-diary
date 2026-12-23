import { useState } from "react";
import {
  AFFILIATE_MAX_FILE_BYTES,
  type AffiliatePreviewResultDto,
  type AffiliateProviderDto,
  type AffiliateStatusResultDto,
} from "@tomokichi/contracts";
import { op } from "../../data/client";
import { useAction, useOp, useTitle } from "../../data/hooks";
import { href } from "../../app/router";
import { formatDateTime } from "../../lib/labels";
import type { Tone } from "../../lib/article-state";
import { ProviderRegistry } from "./ProviderRegistry";
import { ReceivedReports } from "./ReceivedReports";
import {
  Badge,
  Button,
  Check,
  Empty,
  Loaded,
  Page,
  Panel,
  Select,
  TextInput,
  confirmed,
} from "../../ui/parts";

const STATES: Record<AffiliateProviderDto["state"], [string, Tone]> = {
  ok: ["取得できています", "ok"],
  error: ["エラー", "danger"],
  not_configured: ["未設定", "warn"],
  never: ["未取得", "neutral"],
  disabled: ["無効", "neutral"],
  unsupported: ["取り込み未対応", "warn"],
};
const BASES = [
  { value: "event", label: "予約日・成果発生日" },
  { value: "day", label: "日別集計（クリック・成果数）" },
  { value: "departure", label: "出発日・宿泊日" },
  { value: "payment", label: "支払日" },
  { value: "update", label: "更新日" },
] as const;
type Basis = (typeof BASES)[number]["value"];
const ORIGINS: Record<string, string> = { api: "API", file: "ファイル", fake: "テスト" };
const IMPORT_STATES: Record<string, [string, Tone]> = {
  succeeded: ["成功", "ok"],
  failed: ["失敗", "danger"],
  skipped: ["未設定のため省略", "warn"],
};
const money = (value: number | null | undefined, currency: string) =>
  value == null
    ? "—"
    : `${value.toLocaleString("ja-JP", { maximumFractionDigits: 2 })} ${currency}`;

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

/**
 * Affiliate providers: whether each one is collecting, what was imported, and
 * report files imported by hand. The data stays on the analytics platform;
 * nothing here is stored in D1 and no credential is ever shown.
 */
export function AffiliateImport() {
  useTitle("アフィリエイト");
  const status = useOp("analytics.affiliateStatus");
  return (
    <Page title="アフィリエイト" back={{ href: href.more(), label: "その他" }}>
      <ProviderRegistry platform={status.data ?? null} />
      <Loaded resource={status} lines={6}>
        {(data) =>
          !data.enabled ? (
            <Empty>このサイトではアフィリエイト連携が無効です。</Empty>
          ) : (
            <>
              <Providers data={data} />
              <ReceivedReports />
              <Upload data={data} />
              <History data={data} />
            </>
          )
        }
      </Loaded>
    </Page>
  );
}

function Providers({ data }: { data: AffiliateStatusResultDto }) {
  return (
    <Panel
      title="実績の取得状況"
      hint="直近28日。クリック数はサイト側（GA4）と Provider 側を別々に数えます"
    >
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Provider</th>
              <th>取得方法</th>
              <th>状態</th>
              <th>取得済み</th>
              <th>最終成功</th>
              <th>データの最終日</th>
              <th>エラー</th>
            </tr>
          </thead>
          <tbody>
            {data.providers.map((p) => {
              const [label, tone] = STATES[p.state] ?? [p.state, "neutral"];
              const c = p.coverage;
              return (
                <tr key={p.id}>
                  <td>
                    {p.label}
                    <br />
                    <span className="muted">{p.adapter}</span>
                  </td>
                  <td>{p.mode === "api" ? "API（自動）" : "ファイル（手動）"}</td>
                  <td>
                    <Badge tone={tone}>{label}</Badge>
                  </td>
                  <td>{c ? `${c.coveredDays}/${c.expectedDays}日` : "—"}</td>
                  <td>{formatDateTime(c?.lastSucceededAt ?? null)}</td>
                  <td>{c?.latestCoveredDate ?? "—"}</td>
                  <td>{c?.lastStatus === "succeeded" ? "" : (c?.lastError ?? "")}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {data.providers.map(
        (p) =>
          p.stateReason && (
            <p key={p.id} className="muted">
              {p.label}：{p.stateReason}
            </p>
          ),
      )}
      <p className="muted">
        API の Provider は毎日の収集で取り直します。抜けた期間は MCP の recollect_analytics
        で取り直せます。
      </p>
    </Panel>
  );
}

function Upload({ data }: { data: AffiliateStatusResultDto }) {
  const { busy, run } = useAction();
  const importable = data.providers.filter((p) => !p.disabled && p.fileAdapters.length > 0);
  const [picked, setProvider] = useState("");
  const current = importable.find((p) => p.id === picked) ?? importable[0];
  const provider = current?.id ?? "";
  const [adapter, setAdapter] = useState("");
  const [basis, setBasis] = useState<Basis>("event");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [complete, setComplete] = useState(false);
  const [file, setFile] = useState<{ name: string; content: string } | null>(null);
  const [fileError, setFileError] = useState("");
  const [preview, setPreview] = useState<AffiliatePreviewResultDto | null>(null);
  const adapters = current?.fileAdapters ?? [];
  const chosenAdapter = adapter && adapters.includes(adapter) ? adapter : (adapters[0] ?? "");
  const input = file
    ? {
        provider,
        adapter: chosenAdapter || undefined,
        fileName: file.name,
        contentBase64: file.content,
        basis,
        start: start || undefined,
        end: end || undefined,
        complete: complete && (basis === "event" || basis === "day"),
      }
    : null;
  const reset = () => setPreview(null);

  return (
    <Panel
      title="レポートファイルの取り込み"
      hint={`CSV または Excel（.xlsx）、${data.maxFileMB}MBまで`}
    >
      <div className="inline">
        <Select
          label="Provider"
          value={provider}
          options={importable.map((p) => ({
            value: p.id,
            label: p.state === "unsupported" ? `${p.label}（取り込み未対応・確認のみ）` : p.label,
          }))}
          onChange={(v) => {
            setProvider(v);
            setAdapter("");
            reset();
          }}
        />
        {adapters.length > 1 && (
          <Select
            label="形式"
            value={chosenAdapter}
            options={adapters.map((a) => ({ value: a, label: a }))}
            onChange={(v) => {
              setAdapter(v);
              reset();
            }}
          />
        )}
        <Select
          label="レポートの日付の基準"
          value={basis}
          options={BASES}
          onChange={(v) => {
            setBasis(v);
            reset();
          }}
        />
        <TextInput
          label="期間の開始（任意）"
          type="date"
          value={start}
          onChange={(v) => (setStart(v), reset())}
        />
        <TextInput
          label="期間の終了（任意）"
          type="date"
          value={end}
          onChange={(v) => (setEnd(v), reset())}
        />
      </div>
      {(basis === "event" || basis === "day") && (
        <Check
          label="この期間の全件を含むレポート（ファイルに無い記録は取り消された扱いにする）"
          checked={complete}
          onChange={(v) => {
            setComplete(v);
            reset();
          }}
        />
      )}
      <p>
        <input
          type="file"
          accept=".csv,.tsv,.txt,.xlsx"
          onChange={(event) => {
            reset();
            setFileError("");
            const chosen = event.target.files?.[0];
            if (!chosen) return setFile(null);
            if (chosen.size > AFFILIATE_MAX_FILE_BYTES) {
              setFile(null);
              return setFileError("ファイルが大きすぎます（5MBまで）");
            }
            void chosen
              .arrayBuffer()
              .then((buffer) => setFile({ name: chosen.name, content: toBase64(buffer) }));
          }}
        />
      </p>
      {fileError && <p className="error-box">{fileError}</p>}
      <div className="inline">
        <Button
          disabled={!input}
          busy={busy === "preview"}
          onClick={() =>
            input &&
            void run("preview", () => op("analytics.affiliatePreview", input)).then(
              (result) => result && setPreview(result),
            )
          }
        >
          検証して内容を確認
        </Button>
        <Button
          kind="primary"
          disabled={!input || !preview || Boolean(preview.importBlocked)}
          busy={busy === "import"}
          onClick={() => {
            if (!input || !preview) return;
            if (
              preview.sameFile &&
              !confirmed(
                "同じファイルは取り込み済みです。もう一度取り込みますか？（重複はしません）",
              )
            )
              return;
            if (
              input.complete &&
              !confirmed(
                "全件のレポートとして取り込みます。この期間でファイルに無い記録は取り消し扱いになります。続けますか？",
              )
            )
              return;
            void run("import", () => op("analytics.affiliateImport", input), {
              done: "取り込みました。再集計が終わると分析に反映されます",
              touches: ["analytics.affiliateStatus", "analytics.dashboard"],
            }).then((result) => {
              if (result) {
                setPreview(null);
                setFile(null);
              }
            });
          }}
        >
          取り込む
        </Button>
      </div>
      {preview && <Preview data={preview} />}
    </Panel>
  );
}

export function Preview({ data }: { data: AffiliatePreviewResultDto }) {
  const p = data.parsed;
  return (
    <>
      {data.importBlocked && <p className="error-box">{data.importBlocked}</p>}
      <p>
        {data.records}件（新規 {data.new}・変更 {data.changed}・変化なし {data.unchanged}）／期間{" "}
        {p.window.start}〜{p.window.end}（
        {p.window.basis === "commission"
          ? "報酬の対象月"
          : (BASES.find((b) => b.value === p.window.basis)?.label ?? p.window.basis)}
        {p.window.complete ? "・全件" : ""}）／形式 {p.format}
        {p.skippedRows > 0 ? `／読み飛ばした行 ${p.skippedRows}` : ""}
      </p>
      {data.sameFile && (
        <p className="muted">
          同じ内容のファイルを {formatDateTime(data.sameFile.importedAt)} に取り込み済みです。
        </p>
      )}
      {(p.warnings ?? []).map((w) => (
        <p key={w} className="muted">
          ⚠ {w}
        </p>
      ))}
      {(data.money ?? []).length > 0 && (
        <ul className="state-lines">
          {(data.money ?? []).map((m) => (
            <li key={m.currency}>
              {m.currency}：保留 {money(m.pendingReward, m.currency)}・確定{" "}
              {money(m.confirmedReward, m.currency)}・支払済 {money(m.paidReward, m.currency)}
            </li>
          ))}
        </ul>
      )}
      <p className="muted">
        使う列：
        {Object.entries(p.columns ?? {})
          .map(([field, header]) => `${field}=${header}`)
          .join("、")}
        {(p.ignoredColumns ?? []).length > 0 &&
          `／保存しない列：${(p.ignoredColumns ?? []).join("、")}`}
      </p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>記録</th>
              <th>日付</th>
              <th>状態</th>
              <th className="num">報酬</th>
              <th>トラッキングID</th>
              <th>確定日</th>
              <th>差分</th>
            </tr>
          </thead>
          <tbody>
            {(data.sample ?? []).map((r) => (
              <tr key={r.recordId}>
                <td>{r.recordId}</td>
                <td>{r.date}</td>
                <td>
                  {r.status}
                  {r.statusRaw && r.statusRaw !== r.status ? `（${r.statusRaw}）` : ""}
                </td>
                <td className="num">{money(r.reward, r.currency)}</td>
                <td>{r.trackingId}</td>
                <td>{r.completeDate}</td>
                <td>{{ new: "新規", changed: "変更", unchanged: "—" }[r.change]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function History({ data }: { data: AffiliateStatusResultDto }) {
  const imports = data.imports ?? [];
  return (
    <Panel title="取り込み履歴" collapsible>
      {imports.length === 0 ? (
        <Empty>まだ取り込みはありません。</Empty>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>日時</th>
                <th>Provider</th>
                <th>方法</th>
                <th>状態</th>
                <th>期間</th>
                <th className="num">件数</th>
                <th>ファイル</th>
                <th>エラー</th>
              </tr>
            </thead>
            <tbody>
              {imports.map((i) => {
                const [label, tone] = IMPORT_STATES[i.status] ?? [i.status, "neutral"];
                return (
                  <tr key={i.importId}>
                    <td>{formatDateTime(i.importedAt)}</td>
                    <td>{i.provider}</td>
                    <td>{ORIGINS[i.origin] ?? i.origin}</td>
                    <td>
                      <Badge tone={tone}>{label}</Badge>
                    </td>
                    <td>
                      {i.windowStart ? `${i.windowStart}〜${i.windowEnd ?? ""}` : "—"}
                      {i.dateBasis ? `（${i.dateBasis}${i.complete ? "・全件" : ""}）` : ""}
                    </td>
                    <td className="num">{i.records}</td>
                    <td>{i.fileName ?? ""}</td>
                    <td>{i.error ?? ""}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
