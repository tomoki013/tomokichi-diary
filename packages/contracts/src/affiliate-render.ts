import {
  affiliateCtaLabelOf,
  affiliateVariantOf,
  type PublicAffiliatePlacement,
} from "./monetization.js";

const escape = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );

/** Every affiliate link: labelled as an ad, never passing the reader's page on. */
export const AFFILIATE_LINK_REL = "sponsored nofollow noopener";

/**
 * The one renderer for an affiliate introduction, used by the public page and
 * the admin preview alike so the two cannot drift. Markup only: the look is
 * the site's `.affiliate` rules. No images, scripts or extra requests.
 *
 * - compact: label, service, one line, a button.
 * - card: label, heading, a short text, optional routes (plain text), a button.
 * - text: a sentence and a link, set in the prose.
 */
export function renderAffiliatePlacement(p: PublicAffiliatePlacement): string {
  const variant = affiliateVariantOf(p);
  const cta = escape(affiliateCtaLabelOf(p));
  const href = escape(p.url);
  const provider = escape(p.provider);
  const attrs = `data-affiliate-placement="${escape(p.key)}" data-affiliate-variant="${variant}"`;
  const link = (className: string) =>
    `<a class="${className}" href="${href}" rel="${AFFILIATE_LINK_REL}">${cta}<span class="affiliate__arrow" aria-hidden="true">↗</span></a>`;
  if (variant === "text") {
    // Placements from before the redesign carried no sentence of their own.
    const sentence = p.variant && p.description.trim() ? `${escape(p.description.trim())} ` : "";
    return `<p class="affiliate affiliate--text" ${attrs}>${sentence}${link("affiliate__link")}<span class="affiliate__label">（広告・${provider}）</span></p>`;
  }
  const heading = escape(p.heading.trim());
  const description = p.description.trim()
    ? `<p class="affiliate__text">${escape(p.description.trim())}</p>`
    : "";
  if (variant === "compact")
    return `<aside class="affiliate affiliate--compact" ${attrs} aria-label="広告・${provider}"><div class="affiliate__body"><p class="affiliate__label">広告・${provider}</p><p class="affiliate__heading">${heading}</p></div>${link("button affiliate__cta")}</aside>`;
  const routes = p.routes?.length
    ? `<ul class="affiliate__routes">${p.routes.map((route) => `<li>${escape(route)}</li>`).join("")}</ul>`
    : "";
  return `<aside class="affiliate affiliate--card" ${attrs} aria-label="広告・${provider}"><p class="affiliate__label">広告・${provider}</p><p class="affiliate__heading">${heading}</p>${description}${routes}${link("button affiliate__cta")}</aside>`;
}
