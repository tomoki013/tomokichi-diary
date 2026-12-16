/**
 * Which host every image in the generated site is fetched from.
 *
 * The rule (docs/MEDIA.md「配信経路」): a reader's browser loads the site's own
 * photos from the media domain only — R2 behind its custom domain, no Worker,
 * no D1. The API's `/v1/images/<slug>` alias exists for links already shared
 * and for the admin, never for a published page. This module finds every image
 * reference a built file makes (not only `<img>`: OGP, JSON-LD, CSS, feeds) and
 * says which ones break the rule. It is pure so the check and its tests share it.
 */

export type ImageContext =
  "img" | "img-srcset" | "source-srcset" | "meta" | "jsonld" | "css" | "link" | "a-href" | "feed";

export interface ImageRef {
  context: ImageContext;
  url: string;
}

export type ImageClass =
  /** `media.…/_img/<sha>-<w>.<avif|webp>`: rebuildable, immutable. */
  | "media-derivative"
  /** `media.…/images/…` or `media.…/originals/…`: the stored original. */
  | "media-original"
  /** A file the site Worker itself serves (favicon, manifest icons). */
  | "site-asset"
  /** The API's slug alias or anything else on the API host. */
  | "api"
  /** A library path on the site host: only a redirect, never the photo. */
  | "site-library-path"
  | "external";

export interface DeliveryOrigins {
  site: string;
  media: string;
  api: string;
}

export interface AllowEntry {
  /** A host (`i.ytimg.com`) or a full URL prefix (`https://example.com/x/`). */
  match: string;
  reason: string;
}

export interface DeliveryFinding {
  code:
    | "MEDIA_VIA_API"
    | "MEDIA_LIBRARY_PATH_ON_SITE"
    | "MEDIA_FOREIGN_HOST"
    | "MEDIA_UNOPTIMIZED"
    | "MEDIA_MISSING";
  target: string;
  message: string;
}

