import { useState } from "react";
import type {
  ExperimentComparisonDto,
  ExperimentDeviceReviewDto,
  ExperimentRecommendationDto,
  ExperimentReportResultDto,
} from "@tomokichi/contracts";
import { useOp } from "../../data/hooks";
import type { Tone } from "../../lib/article-state";
import { Badge, Empty, Loaded, Panel, Select } from "../../ui/parts";

const DEVICES: Record<string, string> = {
  mobile: "スマホ",
  desktop: "PC",
  tablet: "タブレット",
  all: "全端末",
};
const RECOMMENDATIONS: Record<ExperimentRecommendationDto, [string, Tone]> = {
  adopt_b: ["B を採用できる", "ok"],
  keep_a: ["A のままが良い", "danger"],
  continue: ["継続", "neutral"],
  owner_review: ["判定予定日を過ぎた・要判断", "warn"],
  check_assignment: ["割り当ての偏り・要確認", "danger"],
  decided: ["判断済み", "neutral"],
  not_targeted: ["対象外", "neutral"],
};
const STATUS: Record<string, string> = {
  not_started: "未開始",
  running: "実施中",
  ended: "終了",
};
const NON_INFERIORITY: Record<ExperimentComparisonDto["nonInferiority"], [string, Tone]> = {
  non_inferior: ["悪化なし", "ok"],
  inferior: ["悪化", "danger"],
  inconclusive: ["未確定", "warn"],
  not_set: ["—", "neutral"],
};
const ROLES: Record<ExperimentComparisonDto["role"], string> = {
  primary: "主要",
  guardrail: "ガードレール",
  diagnostic: "診断",
};
const WINDOWS: Record<string, string> = {
  cumulative: "開始からの累計（正式な判定）",
  current_week: "当週（傾向）",
  previous_week: "前週（傾向）",
  before_start: "開始前（参考）",
  after_decision: "判断後（参考）",
};

/** A value in the metric's own unit: rates as %, yen with ¥, the rest as numbers. */
function value(c: ExperimentComparisonDto, v: number | null | undefined, signed = false) {
  if (v === null || v === undefined) return "—";
  const sign = signed && v > 0 ? "+" : "";
  if (c.unit === "rate") return `${sign}${(v * 100).toFixed(signed ? 2 : 1)}${signed ? "pt" : "%"}`;
  if (c.unit === "jpy_per_1000_views")
    return `${sign}¥${v.toLocaleString("ja-JP", { maximumFractionDigits: 1 })}`;
  return `${sign}${v.toLocaleString("ja-JP", { maximumFractionDigits: 2 })}`;
}
const interval = (c: ExperimentComparisonDto, ci: readonly [number, number] | null) =>
  ci ? `${value(c, ci[0], true)} 〜 ${value(c, ci[1], true)}` : "—";
const percent = (v: number | null | undefined) =>
  v === null || v === undefined ? "—" : `${v > 0 ? "+" : ""}${(v * 100).toFixed(1)}%`;
const count = (v: number) => v.toLocaleString("ja-JP", { maximumFractionDigits: 0 });

/**
 * The experiments as Tomokichi Analytics judges them: over the whole run, per
 * device. The platform only recommends; the owner changes ads on the ads page.
 */
export function Experiments() {
  const list = useOp("analytics.experiments");
  const [picked, setPicked] = useState("");
  return (
    <Loaded resource={list} lines={4}>
      {(r) => {
        if (r.items.length === 0) return <Empty>設定された実験はありません。</Empty>;
        const id =
          picked ||
          r.items.find((x) => x.status === "running")?.experimentId ||
          r.items[0]!.experimentId;
        return (
          <>
            <Select
              label="実験"
              value={id}
              options={r.items.map((x) => ({
                value: x.experimentId,
                label: `${x.experimentId}（${STATUS[x.status] ?? x.status}）`,
              }))}
              onChange={setPicked}
            />
            <ExperimentReport key={id} id={id} />
          </>
        );
      }}
    </Loaded>
  );
}

