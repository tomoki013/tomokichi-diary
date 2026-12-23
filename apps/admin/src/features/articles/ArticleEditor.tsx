import { useCallback, useMemo, useState } from "react";
import type { ArticleDetailDto, ArticleSummaryDto } from "@tomokichi/contracts";
import { op } from "../../data/client";
import { useAction, useOp, useTitle, useUnsavedWarning } from "../../data/hooks";
import { href } from "../../app/router";
import { draftFrom, isDirty, normalizeDraft, type DraftInput } from "../../lib/draft";
import { formatRelative } from "../../lib/labels";
import type { AdPreview } from "../../lib/ad-preview";
import { PhaseBadge } from "../../ui/PhaseBadge";
import {
  Button,
  Chips,
  Field,
  Loaded,
  Page,
  Panel,
  TextArea,
  TextInput,
  confirmed,
} from "../../ui/parts";
import { BodyPanel } from "../editor/BodyPanel";
import { PublishPanel } from "../editor/PublishPanel";
import { MediaPanel } from "../editor/MediaPanel";
import { RelationsPanel } from "../editor/RelationsPanel";
import { AdsPanel } from "../editor/AdsPanel";
import { KnowledgePanel } from "../editor/KnowledgePanel";
import { HistoryPanel } from "../editor/HistoryPanel";
import { PublicLink } from "../../ui/PublicLink";

const PARTS = [
  ["body", "本文"],
  ["publish", "公開"],
  ["seo", "SEO"],
  ["media", "写真"],
  ["relations", "分類"],
  ["ads", "広告"],
  ["knowledge", "旅の知識"],
  ["history", "履歴"],
] as const;

interface ArticleNavigation {
  next: ArticleSummaryDto | undefined;
  onNavigate: () => void;
}

export function ArticleEditor({ id, ...navigation }: { id: string } & ArticleNavigation) {
  const article = useOp("article.get", { articleId: id });
  return (
    <Loaded resource={article} lines={10}>
      {(data) => (
        <Editor key={data.currentRevision?.id ?? data.id} article={data} {...navigation} />
      )}
    </Loaded>
  );
}