const IMAGE_FILE = /\.(?:jpe?g|png|webp|avif|gif|svg)(?:[?#]|$)/i;
/** Formats a derivative can be made from; svg and gif are served as they are. */
const OPTIMIZABLE = /\.(?:jpe?g|png|webp|avif)(?:[?#]|$)/i;

const decode = (value: string): string =>
  value.trim().replaceAll("&amp;", "&").replaceAll("&quot;", '"').replaceAll("&#39;", "'");

const attr = (tag: string, name: string): string | undefined =>
  new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`, "i").exec(tag)?.[1] ??
  new RegExp(`\\s${name}\\s*=\\s*'([^']*)'`, "i").exec(tag)?.[1];

const candidates = (srcset: string): string[] =>
  srcset
    .split(",")
    .map((candidate) => candidate.trim().split(/\s+/)[0] ?? "")
    .filter(Boolean);

/** Every image URL a document refers to, with where it was found. */
export function extractImageRefs(document: string, kind: "html" | "feed" = "html"): ImageRef[] {
  const refs: ImageRef[] = [];
  const add = (context: ImageContext, raw: string | undefined) => {
    if (raw === undefined) return;
    const url = decode(raw);
    if (url === "" || url.startsWith("data:") || url.startsWith("#")) return;
    refs.push({ context, url });
  };

  if (kind === "feed") {
    for (const match of document.matchAll(/https?:\/\/[^\s"'<>()]+/g))
      if (IMAGE_FILE.test(match[0]) || match[0].includes("/v1/images/")) add("feed", match[0]);
    return refs;
  }

  for (const [tag] of document.matchAll(/<img\b[^>]*>/gi)) {
    add("img", attr(tag, "src"));
    const srcset = attr(tag, "srcset");
    if (srcset) for (const url of candidates(srcset)) add("img-srcset", url);
  }
  for (const [tag] of document.matchAll(/<source\b[^>]*>/gi)) {
    const srcset = attr(tag, "srcset");
    if (srcset) for (const url of candidates(srcset)) add("source-srcset", url);
  }
  for (const [tag] of document.matchAll(/<meta\b[^>]*>/gi)) {
    const key = attr(tag, "property") ?? attr(tag, "name") ?? "";
    if (/^(?:og:image(?::url|:secure_url)?|twitter:image(?::src)?)$/i.test(key))
      add("meta", attr(tag, "content"));
  }
  for (const [tag] of document.matchAll(/<link\b[^>]*>/gi)) {
    const href = attr(tag, "href");
    const rel = attr(tag, "rel") ?? "";
    if (href && (IMAGE_FILE.test(href) || /\b(?:icon|apple-touch-icon|image_src)\b/i.test(rel)))
      add("link", href);
  }
  for (const [, json] of document.matchAll(
    /<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi,
  ))
    for (const [, url] of json!.matchAll(/"(https?:\/\/[^"]+)"/g))
      if (IMAGE_FILE.test(url!) || url!.includes("/v1/images/"))
        add("jsonld", url!.replaceAll("\\/", "/"));
  for (const [, url] of document.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/gi)) add("css", url);
  for (const [tag] of document.matchAll(/<a\b[^>]*>/gi)) {
    const href = attr(tag, "href");
    if (href && (IMAGE_FILE.test(href) || href.includes("/v1/images/"))) add("a-href", href);
  }
  return refs;
}

export function classifyImageUrl(url: string, origins: DeliveryOrigins): ImageClass {
  let parsed: URL;
  try {
    parsed = new URL(url, `${origins.site}/`);
  } catch {
    return "external";
  }
  const host = parsed.host;
  if (parsed.pathname.includes("/v1/images/") || host === new URL(origins.api).host) return "api";
  if (host === new URL(origins.media).host)
    return parsed.pathname.startsWith("/_img/") ? "media-derivative" : "media-original";
  if (host === new URL(origins.site).host)
    return /^\/(?:images|originals)\//.test(parsed.pathname) ? "site-library-path" : "site-asset";
  return "external";
}

export function allowed(url: string, allowlist: readonly AllowEntry[]): boolean {
  let host = "";
  try {
    host = new URL(url).host;
  } catch {
    /* relative URLs are never external */
  }
  return allowlist.some((entry) =>
    entry.match.includes("/") ? url.startsWith(entry.match) : entry.match === host,
  );
}

/**
 * `<img>` tags pointing at a stored original without any responsive
 * alternative. Inside a `<picture>` the original is only the fallback for a
 * browser that takes neither AVIF nor WebP, so it is never downloaded otherwise.
 */
export function unoptimizedOriginals(html: string, origins: DeliveryOrigins): string[] {
  const outside = html.replace(/<picture\b[\s\S]*?<\/picture>/gi, "");
  const found: string[] = [];
  for (const [tag] of outside.matchAll(/<img\b[^>]*>/gi)) {
    const src = attr(tag, "src");
    if (!src || attr(tag, "srcset")) continue;
    const url = decode(src);
    if (classifyImageUrl(url, origins) === "media-original" && OPTIMIZABLE.test(url))
      found.push(url);
  }
  for (const [picture] of html.matchAll(/<picture\b[\s\S]*?<\/picture>/gi)) {
    if (/<source\b[^>]*srcset=/i.test(picture!)) continue;
    const src = attr(/<img\b[^>]*>/i.exec(picture!)?.[0] ?? "", "src");
    if (src && classifyImageUrl(decode(src), origins) === "media-original" && OPTIMIZABLE.test(src))
      found.push(decode(src));
  }
  return found;
}

/**
 * Findings for one built document. `exists` answers whether a media URL's bytes
 * are about to be in the bucket (the sync step uploads exactly those files).
 */
export function auditDocument(
  path: string,
  document: string,
  options: {
    origins: DeliveryOrigins;
    allowlist: readonly AllowEntry[];
    exists: (url: string) => boolean;
    kind?: "html" | "feed";
  },
): { refs: ImageRef[]; findings: DeliveryFinding[] } {
  const refs = extractImageRefs(document, options.kind);
  const findings: DeliveryFinding[] = [];
  const seen = new Set<string>();
  for (const ref of refs) {
    const key = `${ref.context} ${ref.url}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const kind = classifyImageUrl(ref.url, options.origins);
    const target = `${path} [${ref.context}] → ${ref.url}`;
    if (kind === "api" && !allowed(ref.url, options.allowlist)) {
      findings.push({
        code: "MEDIA_VIA_API",
        target,
        message:
          "image is fetched through the API Worker (and D1); resolve it to the media domain at export time",
      });
    } else if (kind === "site-library-path") {
      findings.push({
        code: "MEDIA_LIBRARY_PATH_ON_SITE",
        target,
        message: "library path on the site host only redirects; point it at the media domain",
      });
    } else if (kind === "external" && !allowed(ref.url, options.allowlist)) {
      findings.push({
        code: "MEDIA_FOREIGN_HOST",
        target,
        message:
          "image from a host outside the media domain; add it to scripts/media-delivery-allowlist.json with a reason if intended",
      });
    } else if (
      (kind === "media-derivative" || kind === "media-original") &&
      !options.exists(ref.url)
    ) {
      findings.push({
        code: "MEDIA_MISSING",
        target,
        message: "no file for this key is generated or pulled, so the media domain would 404",
      });
    }
  }
  if ((options.kind ?? "html") === "html")
    for (const url of new Set(unoptimizedOriginals(document, options.origins)))
      findings.push({
        code: "MEDIA_UNOPTIMIZED",
        target: `${path} → ${url}`,
        message: "stored original shown without AVIF/WebP sources; render it with imageSources()",
      });
  return { refs, findings };
}
