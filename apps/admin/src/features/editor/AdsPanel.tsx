import { adLayoutOf, bodyAdFits, type ArticleDetailDto } from "@tomokichi/contracts";
import { op } from "../../data/client";
import { useAction } from "../../data/hooks";
import { href } from "../../app/router";
import { previewAdBody, type AdPreview } from "../../lib/ad-preview";
import { Badge, Button, Panel } from "../../ui/parts";
import { AffiliatePlacements } from "./AffiliatePlacements";

const touches = ["ads", "article"];

/**
 * One press: saves unsaved edits, then brings the ads of the current version
 * (draft or live) to the standard layout so the publish check accepts them.
 */
export function FixAdsButton({
  article,
  unsaved,
  onSaveFirst,
  kind = "secondary",
}: {
  article: ArticleDetailDto;
  unsaved: boolean;
  onSaveFirst: () => Promise<boolean>;
  kind?: "primary" | "secondary" | "quiet";
}) {
  const { busy, run } = useAction();
  return (
    <Button
      kind={kind}
      busy={busy === "fix"}
      onClick={() =>
        void (async () => {
          if (unsaved && !(await onSaveFirst())) return;
          await run(
            "fix",
            async () => {
              const result = await op("ads.setLayout", {
                articleId: article.id,
                layout: "standard",
              });
              return result;
            },
            {
              done: "広告を公開ルールに合わせて下書き保存しました。そのまま公開できます",
              touches,
            },
          );
        })()
      }
    >
      広告を整える
    </Button>
  );
}

export function AdsPanel({
  article,
  preview,
  body,
  dirty,
  onSaveFirst,
}: {
  article: ArticleDetailDto;
  preview: AdPreview | null;
  body: string;
  dirty: boolean;
  onSaveFirst: () => Promise<boolean>;
}) {
  const { busy, run } = useAction();
  if (!preview) return null;
  const enabled = adLayoutOf(preview.config) !== "none";
  const layout = !preview.siteAdsEnabled
    ? "サイト全体で広告オフ"
    : !enabled
      ? "広告なし"
      : previewAdBody(body, preview).markerKey
        ? "本文中＋末尾"
        : "末尾のみ";
  const misplaced = preview.config.placements.some(
    (p) =>
      p.position === "marker" &&
      p.status === "ready" &&
      (!body.includes(`{{monetization:${p.key}}}`) || !bodyAdFits(body, p.key)),
  );
  const toggle = async (next: "none" | "standard") => {
    if (dirty && !(await onSaveFirst())) return;
    await run("layout", () => op("ads.setLayout", { articleId: article.id, layout: next }), {
      done: "広告の変更を下書きに保存しました。「変更を公開」で反映します",
      touches,
    });
  };
  return (
    <Panel id="ads" title="広告" collapsible>
      <div className="inline">
        <span>この本文の配置</span>
        <Badge>{layout}</Badge>
        {misplaced && <Badge tone="warn">位置が公開ルールに合っていません</Badge>}
      </div>
      <p className="muted">
        本文中の広告は、配置できる段落があるときに表示します。「広告を整える」で公開ルールに合う位置へ直して下書き保存します（下書きのままでも使えます）。アンカー広告のテストは
        <a href={href.ads()}>収益化</a>で全記事共通の設定を使います。
      </p>
      <div className="inline">
        {enabled && (
          <FixAdsButton
            article={article}
            unsaved={dirty}
            onSaveFirst={onSaveFirst}
            kind={misplaced ? "primary" : "secondary"}
          />
        )}
        <Button
          kind={enabled ? "quiet" : "secondary"}
          busy={busy === "layout"}
          onClick={() => void toggle(enabled ? "none" : "standard")}
        >
          {enabled ? "この記事の広告を外す" : "広告を入れる"}
        </Button>
      </div>
      <AffiliatePlacements article={article} preview={preview} body={body} />
    </Panel>
  );
}
