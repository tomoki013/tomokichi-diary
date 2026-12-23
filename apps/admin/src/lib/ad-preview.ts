import type {
  AffiliateOffer,
  AffiliateProvider,
  ArticleMonetization,
  MonetizationPlacement,
} from "@tomokichi/contracts";
import {
  adLayoutOf,
  affiliateDisplayFor,
  findAffiliateProvider,
  isAffiliateUrl,
  renderAffiliatePlacement,
  resolveStandardAdBody,
} from "@tomokichi/contracts";

/** What the draft preview needs to stand in for the ads readers will see. */
export interface AdPreview {
  config: ArticleMonetization;
  offers: readonly Pick<
    AffiliateOffer,
    | "id"
    | "name"
    | "heading"
    | "description"
    | "format"
    | "provider"
    | "url"
    | "status"
    | "publicationApproved"
  >[];
  /** The registry: which links count as ads, and the names readers see. */
  providers: readonly Pick<AffiliateProvider, "id" | "name" | "links" | "status">[];
  siteAdsEnabled: boolean;
  legacyKeys: string[];
  /** Preview URLs of card photos, by media ID. */
  photos?: Readonly<Record<string, string>>;
}

export function previewAdBody(markdown: string, preview: AdPreview | null) {
  if (!preview?.siteAdsEnabled || adLayoutOf(preview.config) === "none")
    return { markdown, markerKey: null };
  const placements = preview.config.placements;
  return resolveStandardAdBody(
    markdown,
    [
      ...placements
        .filter((p) => p.kind === "adsense" && p.position === "marker" && p.status === "ready")
        .map((p) => p.key),
      ...preview.legacyKeys,
    ],
    placements.filter((p) => p.kind === "affiliate").map((p) => p.key),
  );
}

const escape = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );

const box = (kind: string, label: string, note: string) =>
  `<aside class="ad-mock ad-mock--${kind}" aria-label="${escape(label)}（プレビュー）"><span class="ad-mock__label">${escape(label)}</span><span class="ad-mock__note">${escape(note)}</span></aside>`;

/**
 * What readers get for one affiliate slot, from the same renderer as the
 * site, or null when the slot would not be published (no offer, offer not
 * approved or ready, or a link the site would refuse).
 */
export function affiliatePreviewHtml(
  slot: MonetizationPlacement,
  offers: AdPreview["offers"],
  providers: AdPreview["providers"],
  photos: AdPreview["photos"] = {},
): string | null {
  const offer = offers.find((o) => o.id === slot.offerId);
  const active = providers.filter((p) => p.status === "active");
  if (
    slot.kind !== "affiliate" ||
    !offer ||
    offer.status !== "ready" ||
    !offer.publicationApproved ||
    !["text", "booking_card"].includes(offer.format) ||
    !isAffiliateUrl(offer.provider, offer.url, active)
  )
    return null;
  // The preview stands the media ID in for the library path, then looks its URL up.
  const display = affiliateDisplayFor(slot, offer, (mediaId) =>
    photos[mediaId] ? { storageKey: mediaId, width: null, height: null } : null,
  );
  if (!display.heading.trim()) return null;
  return renderAffiliatePlacement(
    {
      key: slot.key,
      position: slot.position,
      provider: offer.provider,
      providerLabel: findAffiliateProvider(active, offer.provider)?.name,
      url: offer.url,
      format: offer.format as "text" | "booking_card",
      ...display,
    },
    { imageSrc: (mediaId) => photos[mediaId] ?? "" },
  );
}

/** Marker lines become placeholders the rendered HTML swaps for mock boxes. */
export function markersToPlaceholders(markdown: string): string {
  return markdown.replace(
    /^\{\{monetization:([a-z0-9]+(?:-[a-z0-9]+)*)\}\}[ \t]*$/gm,
    '\n\n<div data-ad-preview="$1"></div>\n\n',
  );
}

/**
 * Swaps each placeholder for what readers get at that spot — an ad-sized box,
 * an affiliate card, or nothing for a paused or unknown slot — and adds the
 * article-end ad. Without a configuration (still loading, or a page) every
 * marker shows as a neutral slot so none silently disappears.
 */
export function withAdMocks(
  html: string,
  preview: AdPreview | null,
  bodyKey: string | null = null,
): string {
  const config = preview?.config;
  const body = html.replace(/<div data-ad-preview="([a-z0-9-]+)"><\/div>/g, (_, key: string) => {
    if (!config) return box("unknown", "広告枠", key);
    const slot = config.placements.find((p) => p.key === key);
    if (key === bodyKey) return box("ad", "広告", "本文中 300×250");
    if (!slot || slot.status !== "ready")
      return box(
        "off",
        "非表示の枠",
        slot ? "一時停止中・読者には出ません" : "設定のない枠・公開前チェックで止まります",
      );
    if (slot.kind === "affiliate") {
      const rendered = affiliatePreviewHtml(
        slot,
        preview.offers,
        preview.providers,
        preview.photos,
      );
      if (rendered) return rendered;
      const offer = preview.offers.find((o) => o.id === slot.offerId);
      return box(
        "affiliate",
        offer?.heading || offer?.name || "アフィリエイト（案件未割当）",
        offer
          ? `${offer.provider}・承認済みの案件になるまで公開されません`
          : "案件を割り当てるまで公開されません",
      );
    }
    if (adLayoutOf(config) === "none") return box("off", "非表示の枠", "広告なしの設定");
    return box("off", "非表示の枠", "本文中の広告は基本配置の1枠のみ");
  });
  const end =
    preview?.siteAdsEnabled && config && adLayoutOf(config) !== "none"
      ? box("ad", "広告", "記事末尾 300×250")
      : "";
  return body + end;
}

/**
 * URLs whose inline `[ラベル](URL "広告")` links readers will get as links:
 * the offers assigned to this article's ready affiliate slots and cleared for
 * publication. Any other marked link shows as plain text, as on the site.
 */
export function approvedInlineAffiliateUrls(preview: AdPreview | null): string[] {
  if (!preview) return [];
  return preview.config.placements.flatMap((placement) => {
    if (placement.kind !== "affiliate" || placement.status !== "ready") return [];
    const offer = preview.offers.find((o) => o.id === placement.offerId);
    return offer?.url && offer.status === "ready" && offer.publicationApproved ? [offer.url] : [];
  });
}
