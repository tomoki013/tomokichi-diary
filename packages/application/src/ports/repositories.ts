import type { AffiliateProviderRepository, MonetizationRepository } from "./monetization.js";
import type {
  Instant,
  AIArtifact,
  Article,
  ArticleCategory,
  ArticleEmbed,
  ArticleId,
  ArticleLocation,
  ArticleMedia,
  ArticlePlace,
  ArticleRevision,
  RevisionStamp,
  ArticleTag,
  NoteRelatedArticle,
  ArticleCollection,
  Collection,
  CollectionId,
  Ranking,
  SearchWord,
  RankingId,
  ContactMessage,
  ContactMessageId,
  ContactMessageStatus,
  Author,
  AuthorId,
  Category,
  CategoryId,
  Locale,
  Location,
  LocationId,
  LocationName,
  MediaAsset,
  MediaId,
  Place,
  PlaceId,
  RevisionId,
  Route,
  RoutePath,
  Slug,
  Tag,
  TagId,
  SourceReference,
  TravelFact,
  TravelRoute,
  ArticleKnowledge,
} from "@tomokichi/domain";

/**
 * Ports, not abstractions for their own sake: each one exists because a use
 * case needs to reach outside the Core. Query shapes stay coarse so an adapter
 * can satisfy them with one statement.
 */

export interface ArticleRepository {
  findById(id: ArticleId): Promise<Article | null>;
  findBySlug(slug: Slug, locale: Locale): Promise<Article | null>;
  listAll(): Promise<readonly Article[]>;
  save(article: Article): Promise<void>;
  delete(id: ArticleId): Promise<void>;
}

export interface ArticleLikeRepository {
  count(articleId: ArticleId): Promise<number>;
  /** Every article that has at least one like, with its count. */
  countAll(): Promise<
    readonly {
      readonly articleId: ArticleId;
      readonly count: number;
      readonly lastLikedAt: string;
    }[]
  >;
  /** Distinct (hashed) browsers that have liked anything. */
  countVisitors(): Promise<number>;
  /** Newest first. */
  listRecent(
    limit: number,
  ): Promise<readonly { readonly articleId: ArticleId; readonly createdAt: string }[]>;
  has(articleId: ArticleId, visitorHash: string): Promise<boolean>;
  add(articleId: ArticleId, visitorHash: string, createdAt: string): Promise<void>;
  remove(articleId: ArticleId, visitorHash: string): Promise<void>;
}

/** Likes on a single photograph, the same shape as article likes. */
export interface MediaLikeRepository {
  count(mediaId: MediaId): Promise<number>;
  /** Every photograph that has at least one like, with its count. */
  countAll(): Promise<readonly { readonly mediaId: MediaId; readonly count: number }[]>;
  has(mediaId: MediaId, visitorHash: string): Promise<boolean>;
  add(mediaId: MediaId, visitorHash: string, createdAt: string): Promise<void>;
  remove(mediaId: MediaId, visitorHash: string): Promise<void>;
}

export interface RevisionRepository {
  findById(id: RevisionId): Promise<ArticleRevision | null>;
  /** One query for any number of ids; the order of the result is unspecified. */
  listByIds(ids: readonly RevisionId[]): Promise<readonly ArticleRevision[]>;
  findLatest(articleId: ArticleId): Promise<ArticleRevision | null>;
  listByArticle(articleId: ArticleId): Promise<readonly ArticleRevision[]>;
  /** Every revision of these articles in one query, for dating content changes. */
  listByArticles(articleIds: readonly ArticleId[]): Promise<readonly ArticleRevision[]>;
  /** Every revision without its body: enough to title an article and date its changes. */
  listStamps(): Promise<readonly RevisionStampRecord[]>;
  /** Stores fingerprints computed for revisions saved before they were kept. */
  recordFingerprints(
    entries: readonly { readonly id: RevisionId; readonly readerFingerprint: string }[],
  ): Promise<void>;
  /** Saves the revision with its `readerFingerprint`. */
  save(revision: ArticleRevision): Promise<void>;
}

export interface RevisionStampRecord extends RevisionStamp {
  readonly id: RevisionId;
  readonly articleId: ArticleId;
  readonly title: string;
  readonly journeyIds?: ArticleRevision["journeyIds"];
}

