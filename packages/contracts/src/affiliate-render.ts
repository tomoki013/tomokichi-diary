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
 * the site's `.affiliate` rules. No scripts; a card's photo is a plain lazy
 * `<img>` with its size, which the site turns into responsive sources.
 *
 * - compact: label, service, one line, a button.
 * - card: optional photo, label, heading, a short text, optional routes (plain text), a button.
 * - text: a sentence and a link, set in the prose.
 *
 * `imageSrc` turns a library path into a URL; without it no photo is drawn.
 */
export function renderAffiliatePlacement(
  p: PublicAffiliatePlacement,
  options: { imageSrc?: (storageKey: string) => string } = {},
): string {
  const variant = affiliateVariantOf(p);
  const cta = escape(affiliateCtaLabelOf(p));
  const href = escape(p.url);
  const provider = escape(p.providerLabel ?? p.provider);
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
  const image =
    p.image && options.imageSrc
      ? `<div class="affiliate__media" style="--affiliate-focus:${p.image.focusY ?? 50}%"><img src="${escape(options.imageSrc(p.image.storageKey))}" alt="${escape(p.image.alt)}"${p.image.width ? ` width="${p.image.width}"` : ""}${p.image.height ? ` height="${p.image.height}"` : ""} loading="lazy" decoding="async"></div>`
      : "";
  return `<aside class="affiliate affiliate--card${image ? " affiliate--photo" : ""}" ${attrs} aria-label="広告・${provider}">${image}<div class="affiliate__content"><p class="affiliate__label">広告・${provider}</p><p class="affiliate__heading">${heading}</p>${description}${routes}${link("button affiliate__cta")}</div></aside>`;
}