function ExperimentReport({ id }: { id: string }) {
  const report = useOp("analytics.experiment", { experimentId: id });
  return (
    <Loaded resource={report} lines={8}>
      {(r) => (
        <>
          <Summary r={r} />
          {r.devices.map((d) => (
            <DevicePanel key={d.device} d={d} r={r} />
          ))}
          <Windows r={r} />
          {r.dataQuality.length + r.caveats.length > 0 && (
            <Panel title="データ品質と読み方">
              <ul>
                {r.dataQuality.map((q) => (
                  <li key={`${q.kind}:${q.subject}:${q.message}`}>
                    <Badge tone={q.severity === "info" ? "neutral" : "warn"}>{q.subject}</Badge>{" "}
                    {q.message}
                  </li>
                ))}
                {r.caveats.map((c) => (
                  <li key={c} className="muted">
                    {c}
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </>
      )}
    </Loaded>
  );
}

function Summary({ r }: { r: ExperimentReportResultDto }) {
  const variants = r.variants.map(
    (v) => `${v.id}：${v.label}（${Math.round(v.allocation * 100)}%）`,
  );
  return (
    <Panel title={r.experimentId} hint={r.description}>
      {r.hypothesis && <p>仮説：{r.hypothesis}</p>}
      <p className="muted">
        {STATUS[r.status] ?? r.status}・開始 {r.startedAt ?? "未計測"}
        {r.startedAtSource === "first_measured_day" ? "（最初の計測日）" : ""}・判定予定{" "}
        {r.plannedReviewAt ?? "未設定"}
        {r.reviewDue ? "（過ぎています）" : ""}・{r.asOf} まで
      </p>
      <p className="muted">
        {variants.join(" ／ ")}・割り当て {r.assignmentUnit === "session" ? "訪問ごと" : "表示ごと"}
        ・対象 {r.targetDevices.map((d) => DEVICES[d] ?? d).join("・") || "全端末"}・最低{" "}
        {count(r.minimumSampleSize)}表示/群・{r.minimumDuration}日
      </p>
      {r.decisionHistory.length > 0 && (
        <ul>
          {r.decisionHistory.map((d) => (
            <li key={`${d.date}${d.devices.join()}`}>
              {d.date} {d.devices.map((x) => DEVICES[x] ?? x).join("・")}：{d.decision}
              {d.variant ? `（${d.variant}）` : ""}
              {d.note ? ` — ${d.note}` : ""}
            </li>
          ))}
        </ul>
      )}
      <p className="muted">推奨だけを表示しています。広告の変更は広告の画面で行います。</p>
    </Panel>
  );
}

function DevicePanel({ d, r }: { d: ExperimentDeviceReviewDto; r: ExperimentReportResultDto }) {
  const [label, tone] = RECOMMENDATIONS[d.recommendation];
  const decided = d.recommendation === "decided" || d.recommendation === "not_targeted";
  return (
    <Panel
      title={`${DEVICES[d.device] ?? d.device}：${label}`}
      collapsible={decided}
      actions={<Badge tone={tone}>{label}</Badge>}
    >
      <p className="muted">
        A {count(d.viewsA)}表示・{d.daysA}日 ／ B {count(d.viewsB)}表示・{d.daysB}日
        {d.srm
          ? `・B の割合 ${(d.srm.observedShareB * 100).toFixed(1)}%（期待 ${(d.srm.expectedShareB * 100).toFixed(0)}%${d.srm.mismatch ? "・偏りあり" : ""}）`
          : ""}
        {d.daysToDecide !== undefined ? `・判定まで約${Math.ceil(d.daysToDecide)}日` : ""}
      </p>
      {d.reasons.length > 0 && (
        <ul>
          {d.reasons.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      )}
      <Comparisons rows={d.comparisons} />
      {r.status === "not_started" && <Empty>まだ計測された日がありません。</Empty>}
    </Panel>
  );
}

function Comparisons({ rows }: { rows: readonly ExperimentComparisonDto[] }) {
  if (rows.length === 0) return null;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>指標</th>
            <th className="num">A</th>
            <th className="num">B</th>
            <th className="num">差（B−A）</th>
            <th className="num">95%区間</th>
            <th className="num">相対差</th>
            <th className="num">p値</th>
            <th>非劣性</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => {
            const [ni, niTone] = NON_INFERIORITY[c.nonInferiority];
            return (
              <tr key={c.metric}>
                <td>
                  {c.label}
                  <br />
                  <small className="muted">
                    {ROLES[c.role]}
                    {c.basis === "page_views_unclustered" ? "・表示単位" : ""}
                    {c.basis === "not_measured" ? "・未計測" : ""}
                    {c.minimumDetectableEffect != null
                      ? `・検出できる差 ${value(c, c.minimumDetectableEffect)}`
                      : ""}
                    {c.nonInferiorityMargin != null
                      ? `・許容 ${value(c, -c.nonInferiorityMargin * c.direction, true)}`
                      : ""}
                  </small>
                </td>
                <td className="num">{value(c, c.a)}</td>
                <td className="num">{value(c, c.b)}</td>
                <td className="num">{value(c, c.absoluteDifference, true)}</td>
                <td className="num">{interval(c, c.ci95)}</td>
                <td className="num">{percent(c.relativeDifference)}</td>
                <td className="num">{c.pValue == null ? "—" : c.pValue.toFixed(3)}</td>
                <td>{c.role === "guardrail" ? <Badge tone={niTone}>{ni}</Badge> : "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Every window but the cumulative one (the device panels show it). */
function Windows({ r }: { r: ExperimentReportResultDto }) {
  const others = r.windows.filter((w) => w.name !== "cumulative" && !w.empty);
  if (others.length === 0) return null;
  return (
    <Panel title="期間ごと（判定には使わない）" collapsible>
      {others.map((w) => (
        <div key={w.name}>
          <h3>
            {WINDOWS[w.name] ?? w.name}
            <small className="muted">
              {w.range.start}〜{w.range.end}
            </small>
          </h3>
          {w.note && <p className="muted">{w.note}</p>}
          {w.devices.map((d) => (
            <div key={d.device}>
              <p className="muted">
                {DEVICES[d.device] ?? d.device}：A {count(d.viewsA)}・B {count(d.viewsB)}表示
              </p>
              <Comparisons rows={d.comparisons.filter((c) => c.role !== "diagnostic")} />
            </div>
          ))}
        </div>
      ))}
    </Panel>
  );
}
