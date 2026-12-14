import type {
  AffiliateComponentVariant,
  AffiliatePlacementPosition,
  SemanticEvent,
} from "@tomokichi/application";
import { trackSemanticEvent } from "./analytics";

interface AffiliateTracking {
  key: string;
  provider: string;
  url: string;
  trackingOfferId?: string;
}

const mounted = new WeakSet<Document>();
const ownDomains = new Set([
  "tomokichidiary.com",
  "www.tomokichidiary.com",
  "chagee.tomokichidiary.com",
]);

/** Which link of the article this is, and where it sits. */
interface AffiliateTarget {
  placement: AffiliateTracking;
  placementId: string;
  variant: AffiliateComponentVariant;
  position: AffiliatePlacementPosition;
}

const VARIANTS = new Set<string>(["compact", "card", "text"]);

function readAffiliates(article: HTMLElement): AffiliateTracking[] {
  try {
    const value: unknown = JSON.parse(article.dataset["affiliateTracking"] ?? "[]");
    return Array.isArray(value) ? (value as AffiliateTracking[]) : [];
  } catch {
    return [];
  }
}

/** A third of the body by the element's top, or `article_end` for what follows it. */
function positionOf(element: Element, body: HTMLElement): AffiliatePlacementPosition {
  if (!body.contains(element)) return "article_end";
  const bounds = body.getBoundingClientRect();
  const fraction = (element.getBoundingClientRect().top - bounds.top) / Math.max(1, bounds.height);
  return fraction < 1 / 3 ? "intro" : fraction < 2 / 3 ? "middle" : "end";
}

/**
 * Resolves a structured introduction or a numbered in-text link to its
 * published placement. In-text links are matched by URL; when two published
 * offers share a URL the link is still counted, by the first of them.
 */
function affiliateTarget(
  element: Element,
  affiliates: readonly AffiliateTracking[],
  body: HTMLElement,
  location: URL,
): AffiliateTarget | null {
  const holder = element.closest<HTMLElement>("[data-affiliate-placement]");
  const link = element.closest<HTMLAnchorElement>("a[href]") ?? element.querySelector("a[href]");
  if (holder) {
    const key = holder.dataset["affiliatePlacement"];
    const placement = affiliates.find((p) => p.key === key);
    if (!placement || !key) return null;
    const variant = holder.dataset["affiliateVariant"] ?? "";
    return {
      placement,
      placementId: key,
      variant: (VARIANTS.has(variant) ? variant : "card") as AffiliateComponentVariant,
      position: positionOf(holder, body),
    };
  }
  const n = link?.dataset["affiliateInline"];
  if (!link || !n || !/^\d{1,3}$/.test(n)) return null;
  const href = new URL(link.href, location).href;
  const placement = affiliates.find((p) => new URL(p.url).href === href);
  if (!placement) return null;
  return {
    placement,
    placementId: `inline-${n}`,
    variant: "inline_link",
    position: positionOf(link, body),
  };
}

function affiliateParams(target: AffiliateTarget, source: string, articleId: string | undefined) {
  return {
    source_slug: source,
    ...(articleId ? { article_id: articleId } : {}),
    provider: target.placement.provider,
    placement_id: target.placementId,
    placement_position: target.position,
    component_variant: target.variant,
    ...(target.placement.trackingOfferId ? { offer_id: target.placement.trackingOfferId } : {}),
  };
}

