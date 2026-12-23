import {
  MAX_AFFILIATE_PLACEMENTS,
  findAffiliateProvider,
  isPublicAffiliatePlacement,
  isAdExperimentForArticle,
  type PublicAffiliateProvider,
  type PublicMonetization,
} from "@tomokichi/contracts";
const key = (s: unknown): s is string =>
  typeof s === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s) && s.length <= 64;
const unit = (s: unknown): s is string => typeof s === "string" && /^\d{1,20}$/.test(s);
const trackingOfferId = (s: unknown): s is string =>
  typeof s === "string" && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(s);

/**
 * Build boundary repeats the allowlist, even if a stored JSON document has
 * extra properties. The registry decides last: links of a partnership that has
 * stopped disappear here, and a renamed provider shows its new name, without
 * republishing the articles. A link that no longer fits is dropped alone: the
 * other providers' links in the same article stay.
 */
export function publicMonetizationOnly(
  values: readonly PublicMonetization[],
  providers: readonly PublicAffiliateProvider[],
): PublicMonetization[] {
  return values.flatMap((c) => {
    if (!c || typeof c.articleId !== "string" || typeof c.enabled !== "boolean") return [];
    const p = c.placement;
    const e = c.experiment;
    const affiliates =
      Array.isArray(c.affiliates) &&
      c.affiliates.length <= MAX_AFFILIATE_PLACEMENTS &&
      new Set(c.affiliates.map((item) => item?.key)).size === c.affiliates.length
        ? c.affiliates.flatMap((item) => {
            if (!isPublicAffiliatePlacement(item, providers)) return [];
            const provider = findAffiliateProvider(providers, item.provider);
            return provider?.active ? [{ item, provider }] : [];
          })
        : [];
    return [
      {
        ...(affiliates.length
          ? {
              affiliates: affiliates.map(({ item, provider }) => ({
                key: item.key,
                position: item.position,
                provider: item.provider,
                ...(provider.name !== item.provider ? { providerLabel: provider.name } : {}),
                heading: item.heading,
                description: item.description,
                url: item.url,
                format: item.format,
                ...(item.variant ? { variant: item.variant } : {}),
                ...(item.ctaLabel ? { ctaLabel: item.ctaLabel } : {}),
                ...(item.routes?.length ? { routes: [...item.routes] } : {}),
                ...(item.image
                  ? {
                      image: {
                        storageKey: item.image.storageKey,
                        alt: item.image.alt,
                        width: item.image.width,
                        height: item.image.height,
                        ...(item.image.focusY !== undefined ? { focusY: item.image.focusY } : {}),
                      },
                    }
                  : {}),
                ...(trackingOfferId(item.trackingOfferId)
                  ? { trackingOfferId: item.trackingOfferId }
                  : {}),
              })),
            }
          : {}),
        articleId: c.articleId,
        enabled: c.enabled,
        placement:
          c.enabled &&
          p &&
          key(p.key) &&
          ["article_end", "marker"].includes(p.position) &&
          unit(p.adUnit)
            ? { key: p.key, position: p.position, adUnit: p.adUnit }
            : null,
        inline:
          c.enabled && c.inline && key(c.inline.key) && unit(c.inline.adUnit)
            ? { key: c.inline.key, adUnit: c.inline.adUnit }
            : null,
        experiment:
          c.enabled &&
          e &&
          isAdExperimentForArticle(e.id, c.articleId) &&
          key(e.markerKey) &&
          (e.markerKeyA == null || (key(e.markerKeyA) && e.markerKeyA !== e.markerKey)) &&
          unit(e.adUnitA) &&
          unit(e.adUnitB) &&
          Number.isInteger(e.shareB) &&
          e.shareB >= 10 &&
          e.shareB <= 90
            ? {
                id: e.id,
                markerKey: e.markerKey,
                markerKeyA: e.markerKeyA ?? null,
                adUnitA: e.adUnitA,
                adUnitB: e.adUnitB,
                shareB: e.shareB,
              }
            : null,
      },
    ];
  });
}
