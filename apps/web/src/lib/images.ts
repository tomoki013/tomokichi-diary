import { snapshot } from "./content";
import { mediaBaseUrl, mediaUrl } from "./site";

/**
 * Responsive image derivatives.
 *
 * Originals keep their existing public URLs — those are part of the migration
 * baseline — and every derivative is a rebuildable build artifact stored under
 * `/_img/`, never in the repository and never in the data model
 * (docs/adr/0007 and instruction §18, §26).
 */
export const DERIVATIVE_FORMATS = ["avif", "webp"] as const;
export type DerivativeFormat = (typeof DERIVATIVE_FORMATS)[number];

/** Widths the layout actually renders at; anything wider is wasted bytes. */
const LADDER = [340, 704, 1408];

const bySha = new Map(snapshot.media.map((asset) => [asset.storageKey, asset]));

export interface DerivativePlan {
  storageKey: string;
  sha: string;
  widths: number[];
}

function shortSha(sha256: string): string {
  return sha256.slice(0, 16);
}

/** Never upscales: a 509px original is served at 509px, not stretched to 704. */
export function widthsFor(intrinsicWidth: number | null): number[] {
  if (intrinsicWidth === null || intrinsicWidth <= 0) return [...LADDER];
  const widths = LADDER.filter((width) => width < intrinsicWidth);
  widths.push(Math.min(intrinsicWidth, LADDER.at(-1)!));
  return [...new Set(widths)].toSorted((a, b) => a - b);
}

export function derivativeKey(sha256: string, width: number, format: DerivativeFormat): string {
  return `_img/${shortSha(sha256)}-${width}.${format}`;
}

export function derivativeUrl(sha256: string, width: number, format: DerivativeFormat): string {
  return `${mediaBaseUrl}/${derivativeKey(sha256, width, format)}`;
}

export interface ImageSources {
  /** Fallback for browsers without AVIF or WebP; also the URL that must keep working. */
  src: string;
  width: number | null;
  height: number | null;
  sources: { type: string; srcset: string }[];
}

export function imageSources(storageKey: string): ImageSources {
  const asset = bySha.get(storageKey);
  const src = mediaUrl(storageKey);
  if (!asset) return { src, width: null, height: null, sources: [] };

  const widths = widthsFor(asset.width);
  return {
    src,
    width: asset.width,
    height: asset.height,
    sources: DERIVATIVE_FORMATS.map((format) => ({
      type: `image/${format}`,
      srcset: widths
        .map((width) => `${derivativeUrl(asset.sha256, width, format)} ${width}w`)
        .join(", "),
    })),
  };
}

/**
 * The largest WebP derivative, for a full-screen view. The original can be a
 * multi-megabyte camera file, far more than a phone screen can show.
 */
export function largeImageUrl(storageKey: string): string {
  const asset = bySha.get(storageKey);
  if (!asset) return mediaUrl(storageKey);
  return derivativeUrl(asset.sha256, widthsFor(asset.width).at(-1)!, "webp");
}

/** A small WebP for link cards and thumbnails, never the camera original. */
export function cardImageUrl(storageKey: string): string {
  const asset = bySha.get(storageKey);
  if (!asset) return mediaUrl(storageKey);
  const widths = widthsFor(asset.width);
  return derivativeUrl(
    asset.sha256,
    widths.find((width) => width >= 704) ?? widths.at(-1)!,
    "webp",
  );
}

/** Everything the build has to produce, derived from the snapshot rather than from render calls. */
export function derivativePlans(): DerivativePlan[] {
  return snapshot.media
    .filter((asset) => asset.mimeType.startsWith("image/") && asset.mimeType !== "image/svg+xml")
    .map((asset) => ({
      storageKey: asset.storageKey,
      sha: shortSha(asset.sha256),
      widths: widthsFor(asset.width),
    }));
}

/** How wide each slot renders, so the browser never downloads a larger candidate. */
export const SIZES = {
  /** On a phone the card is a row with a 7rem square; a wide photo fills it at about 12.5rem. */
  card: "(max-width: 34rem) 12.5rem, (max-width: 46rem) 92vw, (max-width: 72rem) 44vw, 21rem",
  /** A card in a sideways row keeps its width on a phone. */
  cardRow: "(max-width: 46rem) 18rem, (max-width: 72rem) 44vw, 21rem",
  hero: "(max-width: 46rem) 92vw, 44rem",
  body: "(max-width: 46rem) 92vw, 44rem",
  gallery: "(max-width: 40rem) 46vw, 14rem",
} as const;

const IMG_TAG = /<img\b([^>]*)>/gi;

/**
 * Rewrites the `<img>` tags Markdown produced into `<picture>` elements with
 * responsive sources.
 *
 * Done on the rendered HTML rather than in the Markdown pipeline so the body
 * stays plain Markdown and the same transform would work for any renderer
 * (ADR 0001).
 */
export function enhanceBodyImages(html: string): string {
  return html.replace(IMG_TAG, (tag, attrs: string) => {
    const src = /\ssrc="([^"]*)"/i.exec(attrs)?.[1];
    if (src === undefined) return tag;
    const local = src.startsWith(`${mediaBaseUrl}/`) ? src.slice(mediaBaseUrl.length) : src;
    // Anything outside the media library (an external photo, a pasted API
    // slug URL) still must not load ahead of the reader.
    if (!local.startsWith("/images/") && !local.startsWith("/originals/")) return withLazy(tag);

    const storageKey = local.replace(/^\/+/, "");
    const image = imageSources(storageKey);
    if (image.sources.length === 0) return withLazy(tag.replace(src, image.src));

    const alt = /\salt="([^"]*)"/i.exec(attrs)?.[1] ?? "";
    const dimensions = [
      image.width === null ? "" : ` width="${image.width}"`,
      image.height === null ? "" : ` height="${image.height}"`,
    ].join("");
    // Give lazy images a definite width before their pixels arrive. Using only
    // width:auto collapses unloaded pictures even when dimensions are present.
    const displaySize =
      image.width !== null && image.height !== null && image.width > 0 && image.height > 0
        ? ` style="--body-image-size:min(100%, ${image.width}px, calc(var(--body-image-max) * ${image.width / image.height}))"`
        : "";
    const sources = image.sources
      .map(
        (source) =>
          `<source type="${source.type}" srcset="${source.srcset}" sizes="${SIZES.body}">`,
      )
      .join("");

    return `<picture>${sources}<img src="${image.src}" alt="${alt}"${dimensions}${displaySize} loading="lazy" decoding="async"></picture>`;
  });
}

function withLazy(tag: string): string {
  let result = tag;
  if (!/\sloading=/i.test(result)) result = result.replace(/<img\b/i, '<img loading="lazy"');
  if (!/\sdecoding=/i.test(result)) result = result.replace(/<img\b/i, '<img decoding="async"');
  return result;
}