export function mountArticleLinkTracking(doc: Document = document): void {
  const article = doc.querySelector<HTMLElement>("[data-article-slug]");
  const body = article?.querySelector<HTMLElement>(".article-content");
  const source = article?.dataset["articleSlug"];
  if (!article || !body || !source || mounted.has(doc)) return;
  mounted.add(doc);
  const articleId = article.dataset["articleId"];
  const affiliates = readAffiliates(article);
  const location = new URL(doc.URL);
  const onClick = (event: MouseEvent) => {
    if (event.defaultPrevented || (event.type === "auxclick" && event.button !== 1)) return;
    if (!(event.target instanceof Element)) return;
    const link = event.target.closest<HTMLAnchorElement>("a[href]");
    if (!link) return;
    const url = new URL(link.href, location);
    if (link.relList.contains("sponsored")) {
      // Measuring never stands in the way of the link: no preventDefault, and
      // a failure here leaves the navigation to the browser.
      try {
        const target = affiliateTarget(link, affiliates, body, location);
        if (target)
          trackSemanticEvent({
            name: "affiliate_click",
            ...affiliateParams(target, source, articleId),
          });
      } catch {
        /* the reader still leaves for the partner */
      }
      return;
    }
    if (!body.contains(link) || url.pathname === location.pathname) return;
    if (
      url.origin !== location.origin &&
      !(
        url.protocol === "https:" &&
        ownDomains.has(url.hostname) &&
        ownDomains.has(location.hostname)
      )
    )
      return;
    const bounds = body.getBoundingClientRect();
    const fraction = (link.getBoundingClientRect().top - bounds.top) / Math.max(1, bounds.height);
    trackSemanticEvent({
      name: "internal_link_click",
      source_slug: source,
      destination_slug: url.pathname.replace(/\/+$/, "").split("/").at(-1) || "home",
      body_position: fraction < 1 / 3 ? "intro" : fraction < 2 / 3 ? "middle" : "end",
    });
  };
  article.addEventListener("click", onClick);
  article.addEventListener("auxclick", onClick);
  mountAffiliateImpressions(doc, article, body, source, articleId, affiliates, location);
}

/** Half of the link on screen for one unbroken second, while the page is visible. */
export const AFFILIATE_IMPRESSION = { ratio: 0.5, ms: 1000 } as const;

/**
 * One `affiliate_impression` per placement per page view. A page restored
 * from the back-forward cache keeps this module's state, so it does not
 * count again; a hidden tab pauses the second.
 */
function mountAffiliateImpressions(
  doc: Document,
  article: HTMLElement,
  body: HTMLElement,
  source: string,
  articleId: string | undefined,
  affiliates: readonly AffiliateTracking[],
  location: URL,
): void {
  const view = doc.defaultView;
  if (!affiliates.length || !view || typeof view.IntersectionObserver !== "function") return;
  const elements = [
    ...article.querySelectorAll<HTMLElement>(
      "[data-affiliate-placement], a[data-affiliate-inline]",
    ),
  ];
  if (!elements.length) return;
  const seen = new Set<string>();
  const visible = new Set<HTMLElement>();
  const timers = new Map<HTMLElement, number>();
  const stop = (element: HTMLElement) => {
    const timer = timers.get(element);
    if (timer !== undefined) view.clearTimeout(timer);
    timers.delete(element);
  };
  const start = (element: HTMLElement) => {
    if (timers.has(element) || doc.visibilityState !== "visible") return;
    timers.set(
      element,
      view.setTimeout(() => {
        timers.delete(element);
        if (!visible.has(element) || doc.visibilityState !== "visible") return;
        observer.unobserve(element);
        visible.delete(element);
        try {
          const target = affiliateTarget(element, affiliates, body, location);
          if (!target || seen.has(target.placementId)) return;
          seen.add(target.placementId);
          trackSemanticEvent({
            name: "affiliate_impression",
            ...affiliateParams(target, source, articleId),
          });
        } catch {
          /* measurement only */
        }
      }, AFFILIATE_IMPRESSION.ms),
    );
  };
  const observer = new view.IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const element = entry.target as HTMLElement;
        if (entry.isIntersecting && entry.intersectionRatio >= AFFILIATE_IMPRESSION.ratio) {
          visible.add(element);
          start(element);
        } else {
          visible.delete(element);
          stop(element);
        }
      }
    },
    { threshold: [0, AFFILIATE_IMPRESSION.ratio] },
  );
  doc.addEventListener("visibilitychange", () => {
    for (const element of visible)
      if (doc.visibilityState === "visible") start(element);
      else stop(element);
  });
  for (const element of elements) observer.observe(element);
}

type AdSlotEvent = Extract<SemanticEvent, { name: "ad_slot_rendered" }>;

export function trackAdSlotRendered(
  doc: Document,
  slot: AdSlotEvent["slot_type"],
  status: AdSlotEvent["ad_status"],
): void {
  const source = doc.querySelector<HTMLElement>("[data-article-slug]")?.dataset["articleSlug"];
  if (source)
    trackSemanticEvent({
      name: "ad_slot_rendered",
      source_slug: source,
      slot_type: slot,
      ad_status: status,
    });
}