export interface EmbedRepository {
  listByRevision(revisionId: RevisionId): Promise<readonly ArticleEmbed[]>;
  /** One query for any number of revisions, each revision's embeds in stored order. */
  listByRevisions(revisionIds: readonly RevisionId[]): Promise<readonly ArticleEmbed[]>;
  replaceForRevision(revisionId: RevisionId, embeds: readonly ArticleEmbed[]): Promise<void>;
}

export interface RouteRepository {
  findByPath(path: RoutePath): Promise<Route | null>;
  listAll(): Promise<readonly Route[]>;
  save(route: Route): Promise<void>;
  delete(path: RoutePath): Promise<void>;
}

export interface LocationRepository {
  listAll(): Promise<readonly Location[]>;
  listNames(): Promise<readonly LocationName[]>;
  findById(id: LocationId): Promise<Location | null>;
  save(location: Location, names: readonly LocationName[]): Promise<void>;
}

export interface PlaceRepository {
  listAll(): Promise<readonly Place[]>;
  findById(id: PlaceId): Promise<Place | null>;
  save(place: Place): Promise<void>;
}

export interface MediaRepository {
  findById(id: MediaId): Promise<MediaAsset | null>;
  findBySha256(sha256: string): Promise<MediaAsset | null>;
  listAll(): Promise<readonly MediaAsset[]>;
  save(asset: MediaAsset): Promise<void>;
  findBySlug(slug: string): Promise<MediaAsset | null>;
  updateSlug(id: MediaId, slug: string | null): Promise<void>;
  setAiGenerated(id: MediaId, aiGenerated: boolean): Promise<void>;
  reserveUpload(asset: MediaAsset): Promise<boolean>;
  completeUpload(asset: MediaAsset): Promise<void>;
  releaseUpload(sha256: string, id: MediaId): Promise<void>;
  listPendingUploads(): Promise<readonly MediaAsset[]>;
  listSlugAliases(): Promise<readonly { slug: string; mediaId: string }[]>;
  listHashes(): Promise<readonly { sha256: string; mediaId: string }[]>;
  registerHash(id: MediaId, sha256: string): Promise<MediaAsset>;
  hashStatus(): Promise<{ total: number; verified: number; pending: number; uploads: number }>;
  listForArticle(articleId: ArticleId): Promise<readonly ArticleMedia[]>;
  /** Every article's usages, grouped by article and in `listForArticle` order within each. */
  listAllUsages(): Promise<readonly ArticleMedia[]>;
  replaceForArticle(articleId: ArticleId, media: readonly ArticleMedia[]): Promise<void>;
}

export interface TaxonomyRepository {
  listCategories(): Promise<readonly Category[]>;
  listTags(): Promise<readonly Tag[]>;
  findCategoryById(id: CategoryId): Promise<Category | null>;
  findTagById(id: TagId): Promise<Tag | null>;
  saveCategory(category: Category): Promise<void>;
  saveTag(tag: Tag): Promise<void>;
}

export interface RelationRepository {
  listArticleLocations(): Promise<readonly ArticleLocation[]>;
  listArticlePlaces(): Promise<readonly ArticlePlace[]>;
  listArticleCategories(): Promise<readonly ArticleCategory[]>;
  listArticleTags(): Promise<readonly ArticleTag[]>;
  listNoteRelatedArticles(): Promise<readonly NoteRelatedArticle[]>;
  replaceNoteRelatedArticles(
    noteId: ArticleId,
    relations: readonly NoteRelatedArticle[],
  ): Promise<void>;
  replaceForArticle(
    articleId: ArticleId,
    relations: {
      locations: readonly ArticleLocation[];
      places: readonly ArticlePlace[];
      categories: readonly ArticleCategory[];
      tags: readonly ArticleTag[];
      noteRelatedArticles?: readonly NoteRelatedArticle[];
    },
  ): Promise<void>;
}

export interface CollectionRepository {
  listAll(): Promise<readonly Collection[]>;
  findById(id: CollectionId): Promise<Collection | null>;
  save(collection: Collection): Promise<void>;
  listMemberships(): Promise<readonly ArticleCollection[]>;
  replaceForArticle(articleId: ArticleId, memberships: readonly ArticleCollection[]): Promise<void>;
  replaceSeriesForArticle(
    articleId: ArticleId,
    memberships: readonly ArticleCollection[],
  ): Promise<void>;
}

