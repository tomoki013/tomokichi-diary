import { contentChangedAtOf } from "@tomokichi/domain";
import { publicMonetizationOnly } from "@tomokichi/data";
import {
  hasAffiliatePolicyMarker,
  publicAffiliateProviders,
  renderAffiliatePolicy,
} from "@tomokichi/contracts";
import type { AppContext } from "../../context.js";
import type { ContentSnapshot } from "@tomokichi/data";
import { canonicalImageLinks } from "./media-links.js";
import { membershipsByArticle, resolveJourneyMemberships } from "../../read/journey-memberships.js";

export async function loadContentSnapshot(ctx: AppContext): Promise<ContentSnapshot> {
  const { repos } = ctx;
  // Every read goes out at once and none depends on another's result, so a
  // remote database answers the whole snapshot in a single batch rather than
  // one round trip per article. The per-article lists are regrouped below in
  // the order the per-article queries used to return them.
  const articles = await repos.articles.listAll();
  // Only revisions the site can render are pulled: drafts stay out of the
  // snapshot so an unpublished edit can never leak into a build.
  const revisionIds = articles.map((a) => a.publishedRevisionId).filter((id) => id !== null);
  // Every revision of a published article, to date its last content change.
  const historyRead = repos.revisions.listByArticles(
    articles.filter((a) => a.publishedRevisionId !== null).map((a) => a.id),
  );
  const [
    revisionList,
    embedList,
    media,
    mediaSlugAliases,
    mediaHashes,
    usages,
    routes,
    locations,
    locationNames,
    places,
    categories,
    tags,
    collections,
    rankings,
    searchWords,
    authors,
    articleLocations,
    articlePlaces,
    articleCategories,
    articleTags,
    articleCollections,
    noteRelatedArticles,
    sources,
    travelRoutes,
    travelFacts,
    articleKnowledge,
    publicationMetadata,
    adSettings,
    offers,
    providers,
  ] = await Promise.all([
    repos.revisions.listByIds(revisionIds),
    repos.embeds.listByRevisions(revisionIds),
    repos.media.listAll(),
    repos.media.listSlugAliases(),
    repos.media.listHashes(),
    repos.media.listAllUsages(),
    repos.routes.listAll(),
    repos.locations.listAll(),
    repos.locations.listNames(),
    repos.places.listAll(),
    repos.taxonomy.listCategories(),
    repos.taxonomy.listTags(),
    repos.collections.listAll(),
    repos.rankings.listAll(),
    repos.searchWords.listAll(),
    repos.authors.listAll(),
    repos.relations.listArticleLocations(),
    repos.relations.listArticlePlaces(),
    repos.relations.listArticleCategories(),
    repos.relations.listArticleTags(),
    repos.collections.listMemberships(),
    repos.relations.listNoteRelatedArticles(),
    repos.knowledge.listSources(),
    repos.knowledge.listTravelRoutes(),
    repos.knowledge.listTravelFacts(),
    repos.knowledge.listArticleKnowledge(),
    repos.publicationMetadata.listAll(),
    repos.monetization.settings(),
    repos.monetization.offers(),
    repos.affiliateProviders.list(),
  ]);
  const history = await historyRead;
  const publishedIds = new Set<string>(
    articles.filter((a) => a.publishedRevisionId !== null).map((a) => a.id),
  );
  const historyByArticle = new Map<string, (typeof history)[number][]>();
  for (const revision of history)
    historyByArticle.set(revision.articleId, [
      ...(historyByArticle.get(revision.articleId) ?? []),
      revision,
    ]);
  const revisionById = new Map(revisionList.map((revision) => [revision.id, revision]));
  const revisions = revisionIds.flatMap((id) => revisionById.get(id) ?? []);
  const embeds = revisions.flatMap((revision) =>
    embedList.filter((embed) => embed.revisionId === revision.id),
  );
  const usagesByArticle = new Map<string, (typeof usages)[number][]>();
  for (const usage of usages)
    usagesByArticle.set(usage.articleId, [...(usagesByArticle.get(usage.articleId) ?? []), usage]);
  const articleMedia = articles.flatMap((article) => usagesByArticle.get(article.id) ?? []);

  // The affiliate policy names its programs with a marker. The build writes the
  // registry in, so a change needs a rebuild and never a new revision; the page
  // is dated by whichever changed last, its text or the list.
  const pages = new Set<string>(articles.filter((a) => a.kind === "page").map((a) => a.id));
  const listChangedAt = providers
    .flatMap((p) => p.policyUpdatedAt ?? [])
    .toSorted()
    .at(-1);
  const isPolicy = (revision: (typeof revisions)[number]) =>
    pages.has(revision.articleId) && hasAffiliatePolicyMarker(revision.bodyMarkdown);
  const datedAt = (revision: (typeof revisions)[number]) => {
    const changed =
      contentChangedAtOf(historyByArticle.get(revision.articleId) ?? [], revision.id) ??
      revision.createdAt;
    return isPolicy(revision) && listChangedAt && listChangedAt > changed
      ? (listChangedAt as typeof changed)
      : changed;
  };

  const affiliateProviders = publicAffiliateProviders(providers);
  const snapshot: ContentSnapshot = {
    affiliateProviders,
    adPolicy: {
      adsEnabled: adSettings.adsEnabled,
      anchorExperimentEnabled: adSettings.anchorExperimentEnabled ?? true,
    },
    generatedAt: ctx.clock.now(),
    articles,
    // Revisions are never mutated in D1; only what the build reads is rewritten.
    // A published revision is dated by when its reader-visible content last
    // changed, so a revision saved only for ads or tags does not read as an
    // update (publicModifiedAt, the sitemap and structured data use it).
    revisions: revisions.map((revision) => ({
      ...revision,
      createdAt: datedAt(revision),
      bodyMarkdown: canonicalImageLinks(
        isPolicy(revision)
          ? renderAffiliatePolicy(revision.bodyMarkdown, providers)
          : revision.bodyMarkdown,
        media,
        mediaSlugAliases,
      ),
    })),
    embeds,
    routes,
    locations,
    locationNames,
    places,
    categories,
    tags,
    // A series' music reaches the build only while it is switched on; a
    // URL kept for later stays in the database.
    collections: collections.map((collection) => ({
      ...collection,
      themeMusic: collection.themeMusic?.enabled ? collection.themeMusic : null,
    })),
    // A pick whose article is not published would point the build at nothing.
    rankings: rankings.map((ranking) => ({
      ...ranking,
      picks: ranking.picks.filter((pick) => publishedIds.has(pick.articleId)),
    })),
    searchWords,
    authors,
    media,
    mediaSlugAliases,
    mediaHashes,
    articleMedia,
    articleLocations,
    articlePlaces,
    articleCategories,
    articleTags,
    articleCollections,
    noteRelatedArticles,
    aiArtifacts: [],
    sources,
    travelRoutes,
    travelFacts,
    articleKnowledge: articleKnowledge.filter((knowledge) =>
      revisionIds.includes(knowledge.revisionId),
    ),
  };
  const published = new Map(publicationMetadata.map((entry) => [entry.revisionId, entry.metadata]));
  const metadataByArticle = new Map(
    articles.flatMap((article) => {
      const metadata = article.publishedRevisionId
        ? published.get(article.publishedRevisionId)
        : null;
      return metadata ? [[article.id, metadata] as const] : [];
    }),
  );
  const frozen = new Set(metadataByArticle.keys());
  const replace = <T extends { articleId: string }>(
    current: readonly T[],
    saved: (m: import("../../ports/repositories.js").PublishedArticleMetadata) => readonly T[],
  ): readonly T[] => [
    ...current.filter((row) => !frozen.has(row.articleId as import("@tomokichi/domain").ArticleId)),
    ...[...metadataByArticle.values()].flatMap((m) => saved(m)),
  ];
  const knownJourneys = new Set(collections.filter((c) => c.kind === "journey").map((c) => c.id));
  const memberships = replace(snapshot.articleCollections, (m) => m.collections);
  const groupedMemberships = membershipsByArticle(memberships);
  const monetization = publicMonetizationOnly(
    [...metadataByArticle.values()].flatMap((m) => (m.monetization ? [m.monetization] : [])),
    affiliateProviders,
  );
  // Old publication snapshots predate click attribution. Only an exact,
  // unambiguous match can associate one of their public links with an offer.
  for (const config of monetization) {
    for (const placement of config.affiliates ?? []) {
      if (placement.trackingOfferId) continue;
      const matching = offers.filter(
        (offer) => offer.provider === placement.provider && offer.url === placement.url,
      );
      if (matching.length === 1) placement.trackingOfferId = matching[0]!.id;
    }
  }
  return {
    ...snapshot,
    monetization,
    articles: articles.map((a) => ({
      ...a,
      experienceTags: metadataByArticle.get(a.id)?.experienceTags ?? a.experienceTags,
    })),
    articleMedia: replace(snapshot.articleMedia, (m) => m.media),
    articleLocations: replace(snapshot.articleLocations, (m) => m.locations),
    articlePlaces: replace(snapshot.articlePlaces, (m) => m.places),
    articleCategories: replace(snapshot.articleCategories, (m) => m.categories),
    articleTags: replace(snapshot.articleTags, (m) => m.tags),
    articleCollections: articles.flatMap((article) =>
      resolveJourneyMemberships(
        groupedMemberships.get(article.id) ?? [],
        article.id,
        article.kind === "article" && article.publishedRevisionId
          ? revisionById.get(article.publishedRevisionId)?.journeyIds
          : undefined,
        knownJourneys,
      ),
    ),
    noteRelatedArticles: [
      ...(snapshot.noteRelatedArticles ?? []).filter(
        (relation) =>
          !frozen.has(relation.noteId) &&
          publishedIds.has(relation.noteId) &&
          publishedIds.has(relation.articleId),
      ),
      ...[...metadataByArticle.values()].flatMap((metadata) =>
        (metadata.noteRelatedArticles ?? []).filter((relation) =>
          publishedIds.has(relation.articleId),
        ),
      ),
    ],
  };
}