/** One article: the text first, then everything else folded until needed. */
function Editor({
  article,
  next: nextArticle,
  onNavigate,
}: { article: ArticleDetailDto } & ArticleNavigation) {
  const saved = useMemo(() => draftFrom(article), [article]);
  const [draft, setDraft] = useState<DraftInput>(saved);
  const dirty = isDirty(draft, saved);
  useUnsavedWarning(dirty);
  useTitle(draft.title || article.slug);
  const { busy, run } = useAction();
  const [pickJourneys, setPickJourneys] = useState(false);
  const monetization = useOp("ads.overview");
  const taxonomy = useOp("taxonomy.get");
  const set = (change: Partial<DraftInput>) => setDraft((current) => ({ ...current, ...change }));

  const save = useCallback(async (): Promise<boolean> => {
    const result = await run(
      "save",
      () => op("article.saveDraft", { articleId: article.id, ...normalizeDraft(draft) }),
      { done: "保存しました", touches: ["article", "home"] },
    );
    return result !== undefined;
  }, [article.id, draft, run]);

  const adPreview: AdPreview | null =
    article.kind === "article" && monetization.data
      ? {
          config: monetization.data.articles.find((a) => a.articleId === article.id)?.config ?? {
            mode: "ads",
            adsEnabled: true,
            experimentId: null,
            placements: [],
            updatedAt: null,
          },
          offers: monetization.data.offers,
          providers: monetization.data.providers,
          photos: monetization.data.photos ?? {},
          siteAdsEnabled: monetization.data.settings.adsEnabled,
          legacyKeys: monetization.data.experiments
            .filter((e) => e.articleId === article.id && e.status === "running")
            .flatMap((e) =>
              [e.markerKeyA, e.markerKey].filter((key): key is string => Boolean(key)),
            ),
        }
      : null;
  const page = article.kind === "page";
  const journeys = taxonomy.data?.collections.filter((collection) => collection.kind === "journey");
  const legacyJourneyIds =
    journeys
      ?.filter((journey) => article.collectionIds.includes(journey.id))
      .map((journey) => journey.id) ?? [];
  const selectedJourneys = draft.journeyIds ?? legacyJourneyIds;

  return (
    <Page
      className="editor__title"
      title={
        <>
          {draft.title || "（無題）"} <PhaseBadge article={article} />
        </>
      }
      actions={
        nextArticle && (
          <a
            className="button button--quiet button--small"
            href={href.article(nextArticle.id)}
            title={nextArticle.title || nextArticle.slug}
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              if (dirty && !confirmed("未保存の変更を破棄して次へ移動しますか？")) {
                event.preventDefault();
                return;
              }
              onNavigate();
            }}
          >
            {nextArticle.kind === "page" ? "次の固定ページへ" : "次の記事へ"} →
          </a>
        )
      }
      back={{
        href: href.articles(page ? "pages" : undefined),
        label: page ? "固定ページ" : "記事",
      }}
    >
      <div className="editor__bar">
        <span
          className={`editor__status${dirty ? " is-dirty" : ""}`}
          title={`最終保存 ${formatRelative(article.updatedAt)}`}
        >
          {dirty ? "未保存の変更あり" : "保存済み"}
          <span className="editor__when"> · {formatRelative(article.updatedAt)}</span>
        </span>
        <PublicLink path={article.path} live={article.isLive} />
        <Button kind="primary" busy={busy === "save"} disabled={!dirty} onClick={() => void save()}>
          保存
        </Button>
      </div>
      <nav className="editor__jump" aria-label="この記事の中">
        {PARTS.filter(([key]) => !(page && (key === "ads" || key === "knowledge"))).map(
          ([key, label]) => (
            <a
              key={key}
              href={`#/articles/${encodeURIComponent(article.id)}`}
              onClick={(event) => {
                event.preventDefault();
                document.getElementById(key)?.scrollIntoView({ block: "start" });
              }}
            >
              {label}
            </a>
          ),
        )}
      </nav>
      {article.path === "/faq" && (
        <p className="muted">
          よくある質問は、この本文の見出しと段落で編集します（MCP からも同じ本文を編集できます）。
        </p>
      )}
      <div className="editor">
        <div className="editor__main">
          <div className="panel">
            <div className="panel__body" style={{ paddingTop: 12 }}>
              <TextInput
                label="タイトル"
                value={draft.title}
                onChange={(title) => set({ title })}
                max={120}
              />
              <TextArea
                label="要約"
                value={draft.summary}
                onChange={(summary) => set({ summary })}
                max={400}
                rows={2}
              />
              {!page && (
                <Field label="旅程" hint="記事を公開すると、選択した旅程のページに掲載されます。">
                  {() => (
                    <Loaded resource={taxonomy} lines={1}>
                      {() => (
                        <>
                          {/* Only the chosen journeys until asked: the full list is long. */}
                          {pickJourneys || selectedJourneys.length === 0 ? (
                            <Chips
                              options={(journeys ?? []).map((journey) => ({
                                value: journey.id,
                                label: journey.title,
                              }))}
                              selected={selectedJourneys}
                              onToggle={(id) => {
                                const next = selectedJourneys.includes(id)
                                  ? selectedJourneys.filter((value) => value !== id)
                                  : [...selectedJourneys, id];
                                set({ journeyIds: next });
                              }}
                            />
                          ) : (
                            <div className="chips">
                              {(journeys ?? [])
                                .filter((journey) => selectedJourneys.includes(journey.id))
                                .map((journey) => (
                                  <span key={journey.id} className="chip is-on">
                                    {journey.title}
                                  </span>
                                ))}
                            </div>
                          )}
                          {selectedJourneys.length > 0 && (
                            <Button kind="quiet" onClick={() => setPickJourneys(!pickJourneys)}>
                              {pickJourneys ? "選び終わる" : "旅程を変える"}
                            </Button>
                          )}
                          {draft.journeyIds === undefined && legacyJourneyIds.length > 0 && (
                            <Button
                              kind="quiet"
                              onClick={() => set({ journeyIds: legacyJourneyIds })}
                            >
                              現在の旅程を記事に設定
                            </Button>
                          )}
                        </>
                      )}
                    </Loaded>
                  )}
                </Field>
              )}
            </div>
          </div>
          <BodyPanel
            body={draft.bodyMarkdown}
            onChange={(bodyMarkdown) => set({ bodyMarkdown })}
            adPreview={adPreview}
            policyProviders={page ? monetization.data?.providers : undefined}
          />
        </div>
        <div className="editor__side">
          <PublishPanel article={article} unsaved={dirty} onSaveFirst={save} />
          <Panel id="seo" title="SEO" hint="空欄ならタイトルと要約から作られます" collapsible>
            <TextInput
              label="検索結果のタイトル"
              value={draft.seoTitleOverride ?? ""}
              onChange={(seoTitleOverride) => set({ seoTitleOverride })}
              max={120}
            />
            <TextArea
              label="検索結果の説明"
              value={draft.seoDescriptionOverride ?? ""}
              onChange={(seoDescriptionOverride) => set({ seoDescriptionOverride })}
              max={400}
              rows={3}
            />
            <TextInput
              label="変更のメモ（履歴用・任意）"
              value={draft.changeSummary ?? ""}
              onChange={(changeSummary) => set({ changeSummary })}
              max={400}
            />
          </Panel>
          <MediaPanel article={article} />
          <RelationsPanel article={article} />
          {!page && (
            <AdsPanel
              article={article}
              preview={adPreview}
              body={draft.bodyMarkdown}
              dirty={dirty}
              onSaveFirst={save}
            />
          )}
          {!page && <KnowledgePanel article={article} />}
          <HistoryPanel kind="article" id={article.id} />
        </div>
      </div>
    </Page>
  );
}