/** The home page's rankings. Never deleted: an empty one is simply not shown. */
export interface RankingRepository {
  listAll(): Promise<readonly Ranking[]>;
  findById(id: RankingId): Promise<Ranking | null>;
  save(ranking: Ranking): Promise<void>;
}

/** Messages received before the contact form moved to the inquiry platform. */
export interface ContactMessageRepository {
  save(message: ContactMessage): Promise<void>;
  list(limit: number): Promise<readonly ContactMessage[]>;
  setStatus(id: ContactMessageId, status: ContactMessageStatus): Promise<void>;
  countUnread(): Promise<number>;
}

/** Contacts the inquiry platform does not have yet, as the API sealed them. */
export interface ContactOutboxRepository {
  add(row: SealedContact): Promise<void>;
  /** Oldest first. */
  list(limit: number): Promise<readonly SealedContact[]>;
  remove(id: string): Promise<void>;
}

export interface SealedContact {
  readonly id: string;
  readonly sealed: string;
  readonly createdAt: Instant;
}

export interface AuthorRepository {
  findById(id: AuthorId): Promise<Author | null>;
  listAll(): Promise<readonly Author[]>;
  save(author: Author): Promise<void>;
}

export interface AIArtifactRepository {
  listForEntity(
    entityType: AIArtifact["entityType"],
    entityId: string,
  ): Promise<readonly AIArtifact[]>;
  save(artifact: AIArtifact): Promise<void>;
}

export interface KnowledgeRepository {
  listSources(): Promise<readonly SourceReference[]>;
  listTravelRoutes(): Promise<readonly TravelRoute[]>;
  listTravelFacts(): Promise<readonly TravelFact[]>;
  listArticleKnowledge(): Promise<readonly ArticleKnowledge[]>;
  saveSource(source: SourceReference): Promise<void>;
  saveTravelRoute(route: TravelRoute): Promise<void>;
  saveTravelFact(fact: TravelFact): Promise<void>;
  /** Removes a fact that was never verified; references to it are the caller's to clear. */
  deleteTravelFact(id: TravelFact["id"]): Promise<void>;
  saveArticleKnowledge(knowledge: ArticleKnowledge): Promise<void>;
}

export interface PublishedArticleMetadata {
  monetization?: import("@tomokichi/domain").PublicMonetization;
  media: readonly ArticleMedia[];
  locations: readonly ArticleLocation[];
  places: readonly ArticlePlace[];
  categories: readonly ArticleCategory[];
  tags: readonly ArticleTag[];
  collections: readonly ArticleCollection[];
  experienceTags: Article["experienceTags"];
  noteRelatedArticles?: readonly NoteRelatedArticle[];
}
export interface PublicationMetadataRepository {
  listAll(): Promise<readonly { revisionId: RevisionId; metadata: PublishedArticleMetadata }[]>;
  /** Only these revisions' metadata, in one query. */
  listByRevisions(
    revisionIds: readonly RevisionId[],
  ): Promise<readonly { revisionId: RevisionId; metadata: PublishedArticleMetadata }[]>;
  save(revisionId: RevisionId, metadata: PublishedArticleMetadata): Promise<void>;
}

/** The search-only word list, always read and written whole. */
export interface SearchWordRepository {
  listAll(): Promise<readonly SearchWord[]>;
  replaceAll(words: readonly SearchWord[]): Promise<void>;
}

/** Everything a use case may reach for, assembled at the composition root. */
export interface Repositories {
  readonly monetization: MonetizationRepository;
  readonly affiliateProviders: AffiliateProviderRepository;
  readonly articles: ArticleRepository;
  readonly publicationMetadata: PublicationMetadataRepository;
  readonly articleLikes: ArticleLikeRepository;
  readonly mediaLikes: MediaLikeRepository;
  readonly revisions: RevisionRepository;
  readonly embeds: EmbedRepository;
  readonly routes: RouteRepository;
  readonly locations: LocationRepository;
  readonly places: PlaceRepository;
  readonly media: MediaRepository;
  readonly taxonomy: TaxonomyRepository;
  readonly relations: RelationRepository;
  readonly collections: CollectionRepository;
  readonly rankings: RankingRepository;
  readonly searchWords: SearchWordRepository;
  readonly contactMessages: ContactMessageRepository;
  readonly contactOutbox: ContactOutboxRepository;
  readonly authors: AuthorRepository;
  readonly aiArtifacts: AIArtifactRepository;
  readonly knowledge: KnowledgeRepository;
}
