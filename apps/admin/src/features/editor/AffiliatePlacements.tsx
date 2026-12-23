import { useState } from "react";
import {
  AFFILIATE_TEXT_LIMITS,
  MAX_AFFILIATE_PLACEMENTS,
  type AffiliateVariant,
  type ArticleDetailDto,
  type ArticleMonetization,
  type MonetizationPlacement,
  type PlacementDisplay,
} from "@tomokichi/contracts";
import { op } from "../../data/client";
import { useAction } from "../../data/hooks";
import { affiliatePreviewHtml, type AdPreview } from "../../lib/ad-preview";
import { MediaPicker } from "../../ui/MediaPicker";
import { Badge, Button, Field, Select, TextArea, TextInput } from "../../ui/parts";

const touches = ["ads", "article"];

const VARIANTS: readonly { value: AffiliateVariant | ""; label: string }[] = [
  { value: "", label: "案件の形式に従う" },
  { value: "compact", label: "Compact（導入直後・比較表の直後に1行＋ボタン）" },
  { value: "card", label: "カード（体験を書いた直後）" },
  { value: "text", label: "テキスト（本文の一文＋リンク）" },
];

interface Form {
  offerId: string;
  status: "ready" | "paused";
  variant: AffiliateVariant | "";
  heading: string;
  description: string;
  ctaLabel: string;
  routes: string;
  /** Card photo from the library; empty for none. */
  imageId: string;
  imageAlt: string;
  focusY: number;
}

const formOf = (p: MonetizationPlacement): Form => ({
  offerId: p.offerId ?? "",
  status: p.status,
  variant: p.display?.variant ?? "",
  heading: p.display?.heading ?? "",
  description: p.display?.description ?? "",
  ctaLabel: p.display?.ctaLabel ?? "",
  routes: (p.display?.routes ?? []).join("\n"),
  imageId: p.display?.image?.mediaId ?? "",
  imageAlt: p.display?.image?.alt ?? "",
  focusY: p.display?.image?.focusY ?? 50,
});

/** Empty fields fall back to the offer, so they are left out rather than saved blank. */
function displayOf(form: Form): PlacementDisplay | undefined {
  const routes = form.routes
    .split("\n")
    .map((route) => route.trim())
    .filter(Boolean);
  const display: PlacementDisplay = {
    ...(form.variant ? { variant: form.variant } : {}),
    ...(form.heading.trim() ? { heading: form.heading.trim() } : {}),
    ...(form.description.trim() ? { description: form.description.trim() } : {}),
    ...(form.ctaLabel.trim() ? { ctaLabel: form.ctaLabel.trim() } : {}),
    ...(routes.length ? { routes } : {}),
    ...(form.imageId
      ? {
          image: {
            mediaId: form.imageId,
            alt: form.imageAlt.trim(),
            ...(form.focusY !== 50 ? { focusY: form.focusY } : {}),
          },
        }
      : {}),
  };
  return Object.keys(display).length ? display : undefined;
}

const marker = (key: string) => `{{monetization:${key}}}`;

function newKey(placements: readonly MonetizationPlacement[]): string {
  for (let i = 1; ; i++) {
    const key = `affiliate-${i}`;
    if (!placements.some((p) => p.key === key)) return key;
  }
}

/**
 * The article's affiliate introductions: which offer, which look, and this
 * article's own wording. Saved as the article's ad draft; published with the
 * article. Where each one sits is its `{{monetization:…}}` line in the body.
 */
