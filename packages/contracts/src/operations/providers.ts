import {
  affiliatePolicyLine,
  affiliateProviderInputSchema,
  type AffiliateProvider,
} from "../affiliate-providers.js";
import type { SitePublicationStatus } from "../publication.js";
import { v } from "../validation.js";
import type { AffiliateStatusResultDto } from "./analytics.js";
import { operation } from "./spec.js";

const target = { type: "affiliate_provider" } as const;

/** What the analytics platform says after it was sent the registry. */
export interface AffiliateRegistryPushDto {
  readonly state: "accepted" | "failed" | "unconfigured";
  readonly message: string;
}
export interface AffiliatePolicyStateDto {
  readonly path: string;
  /** The published policy carries the marker the build fills in. */
  readonly linked: boolean;
  /** The saved draft carries it. */
  readonly draftLinked: boolean;
  readonly changedAt: string | null;
}
export interface AffiliateRegistryDto {
  readonly registryRevision: number;
  readonly providers: readonly AffiliateProvider[];
  readonly policy: AffiliatePolicyStateDto;
  readonly publication: SitePublicationStatus | null;
}
export interface AffiliateSyncCheckDto {
  readonly key: "policy" | "analytics" | "adapters";
  /** ok: matches. waiting: on its way. problem: needs a hand. unknown: could not be asked. */
  readonly state: "ok" | "waiting" | "problem" | "unknown";
  readonly message: string;
}
export interface AffiliateRegistryStatusDto extends AffiliateRegistryDto {
  readonly checks: readonly AffiliateSyncCheckDto[];
}

/**
 * Whether everything that copies the registry agrees with it. The admin and
 * the Operator MCP show this one answer. `platform` is null when the
 * analytics platform could not be asked.
 */
export function affiliateSyncChecks(
  registry: AffiliateRegistryDto,
  platform: Pick<AffiliateStatusResultDto, "providers" | "registry"> | null,
): AffiliateSyncCheckDto[] {
  const { policy, publication, providers, registryRevision } = registry;
  const checks: AffiliateSyncCheckDto[] = [];
  const listed = providers.filter((p) => affiliatePolicyLine(p)).map((p) => p.name);
  if (!policy.linked)
    checks.push({
      key: "policy",
      state: "problem",
      message: policy.draftLinked
        ? "ポリシーの下書きは台帳につながっています。公開すると一覧が自動になります"
        : "公開中のポリシーは手書きの一覧のままです。本文の一覧を {{affiliate-providers}} の1行に置き換えて公開してください",
    });
  else if (publication?.state === "failed")
    checks.push({
      key: "policy",
      state: "problem",
      message: "サイトの再生成に失敗しています。公開中のポリシーは前の内容のままです",
    });
  else if (
    publication &&
    (publication.state !== "deployed" ||
      (policy.changedAt !== null && (publication.deployedAt ?? "") < policy.changedAt))
  )
    checks.push({ key: "policy", state: "waiting", message: "ポリシーをサイトに反映しています" });
  else
    checks.push({
      key: "policy",
      state: publication ? "ok" : "unknown",
      message: `ポリシーの掲載: ${listed.join("、") || "なし"}`,
    });

  if (!platform) {
    checks.push({
      key: "analytics",
      state: "unknown",
      message: "分析基盤に確認できませんでした。分析基盤は最後に受け取った設定で動き続けます",
    });
    return checks;
  }
  const synced = platform.registry;
  if (!synced || synced.mode === "off")
    checks.push({
      key: "analytics",
      state: "problem",
      message: "分析基盤はまだ台帳を使っていません（分析基盤側の設定で動いています）",
    });
  else if (synced.revision !== registryRevision)
    checks.push({
      key: "analytics",
      state: "problem",
      message: `分析基盤の台帳が古いままです（こちら ${registryRevision}・分析基盤 ${synced.revision ?? "未受信"}）。「分析基盤へ送る」でやり直せます。毎日の収集でも自動で合わせます`,
    });
  else if (synced.mode === "shadow")
    checks.push({
      key: "analytics",
      state: "waiting",
      message: `分析基盤は台帳を受け取り、比較だけしています（まだ使っていません）。${synced.differences.length ? `違い: ${synced.differences.join("、")}` : "違いはありません"}`,
    });
  else checks.push({ key: "analytics", state: "ok", message: "分析基盤と一致しています" });

  const known = new Map(platform.providers.map((p) => [p.id, p]));
  const waiting = providers.filter(
    (p) =>
      p.status !== "draft" &&
      p.collectionMode !== "disabled" &&
      (known.get(p.id)?.state ?? "unsupported") === "unsupported",
  );
  checks.push(
    waiting.length
      ? {
          key: "adapters",
          state: "problem",
          message: `実績の取り込みがまだできない提携先: ${waiting.map((p) => p.name).join("、")}`,
        }
      : { key: "adapters", state: "ok", message: "すべての提携先の取り込み処理があります" },
  );
  return checks;
}

export const providerOperations = {
  "provider.list": operation<AffiliateRegistryDto>()({
    kind: "read",
    surface: "operator",
    input: v.object({}),
    description:
      "アフィリエイト提携先の台帳を返します（名前・提携の状態・ポリシー掲載・広告リンクの形・実績の取得方法・版）。案件・計測・ポリシー・分析基盤の提携先はすべてここから決まります。",
    tool: { name: "list_affiliate_providers", title: "List affiliate providers" },
    target,
  }),
  "provider.status": operation<AffiliateRegistryStatusDto>()({
    kind: "read",
    surface: "operator",
    input: v.object({}),
    description:
      "提携先の台帳と、アフィリエイトポリシー・分析基盤・取り込み処理が一致しているかを確認します。",
    tool: { name: "check_affiliate_providers", title: "Check affiliate provider sync" },
    target,
  }),
  "provider.save": operation<{
    readonly provider: AffiliateProvider;
    readonly changed: boolean;
    readonly publication: SitePublicationStatus | null;
    readonly analytics: AffiliateRegistryPushDto | null;
  }>()({
    kind: "write",
    surface: "operator",
    input: v.object({
      provider: affiliateProviderInputSchema,
      expectedRevision: v.describe(
        v.nullable(v.number({ integer: true, min: 1 })),
        "list_affiliate_providers で読んだ revision。新規登録は null",
      ),
    }),
    description:
      "アフィリエイト提携先を登録・変更します。ここだけで、案件の選択肢・広告リンクの判定・クリック計測・ポリシーの一覧・分析基盤の取り込み先に反映されます。ポリシーの一覧や提携の状態が変わるとサイトを公開版から再生成します（下書きは公開しません）。policyVisible と status は利用者の明示的な指示があるときだけ変えてください。案件や記事の公開承認は別の操作です。",
    tool: { name: "save_affiliate_provider", title: "Save affiliate provider" },
    target,
    publishes: true,
  }),
  "provider.sync": operation<AffiliateRegistryPushDto>()({
    kind: "write",
    surface: "operator",
    input: v.object({}),
    description:
      "提携先の台帳を分析基盤へ送り直します（保存時の送信に失敗したとき）。同じ内容を何度送っても変わりません。",
    tool: { name: "sync_affiliate_providers", title: "Sync affiliate providers" },
    target,
  }),
};
