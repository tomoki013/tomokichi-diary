import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import type { Finding } from "./lib/report.js";
import { DIST_DIR, report } from "./lib/built-site.js";
import { auditDocument, classifyImageUrl, type AllowEntry } from "./lib/media-delivery.js";

/**
 * The delivery-path gate: no published file may make a reader's browser fetch
 * the site's own photos through the API Worker (and so D1), through the site
 * host, or from a host nobody approved; and every photo that can have AVIF/WebP
 * derivatives is shown through them. Runs on the build output, so it sees the
 * same bytes that are deployed — OGP, JSON-LD, CSS and feeds included, which
 * `check:links` does not read (docs/MEDIA.md「配信経路」).
 *
 *   pnpm check:media-delivery
 */
const origins = {
  site: (process.env.PUBLIC_SITE_URL ?? "https://tomokichidiary.com").replace(/\/+$/, ""),
  media: (process.env.PUBLIC_MEDIA_URL ?? "https://media.tomokichidiary.com").replace(/\/+$/, ""),
  api: (process.env.PUBLIC_API_URL ?? "https://api.tomokichidiary.com").replace(/\/+$/, ""),
};
const allowlist = (
  JSON.parse(
    readFileSync(join(process.cwd(), "scripts", "media-delivery-allowlist.json"), "utf8"),
  ) as { entries: AllowEntry[] }
).entries;
for (const entry of allowlist)
  if (!entry.reason?.trim()) throw new Error(`allowlist entry ${entry.match} has no reason`);

const MEDIA_DIR = join(process.cwd(), "media");
const DERIVATIVE_DIR = join(process.cwd(), ".cache", "images");

/** The same files `media:sync` uploads: derivatives from the cache, originals from `media/`. */
const exists = (url: string): boolean => {
  const key = decodeURIComponent(new URL(url, `${origins.media}/`).pathname.replace(/^\/+/, ""));
  if (key.startsWith("_img/")) return existsSync(join(DERIVATIVE_DIR, key.slice("_img/".length)));
  return existsSync(join(MEDIA_DIR, key));
};

const files: string[] = [];
const walk = (dir: string): void => {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full);
    else if (/\.(?:html|xml|json|txt|webmanifest)$/.test(entry)) files.push(full);
  }
};
walk(DIST_DIR);

const findings: Finding[] = [];
const counts: Record<string, number> = {};
for (const file of files) {
  const path = `/${relative(DIST_DIR, file).split(sep).join("/")}`;
  // Build bookkeeping, not something a reader or crawler loads images from.
  if (path.startsWith("/__publication/") || path.startsWith("/_astro/")) continue;
  const { refs, findings: found } = auditDocument(path, readFileSync(file, "utf8"), {
    origins,
    allowlist,
    exists,
    kind: file.endsWith(".html") ? "html" : "feed",
  });
  for (const ref of refs) {
    const kind = classifyImageUrl(ref.url, origins);
    counts[kind] = (counts[kind] ?? 0) + 1;
  }
  findings.push(...found.map((finding) => ({ ...finding, rerun: "pnpm check:media-delivery" })));
}

report(
  findings,
  {
    files: files.length,
    derivatives: counts["media-derivative"] ?? 0,
    originals: counts["media-original"] ?? 0,
    api: counts.api ?? 0,
    external: counts.external ?? 0,
  },
  "media delivery",
);