export function AffiliatePlacements({
  article,
  preview,
  body,
}: {
  article: ArticleDetailDto;
  preview: AdPreview;
  body: string;
}) {
  const { busy, run } = useAction();
  const placements = preview.config.placements.filter((p) => p.kind === "affiliate");
  const [editing, setEditing] = useState<string | null>(null);
  const offers = preview.offers.filter((o) => o.status !== "archived");
  const ready = placements.filter((p) => p.status === "ready").length;

  const save = (config: ArticleMonetization, label: string) =>
    run(label, () => op("ads.saveArticle", { articleId: article.id, config }), {
      done: "紹介枠を下書きに保存しました。「変更を公開」で反映します",
      touches,
    });

  const add = async () => {
    const key = newKey(preview.config.placements);
    const placement: MonetizationPlacement = {
      key,
      kind: "affiliate",
      position: "marker",
      status: "ready",
      adUnit: "7152502134",
      offerId: offers[0]?.id ?? null,
    };
    const result = await save(
      { ...preview.config, placements: [...preview.config.placements, placement] },
      "add",
    );
    if (result !== undefined) setEditing(key);
  };

  return (
    <div className="affiliate-editor">
      <div className="inline">
        <strong>アフィリエイト紹介</strong>
        <Badge>
          {ready} / {MAX_AFFILIATE_PLACEMENTS}
        </Badge>
      </div>
      <p className="muted">
        置きたい段落の後に、枠ごとの <code>{"{{monetization:キー}}"}</code> を1行で書きます。Compact
        とテキストは導入文の直後にも置けます。カードは見出しと本文600字より後です。空欄の項目は案件の内容を使います。
      </p>
      {placements.map((p) => (
        <PlacementRow
          // A saved change remounts the row, so its form starts from what was saved.
          key={`${p.key}:${JSON.stringify(p)}`}
          placement={p}
          preview={preview}
          inBody={body.includes(marker(p.key))}
          open={editing === p.key}
          onOpen={() => setEditing(editing === p.key ? null : p.key)}
          busy={busy === p.key}
          onSave={(form) =>
            void save(
              {
                ...preview.config,
                placements: preview.config.placements.map((current) => {
                  if (current.key !== p.key) return current;
                  const display = displayOf(form);
                  return {
                    key: current.key,
                    kind: current.kind,
                    position: current.position,
                    adUnit: current.adUnit,
                    offerId: form.offerId || null,
                    status: form.status,
                    ...(display ? { display } : {}),
                  };
                }),
              },
              p.key,
            )
          }
        />
      ))}
      <Button
        kind="secondary"
        busy={busy === "add"}
        disabled={!offers.length}
        onClick={() => void add()}
      >
        紹介枠を追加
      </Button>
    </div>
  );
}

