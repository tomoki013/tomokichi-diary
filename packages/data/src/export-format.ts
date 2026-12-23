import { publicMonetizationOnly } from "./public-monetization.js";
import { LEGACY_AFFILIATE_PROVIDERS } from "@tomokichi/contracts";
import { NO_ARTICLE_DEFAULTS } from "@tomokichi/domain";
import type { ContentSnapshot } from "./snapshot.js";

/**
 * Vendor-neutral export (instruction §53).
 *
 * Article bodies are written as Markdown files so the archive is readable and
 * diffable on its own; the JSON files carry the structured graph and are what
 * an import reads back. Nothing here mentions D1, R2 or Cloudflare, so the
 * archive restores into any store that can satisfy the repository ports.
 */
export interface ExportFile {
  readonly path: string;
  readonly contents: string;
}

export const EXPORT_MANIFEST_VERSION = 1;

function escapeYamlScalar(value: string): string {
  return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

type FrontmatterValue = string | number | boolean | null | readonly string[];

/** Nulls and empty lists are left out, so a field only appears once it says something. */
function frontmatter(fields: Record<string, FrontmatterValue>): string {
  const lines = Object.entries(fields).flatMap(([key, value]) => {
    if (value === null) return [];
    if (Array.isArray(value)) {
      return value.length === 0
        ? []
        : [`${key}:`, ...value.map((item: string) => `  - ${escapeYamlScalar(item)}`)];
    }
    return [`${key}: ${typeof value === "string" ? escapeYamlScalar(value) : String(value)}`];
  });
  return ["---", ...lines, "---", ""].join("\n");
}

/** One file per published article: `export/articles/<slug>.md`. */
export function articleMarkdownFiles(snapshot: ContentSnapshot): ExportFile[] {
  const revisionById = new Map(snapshot.revisions.map((r) => [r.id, r]));
  const canonicalPath = new Map(
    snapshot.routes
      .filter(
        (r) =>
          r.isCanonical &&
          (r.targetType === "article" || r.targetType === "static") &&
          r.targetId !== null,
      )
      .map((r) => [r.targetId!, r.path]),
  );

  return snapshot.articles.flatMap((article) => {
    const revision = article.publishedRevisionId
      ? revisionById.get(article.publishedRevisionId)
      : undefined;
    if (!revision) return [];
    return [
      {
        path: `articles/${article.slug}.md`,
        contents:
          frontmatter({
            id: article.id,
            kind: article.kind,
            slug: article.slug,
            locale: article.locale,
            status: article.status,
            path: canonicalPath.get(article.id) ?? null,
            title: revision.title,
            summary: revision.summary,
            revision: revision.revisionNumber,
            publishedAt: article.publishedAt,
            updatedAt: article.updatedAt,
            noindex: article.noindex,
            experienceTags: article.experienceTags,
          }) +
          revision.bodyMarkdown.trimEnd() +
          "\n",
      },
    ];
  });
}

const JSON_PARTS = [
  "monetization",
  "affiliateProviders",
  "articles",
  "revisions",
  "embeds",
  "routes",
  "locations",
  "locationNames",
  "places",
  "categories",
  "tags",
  "collections",
  "rankings",
  "searchWords",
  "authors",
  "media",
  "mediaSlugAliases",
  "mediaHashes",
  "articleMedia",
  "articleLocations",
  "articlePlaces",
  "articleCategories",
  "articleTags",
  "articleCollections",
  "noteRelatedArticles",
  "sources",
  "travelRoutes",
  "travelFacts",
  "articleKnowledge",
] as const;

const FILE_NAMES: Record<(typeof JSON_PARTS)[number], string> = {
  monetization: "monetization.json",
  affiliateProviders: "affiliate-providers.json",
  articles: "articles.json",
  revisions: "revisions.json",
  embeds: "embeds.json",
  routes: "routes.json",
  locations: "locations.json",
  locationNames: "location-names.json",
  places: "places.json",
  categories: "categories.json",
  tags: "tags.json",
  collections: "collections.json",
  rankings: "rankings.json",
  searchWords: "search-words.json",
  authors: "authors.json",
  media: "media.json",
  mediaSlugAliases: "media-slug-aliases.json",
  mediaHashes: "media-hashes.json",
  articleMedia: "relations/article-media.json",
  articleLocations: "relations/article-locations.json",
  articlePlaces: "relations/article-places.json",
  articleCategories: "relations/article-categories.json",
  articleTags: "relations/article-tags.json",
  articleCollections: "relations/article-collections.json",
  noteRelatedArticles: "relations/note-related-articles.json",
  sources: "knowledge/sources.json",
  travelRoutes: "knowledge/travel-routes.json",
  travelFacts: "knowledge/travel-facts.json",
  articleKnowledge: "knowledge/articles.json",
};

export function buildExportFiles(snapshot: ContentSnapshot): ExportFile[] {
  const files: ExportFile[] = [
    {
      path: "manifest.json",
      contents: `${JSON.stringify(
        {
          version: EXPORT_MANIFEST_VERSION,
          generatedAt: snapshot.generatedAt,
          adPolicy: {
            adsEnabled: snapshot.adPolicy?.adsEnabled ?? true,
            anchorExperimentEnabled: snapshot.adPolicy?.anchorExperimentEnabled ?? true,
          },
          counts: Object.fromEntries(JSON_PARTS.map((part) => [part, snapshot[part]?.length ?? 0])),
        },
        null,
        2,
      )}\n`,
    },
  ];
  const providers = snapshot.affiliateProviders ?? LEGACY_AFFILIATE_PROVIDERS;
  for (const part of JSON_PARTS) {
    files.push({
      path: FILE_NAMES[part],
      contents: `${JSON.stringify(part === "monetization" ? publicMonetizationOnly(snapshot.monetization ?? [], providers) : part === "affiliateProviders" ? providers : (snapshot[part] ?? []), null, 2)}\n`,
    });
  }
  files.push(...articleMarkdownFiles(snapshot));
  return files;
}

/** Rebuilds a snapshot from the JSON parts of an export. Missing parts read as empty. */
export function parseExportFiles(read: (path: string) => string | null): ContentSnapshot {
  const part = <T>(path: string): readonly T[] => {
    const contents = read(path);
    if (contents === null) return [];
    const parsed: unknown = JSON.parse(contents);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  };
  const manifest = read("manifest.json");
  const metadata = (manifest ? JSON.parse(manifest) : {}) as Pick<
    ContentSnapshot,
    "generatedAt" | "adPolicy"
  >;

  const parts = Object.fromEntries(
    JSON_PARTS.map((name) => [name, part(FILE_NAMES[name])]),
  ) as unknown as Omit<ContentSnapshot, "generatedAt" | "aiArtifacts">;

  // An archive from before the registry knows only the providers of its time.
  const affiliateProviders =
    read(FILE_NAMES.affiliateProviders) === null
      ? LEGACY_AFFILIATE_PROVIDERS
      : (parts.affiliateProviders ?? []);
  return {
    generatedAt: metadata.generatedAt ?? new Date(0).toISOString(),
    adPolicy: {
      adsEnabled: metadata.adPolicy?.adsEnabled ?? true,
      anchorExperimentEnabled: metadata.adPolicy?.anchorExperimentEnabled ?? true,
    },
    aiArtifacts: [],
    ...parts,
    affiliateProviders,
    monetization: publicMonetizationOnly(parts.monetization ?? [], affiliateProviders),
    // Archives written before experience tags existed have no such field; they
    // read as "none yet" rather than as a malformed article.
    articles: parts.articles.map((article) => ({
      ...article,
      experienceTags: article.experienceTags ?? [],
    })),
    // Likewise for collections written before theme music and defaults.
    collections: parts.collections.map((collection) => ({
      ...collection,
      themeMusic: collection.themeMusic ?? null,
      articleDefaults: collection.articleDefaults ?? NO_ARTICLE_DEFAULTS,
      updatedAt: collection.updatedAt ?? null,
    })),
  };
}
