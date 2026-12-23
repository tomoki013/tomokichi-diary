import { useState } from "react";
import {
  AFFILIATE_COLLECTION_MODES,
  AFFILIATE_PROVIDER_STATUSES,
  affiliateProviderKey,
  affiliateProviderProblems,
  affiliateProviderSettings,
  affiliateSyncChecks,
  type AffiliateProvider,
  type AffiliateProviderInput,
  type AffiliateProviderStatus,
  type AffiliateRegistryDto,
  type AffiliateStatusResultDto,
  type AffiliateSyncCheckDto,
} from "@tomokichi/contracts";
import { op } from "../../data/client";
import { useAction, useOp, useUnsavedWarning } from "../../data/hooks";
import type { Tone } from "../../lib/article-state";
import {
  Badge,
  Button,
  Check,
  Loaded,
  Panel,
  Select,
  TextArea,
  TextInput,
  confirmed,
} from "../../ui/parts";

const STATUS: Record<AffiliateProviderStatus, [string, Tone]> = {
  draft: ["準備中", "neutral"],
  active: ["提携中", "ok"],
  suspended: ["一時停止", "warn"],
  ended: ["終了", "neutral"],
};
const MODES = { disabled: "取得しない", file: "ファイル（手動）", api: "API（自動）" } as const;
const SHORT_MODES = { disabled: "なし", file: "手動", api: "自動" } as const;
const CHECKS: Record<AffiliateSyncCheckDto["key"], string> = {
  policy: "ポリシー",
  analytics: "分析基盤",
  adapters: "取り込み",
};
const CHECK_TONES: Record<AffiliateSyncCheckDto["state"], [string, Tone]> = {
  ok: ["一致", "ok"],
  waiting: ["反映中", "warn"],
  problem: ["要対応", "danger"],
  unknown: ["未確認", "neutral"],
};
const EMPTY: AffiliateProviderInput = {
  id: "",
  name: "",
  eventName: "",
  officialUrl: null,
  status: "draft",
  policyVisible: false,
  policyNote: "",
  links: [],
  collectionMode: "disabled",
  adapter: null,
  attributionStatus: "unknown",
};

/** The one place a partner is registered: offers, measurement, the policy and imports follow it. */
export function ProviderRegistry({ platform }: { platform: AffiliateStatusResultDto | null }) {
  const registry = useOp("provider.list");
  return (
    <Loaded resource={registry} lines={4}>
      {(data) => <Registry data={data} platform={platform} />}
    </Loaded>
  );
}

