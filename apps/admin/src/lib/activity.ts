import { operations, type ActivityItemDto } from "@tomokichi/contracts";
import type { Tone } from "./article-state";
import { formatDateTime } from "./labels";

/** Short names for what is done to an article most often; the rest come from the catalogue. */
const ACTION_LABELS: Record<string, string> = {
  "article.create": "作成",
  "article.saveDraft": "下書きを保存",
  "article.publish": "公開",
  "article.unpublish": "取り下げ",
  "article.archive": "アーカイブ",
  "article.schedule": "予約公開を設定",
  "article.setRelations": "分類を変更",
  "article.setExperienceTags": "体験タグを変更",
  "article.setMedia": "写真を変更",
  "note.create": "作成",
  "note.saveDraft": "下書きを保存",
  "note.publish": "公開",
  "note.unpublish": "取り下げ",
  "note.setDate": "投稿日を変更",
  "note.setRelatedArticles": "関連記事を変更",
  "knowledge.save": "旅の知識を保存",
  "knowledge.proposeFacts": "旅の知識の候補を追加",
  "knowledge.reviewFact": "旅の知識を確認",
  "ads.saveArticle": "広告の設定を保存",
  "ads.moveBodyAds": "本文の広告位置を調整",
  "publication.run": "サイト反映を実行",
  "site.publication.completed": "サイト反映が完了",
  "site.publication.failed": "サイト反映に失敗",
};

/** What an entry did, in a few words. */
export function describeAction(action: string): string {
  const known = ACTION_LABELS[action];
  if (known) return known;
  const spec = (operations as Record<string, { description: string } | undefined>)[action];
  // The first sentence of the catalogue's Japanese description, e.g. 「記事の下書きを保存します」.
  return spec ? (spec.description.split(/[。（(]/)[0] ?? action) : action;
}

export const SOURCE_LABELS: Record<string, string> = {
  admin: "管理画面",
  "remote-mcp": "MCP",
  "local-mcp": "ローカル MCP",
  system: "システム",
};

/** Who did it and from where: 「管理画面」「MCP · ChatGPT」. */
export function describeSource(item: ActivityItemDto): string {
  const source = SOURCE_LABELS[item.source] ?? item.source;
  return item.clientName && item.source !== "admin" ? `${source} · ${item.clientName}` : source;
}

/**
 * The outcome to show. A publish is "requested" until its site build lands;
 * the server attaches that build (`delivery`), so the entry reads as done,
 * failed or still on its way rather than requested forever.
 */
export function outcomeOf(item: ActivityItemDto): { label: string; tone: Tone; detail?: string } {
  if (item.result === "requested" && item.delivery) {
    const { state, at, error } = item.delivery;
    if (state === "deployed")
      return { label: "サイト反映済み", tone: "ok", detail: at ? formatDateTime(at) : undefined };
    if (state === "failed")
      return { label: "サイト反映に失敗", tone: "danger", detail: error ?? undefined };
    return { label: "サイト反映待ち", tone: "accent" };
  }
  return (
    {
      succeeded: { label: "成功", tone: "ok" as const },
      requested: { label: "依頼済み", tone: "accent" as const },
      rejected: { label: "拒否", tone: "warn" as const },
      failed: { label: "失敗", tone: "danger" as const },
    }[item.result] ?? { label: item.result, tone: "neutral" as const }
  );
}
