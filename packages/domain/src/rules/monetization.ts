import {
  MAX_AFFILIATE_PLACEMENTS,
  affiliateDisplayFor,
  bodyAdPlacementProblem,
  isAffiliateUrl,
  type AffiliateOffer,
  type AffiliateProvider,
  type MonetizationPlacement,
} from "@tomokichi/contracts";
import type {
  AdExperiment,
  AffiliateImageSource,
  ArticleMonetization,
  MonetizationSettings,
  PublicMonetization,
} from "@tomokichi/contracts";
import type { DomainError } from "../primitives/result.js";
export type {
  AdExperiment,
  AffiliateOffer,
  AffiliateProvider,
  ArticleMonetization,
  MonetizationPlacement,
  MonetizationSettings,
  PublicMonetization,
} from "@tomokichi/contracts";

export const AFFILIATE_ENABLED = true;
// This release adds an approved projection and a labelled, script-free renderer.
export const AFFILIATE_RELEASE_APPROVED = true;
export const DEFAULT_MONETIZATION_SETTINGS: MonetizationSettings = {
  adsEnabled: true,
  placementsEnabled: false,
  experimentsEnabled: false,
  anchorExperimentEnabled: true,
  affiliateEnabled: false,
  adUnits: [{ id: "7152502134", name: "記事末尾 300×250" }],
  updatedAt: null,
};
export function defaultArticleMonetization(): ArticleMonetization {
  return {
    mode: "ads",
    adsEnabled: true,
    experimentId: null,
    placements: [
      {
        key: "article-end",
        kind: "adsense",
        position: "article_end",
        status: "ready",
        adUnit: "7152502134",
        offerId: null,
      },
    ],
    updatedAt: null,
  };
}
export function monetizationMarkers(markdown: string): { key: string; offset: number }[] {
  // Fenced and indented code are never eligible placement positions.
  const withoutCode = markdown.replace(
    /^([ \t]*)(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1\2[^\n]*$/gm,
    (m) => m.replace(/[^\n]/g, " "),
  );
  return [...withoutCode.matchAll(/^\{\{monetization:([a-z0-9]+(?:-[a-z0-9]+)*)\}\}[ \t]*$/gm)].map(
    (m) => ({ key: m[1]!, offset: m.index! }),
  );
}
/** Conservative authoring guard; runtime additionally checks viewport and neighbouring UI. */
export function validateMonetization(
  config: ArticleMonetization,
  markdown: string,
  settings: MonetizationSettings,
): DomainError[] {
  const errors: DomainError[] = [];
  const reject = (message: string) =>
    errors.push({ code: "MONETIZATION_INVALID", message, field: "monetization" });
  const markers = monetizationMarkers(markdown);
  const keys = markers.map((m) => m.key);
  if (new Set(keys).size !== keys.length) reject("本文の収益化マーカーが重複しています");
  if (new Set(config.placements.map((p) => p.key)).size !== config.placements.length)
    reject("配置キーが重複しています");
  if (
    config.placements.filter((p) => p.kind === "affiliate" && p.status === "ready").length >
    MAX_AFFILIATE_PLACEMENTS
  )
    reject(`アフィリエイト紹介は1記事${MAX_AFFILIATE_PLACEMENTS}件までです`);
  for (const p of config.placements) {
    if (p.kind !== "affiliate" && p.display)
      reject(`配置 ${p.key} の表示設定はアフィリエイト紹介だけに使えます`);
    if (p.display?.image && (p.display.variant === "compact" || p.display.variant === "text"))
      reject(`配置 ${p.key} の写真はカードだけに出せます`);
  }
  // One fixed ad after the story, plus at most one the author places in the body.
  const ads = config.placements.filter((p) => p.kind === "adsense" && p.status === "ready");
  if (ads.filter((p) => p.position === "article_end").length > 1)
    reject("記事末尾のAdSense配置は1枠までです");
  if (ads.filter((p) => p.position === "marker").length > 1)
    reject("本文中のAdSense配置は1枠までです");
  for (const p of config.placements) {
    if (p.kind === "adsense" && !settings.adUnits.some((u) => u.id === p.adUnit))
      reject("未登録の広告ユニットです");
    if (p.position !== "marker") continue;
    const marker = markers.find((m) => m.key === p.key);
    if (!marker) {
      reject(`配置 ${p.key} のマーカーがありません。自動移動はしません`);
      continue;
    }
    if (p.status !== "ready") continue;
    const before = markdown.slice(0, marker.offset);
    const after = markdown.slice(marker.offset + `{{monetization:${p.key}}}`.length);
    const problem = bodyAdPlacementProblem(before, after);
    // A one-line introduction or a sentence may follow the opening paragraphs:
    // readers who came to book should not have to scroll for the way there.
    if (problem === "introduction" && p.kind === "affiliate" && mayFollowIntroduction(p)) continue;
    if (problem === "introduction")
      reject(
        `配置 ${p.key} は導入文から十分に離してください（見出しと、読者に見える本文600字以上）`,
      );
    else if (problem === "neighbour")
      reject(`配置 ${p.key} は画像・ギャラリー・関連リンクから離してください`);
  }
  return errors;
}
/** Compact and text introductions are short enough to sit under the opening paragraphs. */
function mayFollowIntroduction(p: MonetizationPlacement): boolean {
  return p.display?.variant === "compact" || p.display?.variant === "text";
}
export function publicMonetization(
  articleId: string,
  config: ArticleMonetization,
  settings: MonetizationSettings,
  experiment: AdExperiment | null,
  offers: readonly AffiliateOffer[] = [],
  imageOf: (mediaId: string) => AffiliateImageSource | null = () => null,
  providers: readonly Pick<AffiliateProvider, "id" | "links" | "status">[] = [],
): PublicMonetization {
  // A partnership that is not running publishes nothing, whatever its offers say.
  const active = providers.filter((p) => p.status === "active");
  // The manifest applies the global switch to all articles together at build time.
  // Publishing during a site-wide pause must preserve the article's own choice.
  const enabled = config.adsEnabled && ["ads", "hybrid"].includes(config.mode);
  const ready = config.placements.filter((p) => p.kind === "adsense" && p.status === "ready");
  const end = ready.find((p) => p.position === "article_end");
  const body = ready.find((p) => p.position === "marker");
  // Republished articles may still reference a retired position test. Preserve
  // a preferred body position for the standard layout if no fixed slot exists.
  const previous =
    experiment?.id === config.experimentId && experiment?.articleId === articleId
      ? experiment
      : null;
  const inline =
    body ??
    (previous
      ? {
          key: previous.markerKeyA || previous.markerKey,
          adUnit: previous.markerKeyA ? previous.adUnitA : previous.adUnitB,
        }
      : null);
  const affiliates =
    AFFILIATE_ENABLED &&
    AFFILIATE_RELEASE_APPROVED &&
    settings.affiliateEnabled &&
    ["affiliate", "hybrid"].includes(config.mode)
      ? config.placements
          .flatMap((p) => {
            const o = offers.find((offer) => offer.id === p.offerId);
            return p.kind === "affiliate" &&
              p.status === "ready" &&
              o?.publicationApproved === true &&
              o.status === "ready" &&
              o.checkedAt &&
              o.heading.trim() &&
              ["text", "booking_card"].includes(o.format) &&
              isAffiliateUrl(o.provider, o.url, active)
              ? [
                  {
                    key: p.key,
                    position: p.position,
                    provider: o.provider,
                    url: o.url,
                    format: o.format as "text" | "booking_card",
                    ...affiliateDisplayFor(p, o, imageOf),
                    trackingOfferId: o.id,
                  },
                ]
              : [];
          })
          .slice(0, MAX_AFFILIATE_PLACEMENTS)
      : [];
  return {
    ...(affiliates.length ? { affiliates } : {}),
    articleId,
    enabled,
    placement: enabled
      ? {
          key: (settings.placementsEnabled && end?.key) || "article-end",
          position: "article_end",
          adUnit: (settings.placementsEnabled && end?.adUnit) || "7152502134",
        }
      : null,
    inline:
      enabled && settings.placementsEnabled && inline
        ? { key: inline.key, adUnit: inline.adUnit }
        : null,
    experiment: null,
  };
}
/** Pure, page-scoped randomisation. No storage, cookie or visitor identifier. */
export function assignAdVariant(shareB: number, random: number): "A" | "B" {
  return Number.isFinite(random) && random >= 0 && random < 1 && random * 100 < shareB ? "B" : "A";
}
