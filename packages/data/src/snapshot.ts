import type {
  AIArtifact,
  Article,
  ArticleCategory,
  ArticleEmbed,
  ArticleLocation,
  ArticleMedia,
  ArticlePlace,
  ArticleRevision,
  ArticleTag,
  ArticleCollection,
  Collection,
  Ranking,
  SearchWord,
  Author,
  Category,
  Location,
  LocationName,
  MediaAsset,
  Place,
  Route,
  SourceReference,
  Tag,
  TravelFact,
  TravelRoute,
  ArticleKnowledge,
  NoteRelatedArticle,
} from "@tomokichi/domain";

/**
 * The whole public content graph in one plain object.
 *
 * The public site is built from this rather than from a live database, which is
 * what makes static generation possible and keeps Astro unaware of D1
 * (docs/adr/0006-build-time-content-snapshot.md). It is also exactly what
 * `pnpm export:data` writes to disk.
 */
export interface ContentSnapshot {
  readonly adPolicy?: { readonly adsEnabled: boolean; readonly anchorExperimentEnabled: boolean };
  readonly monetization?: readonly import("@tomokichi/contracts").PublicMonetization[];
  /** The affiliate registry's public part. Absent in archives from before it. */
  readonly affiliateProviders?: readonly import("@tomokichi/contracts").PublicAffiliateProvider[];
  readonly generatedAt: string;
  readonly articles: readonly Article[];
  readonly revisions: readonly ArticleRevision[];
  readonly embeds: readonly ArticleEmbed[];
  readonly routes: readonly Route[];
  readonly locations: readonly Location[];
  readonly locationNames: readonly LocationName[];
  readonly places: readonly Place[];
  readonly categories: readonly Category[];
  readonly tags: readonly Tag[];
  readonly collections: readonly Collection[];
  /** Optional so archives written before rankings existed still read. */
  readonly rankings?: readonly Ranking[];
  /** Search-only readings and spellings; optional so older archives still read. */
  readonly searchWords?: readonly SearchWord[];
  readonly authors: readonly Author[];
  readonly media: readonly MediaAsset[];
  readonly mediaSlugAliases?: readonly { slug: string; mediaId: string }[];
  readonly mediaHashes?: readonly { sha256: string; mediaId: string }[];
  readonly articleMedia: readonly ArticleMedia[];
  readonly articleLocations: readonly ArticleLocation[];
  readonly articlePlaces: readonly ArticlePlace[];
  readonly articleCategories: readonly ArticleCategory[];
  readonly articleTags: readonly ArticleTag[];
  readonly articleCollections: readonly ArticleCollection[];
  readonly noteRelatedArticles?: readonly NoteRelatedArticle[];
  readonly aiArtifacts: readonly AIArtifact[];
  readonly sources: readonly SourceReference[];
  readonly travelRoutes: readonly TravelRoute[];
  readonly travelFacts: readonly TravelFact[];
  readonly articleKnowledge: readonly ArticleKnowledge[];
}

export const EMPTY_SNAPSHOT: ContentSnapshot = {
  generatedAt: "1970-01-01T00:00:00.000Z",
  articles: [],
  revisions: [],
  embeds: [],
  routes: [],
  locations: [],
  locationNames: [],
  places: [],
  categories: [],
  tags: [],
  collections: [],
  authors: [],
  media: [],
  articleMedia: [],
  articleLocations: [],
  articlePlaces: [],
  articleCategories: [],
  articleTags: [],
  articleCollections: [],
  noteRelatedArticles: [],
  aiArtifacts: [],
  sources: [],
  travelRoutes: [],
  travelFacts: [],
  articleKnowledge: [],
};