function PlacementRow({
  placement,
  preview,
  inBody,
  open,
  onOpen,
  busy,
  onSave,
}: {
  placement: MonetizationPlacement;
  preview: AdPreview;
  inBody: boolean;
  open: boolean;
  onOpen: () => void;
  busy: boolean;
  onSave: (form: Form) => void;
}) {
  const [form, setForm] = useState<Form>(() => formOf(placement));
  const [picking, setPicking] = useState(false);
  // A photo picked here is not saved yet, so its URL is not among the server's.
  const [picked, setPicked] = useState<Record<string, string>>({});
  const photos = { ...preview.photos, ...picked };
  const set = (change: Partial<Form>) => setForm((current) => ({ ...current, ...change }));
  const offer = preview.offers.find((o) => o.id === form.offerId);
  const draft: MonetizationPlacement = {
    ...placement,
    offerId: form.offerId || null,
    status: form.status,
    ...(displayOf(form) ? { display: displayOf(form) } : {}),
  };
  const html = affiliatePreviewHtml(draft, preview.offers, preview.providers, photos);
  const isCard =
    form.variant === "card" || (form.variant === "" && offer?.format === "booking_card");
  return (
    <div className="affiliate-editor__row">
      <div className="inline">
        <code>{placement.key}</code>
        <span>{offer?.name ?? "案件未割当"}</span>
        {placement.display?.variant && <Badge>{placement.display.variant}</Badge>}
        {placement.status === "paused" && <Badge tone="warn">停止中</Badge>}
        {!inBody && <Badge tone="warn">本文にマーカーがありません</Badge>}
        <Button kind="quiet" onClick={onOpen}>
          {open ? "閉じる" : "編集"}
        </Button>
        <Button
          kind="quiet"
          onClick={() => void navigator.clipboard?.writeText(marker(placement.key))}
        >
          マーカーをコピー
        </Button>
      </div>
      {open && (
        <div className="affiliate-editor__form">
          <Select
            label="案件"
            value={form.offerId}
            options={[
              { value: "", label: "未割当" },
              ...preview.offers
                .filter((o) => o.status !== "archived" || o.id === form.offerId)
                .map((o) => ({
                  value: o.id,
                  label: `${o.name}${o.publicationApproved && o.status === "ready" ? "" : "（未承認・非公開）"}`,
                })),
            ]}
            onChange={(offerId) => set({ offerId })}
          />
          <Select
            label="表示形式"
            value={form.variant}
            options={VARIANTS}
            onChange={(variant) => set({ variant })}
          />
          <TextInput
            label="見出し（この記事で）"
            value={form.heading}
            max={AFFILIATE_TEXT_LIMITS.heading}
            placeholder={offer?.heading}
            onChange={(heading) => set({ heading })}
          />
          <TextArea
            label="紹介文（1〜2文）"
            value={form.description}
            max={AFFILIATE_TEXT_LIMITS.description}
            rows={2}
            hint="テキスト形式では本文の一文になります。空欄なら案件の紹介文（テキスト形式では出しません）"
            onChange={(description) => set({ description })}
          />
          <TextInput
            label="ボタン・リンクの文言"
            value={form.ctaLabel}
            max={AFFILIATE_TEXT_LIMITS.ctaLabel}
            placeholder={offer ? `${offer.provider}で料金・予約を見る` : undefined}
            onChange={(ctaLabel) => set({ ctaLabel })}
          />
          <TextArea
            label="予約対象（1行に1つ・カードだけ）"
            value={form.routes}
            rows={2}
            hint={`リンクにはせず文字だけで出します。${AFFILIATE_TEXT_LIMITS.routes}行まで`}
            onChange={(routes) => set({ routes })}
          />
          <Field
            label="写真（カードだけ）"
            hint={
              isCard
                ? "本人が撮った写真を画像ライブラリから選びます。3:2に切り抜いて、スマホでは上、PCでは左に出ます"
                : "表示形式がカードのときだけ出ます"
            }
          >
            {() => (
              <div className="inline">
                {form.imageId && photos[form.imageId] && (
                  <img className="affiliate-editor__thumb" src={photos[form.imageId]} alt="" />
                )}
                <Button kind="secondary" onClick={() => setPicking(true)}>
                  {form.imageId ? "写真を変える" : "写真を選ぶ"}
                </Button>
                {form.imageId && (
                  <Button kind="quiet" onClick={() => set({ imageId: "", imageAlt: "" })}>
                    写真を外す
                  </Button>
                )}
              </div>
            )}
          </Field>
          {form.imageId && (
            <>
              <TextInput
                label="写真の説明（代替テキスト）"
                value={form.imageAlt}
                max={AFFILIATE_TEXT_LIMITS.imageAlt}
                placeholder="例：バルセロナ・サンツ駅の発車案内板"
                onChange={(imageAlt) => set({ imageAlt })}
              />
              <Field label={`切り抜く位置（上から ${form.focusY}%）`}>
                {(id) => (
                  <input
                    id={id}
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={form.focusY}
                    onChange={(event) => set({ focusY: Number(event.target.value) })}
                  />
                )}
              </Field>
            </>
          )}
          {picking && (
            <MediaPicker
              title="カードの写真"
              onClose={() => setPicking(false)}
              onPick={(asset) => {
                setPicked((current) => ({
                  ...current,
                  [asset.id]: asset.thumbnailUrl ?? asset.url,
                }));
                set({ imageId: asset.id });
                setPicking(false);
              }}
            />
          )}
          <Select
            label="状態"
            value={form.status}
            options={[
              { value: "ready", label: "表示する" },
              { value: "paused", label: "停止（読者には出さない）" },
            ]}
            onChange={(status) => set({ status })}
          />
          {html ? (
            <div className="affiliate-editor__previews">
              <figure>
                <figcaption>スマートフォン（375px）</figcaption>
                <div
                  className="preview affiliate-editor__frame is-phone"
                  dangerouslySetInnerHTML={{ __html: html }}
                />
              </figure>
              <figure>
                <figcaption>PC</figcaption>
                <div
                  className="preview affiliate-editor__frame"
                  dangerouslySetInnerHTML={{ __html: html }}
                />
              </figure>
            </div>
          ) : (
            <p className="muted">
              承認済み・掲載準備済みの案件を選ぶとプレビューが出ます（それ以外は公開されません）。
            </p>
          )}
          <div className="inline">
            <Button
              kind="primary"
              busy={busy}
              disabled={Boolean(form.imageId) && !form.imageAlt.trim()}
              onClick={() => onSave(form)}
            >
              この枠を保存
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