function Registry({
  data,
  platform,
}: {
  data: AffiliateRegistryDto;
  platform: AffiliateStatusResultDto | null;
}) {
  const { busy, run } = useAction();
  const [editing, setEditing] = useState<string | null>(null);
  const checks = affiliateSyncChecks(data, platform);
  const current = data.providers.find((p) => p.id === editing) ?? null;
  return (
    <Panel
      title="提携先"
      hint="ここに登録すると、案件・クリック計測・ポリシーの一覧・取り込み先に反映されます"
      actions={
        <Button kind="quiet" onClick={() => setEditing(editing === null ? "" : null)}>
          {editing === null ? "追加" : "閉じる"}
        </Button>
      }
    >
      <ul className="state-lines">
        {checks.map((check) => {
          const [label, tone] = CHECK_TONES[check.state];
          return (
            <li key={check.key}>
              <Badge tone={tone}>
                {CHECKS[check.key]}：{label}
              </Badge>{" "}
              {check.message}
            </li>
          );
        })}
      </ul>
      {checks.some((c) => c.key === "analytics" && c.state !== "ok") && (
        <Button
          busy={busy === "sync"}
          onClick={() =>
            void run(
              "sync",
              async () => {
                const result = await op("provider.sync");
                if (result.state !== "accepted") throw new Error(result.message);
              },
              { done: "分析基盤へ送りました", touches: ["analytics.affiliateStatus"] },
            )
          }
        >
          分析基盤へ送る
        </Button>
      )}
      {editing !== null && (editing === "" || current) ? (
        <ProviderForm
          key={`${editing}:${current?.revision ?? 0}`}
          saved={current}
          others={data.providers}
          onDone={() => setEditing(null)}
        />
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>提携先</th>
                <th>提携</th>
                <th>ポリシー</th>
                <th>実績</th>
                <th aria-label="操作" />
              </tr>
            </thead>
            <tbody>
              {data.providers.map((p) => (
                <tr key={p.id}>
                  <td>
                    {p.name}
                    <br />
                    <span className="muted">{p.id}</span>
                  </td>
                  <td>
                    <Badge tone={STATUS[p.status][1]}>{STATUS[p.status][0]}</Badge>
                  </td>
                  <td>{p.policyVisible ? "載せる" : "載せない"}</td>
                  <td>{SHORT_MODES[p.collectionMode]}</td>
                  <td>
                    <Button kind="quiet" onClick={() => setEditing(p.id)}>
                      編集
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

function ProviderForm({
  saved,
  others,
  onDone,
}: {
  saved: AffiliateProvider | null;
  others: readonly AffiliateProvider[];
  onDone: () => void;
}) {
  const { busy, run } = useAction();
  const initial = saved ? affiliateProviderSettings(saved) : EMPTY;
  const [form, setForm] = useState(initial);
  const [links, setLinks] = useState(initial.links.join("\n"));
  const set = (change: Partial<AffiliateProviderInput>) => setForm((f) => ({ ...f, ...change }));
  const provider: AffiliateProviderInput = {
    ...form,
    links: links
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean),
  };
  const dirty = JSON.stringify(provider) !== JSON.stringify(initial);
  useUnsavedWarning(dirty);
  const problems = provider.id ? affiliateProviderProblems(provider, others, saved) : [];
  const leavesSite = saved?.status === "active" && provider.status !== "active";
  const listed = provider.status === "active" && provider.policyVisible;
  const wasListed = saved?.status === "active" && saved.policyVisible;

  return (
    <>
      <div className="inline">
        <TextInput
          label="名前"
          value={form.name}
          max={60}
          onChange={(name) =>
            set(
              saved
                ? { name }
                : {
                    name,
                    id: affiliateProviderKey(name),
                    eventName: /^[\x20-\x7e]+$/.test(name) ? name : affiliateProviderKey(name),
                  },
            )
          }
        />
        {!saved && (
          <>
            <TextInput
              label="識別子（登録後は変えられません）"
              value={form.id}
              max={40}
              onChange={(id) => set({ id })}
            />
            <TextInput
              label="計測用の名前（登録後は変えられません）"
              value={form.eventName}
              max={60}
              onChange={(eventName) => set({ eventName })}
            />
          </>
        )}
        <Select
          label="提携の状態"
          value={form.status}
          options={AFFILIATE_PROVIDER_STATUSES.filter(
            (s) => s !== "draft" || !saved || saved.status === "draft",
          ).map((value) => ({ value, label: STATUS[value][0] }))}
          onChange={(status) => set({ status })}
        />
        <Select
          label="実績の取得"
          value={form.collectionMode}
          options={AFFILIATE_COLLECTION_MODES.map((value) => ({ value, label: MODES[value] }))}
          onChange={(collectionMode) => set({ collectionMode })}
        />
        <TextInput
          label="取り込み処理の名前（無ければ空）"
          value={form.adapter ?? ""}
          max={40}
          onChange={(adapter) => set({ adapter: adapter.trim() || null })}
        />
        <TextInput
          label="公式サイト"
          value={form.officialUrl ?? ""}
          max={300}
          onChange={(url) => set({ officialUrl: url.trim() || null })}
        />
      </div>
      <TextArea
        label="広告リンクの形（1行に1つ）"
        value={links}
        rows={3}
        hint="例：www.klook.com/* aid=149879　{id} は英数字、{n} は数字、末尾の * はそれ以降すべて。どれかに合うリンクだけ広告として公開できます"
        onChange={setLinks}
      />
      <Check
        label="提携条件を確認し、ポリシーの一覧に載せる"
        checked={form.policyVisible}
        onChange={(policyVisible) => set({ policyVisible })}
      />
      {form.policyVisible && (
        <TextInput
          label="ポリシーに添える一文（契約で必要なときだけ）"
          value={form.policyNote}
          max={200}
          onChange={(policyNote) => set({ policyNote })}
        />
      )}
      <Check
        label="レポートに記事の計測IDが返ることを実物で確認した"
        checked={form.attributionStatus === "verified"}
        onChange={(on) => set({ attributionStatus: on ? "verified" : "unknown" })}
      />
      {dirty && problems.length > 0 && (
        <ul className="error-box">
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      )}
      <div className="inline">
        <Button
          kind="primary"
          busy={busy === "save"}
          disabled={!dirty || !provider.id || !provider.name || problems.length > 0}
          onClick={() => {
            if (
              leavesSite &&
              !confirmed(
                `${provider.name} の広告リンクが公開サイトから消えます（過去の実績は残ります）。続けますか？`,
              )
            )
              return;
            if (
              listed !== wasListed &&
              !confirmed(
                listed
                  ? `アフィリエイトポリシーに ${provider.name} を載せます。よろしいですか？`
                  : `アフィリエイトポリシーから ${provider.name} を外します。よろしいですか？`,
              )
            )
              return;
            void run(
              "save",
              () => op("provider.save", { provider, expectedRevision: saved?.revision ?? null }),
              {
                done: "提携先を保存しました",
                touches: ["provider", "ads", "analytics.affiliateStatus", "publication", "home"],
              },
            ).then((result) => result && onDone());
          }}
        >
          保存
        </Button>
        <Button kind="quiet" onClick={onDone}>
          やめる
        </Button>
      </div>
    </>
  );
}
