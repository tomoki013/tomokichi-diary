import { resolveAnalyticsArticle } from "@tomokichi/application";
import type { AnalyticsArticleLabel } from "@tomokichi/contracts";
import type { Route } from "@tomokichi/domain";
import {
  analyticsAffiliateHosts,
  analyticsArticleLabels,
  type SqlDatabase,
} from "@tomokichi/infra-d1";

/**
 * Content catalog for Tomokichi Analytics (contract v1, the analytics repo's
 * docs/PROVIDERS.md): the published articles, every route path that resolves to
 * one (canonical, alias or redirect chain), and the hosts affiliate offers link
 * to. It is the only thing the analytics platform learns about the content; no
 * drafts, bodies, URLs of offers or private fields leave the Worker.
 */
export interface AnalyticsCatalog {
  contractVersion: 1;
  generatedAt: string;
  articles: {
    id: string;
    title: string;
    canonicalPath: string;
    publishedAt: string | null;
    tags: string[];
  }[];
  paths: { path: string; articleId: string }[];
  affiliateHosts: { host: string; provider: string }[];
}

/** Pure: the catalog from routes, labels of the articles they reach, and offer hosts. */
export function buildAnalyticsCatalog(
  routes: readonly Route[],
  labels: ReadonlyMap<string, AnalyticsArticleLabel>,
  affiliateHosts: readonly { host: string; provider: string }[],
  now: string,
): AnalyticsCatalog {
  const articles: AnalyticsCatalog["articles"] = [];
  for (const [id, label] of [...labels].toSorted(([a], [b]) => a.localeCompare(b))) {
    // Only published articles with a canonical page: a draft has no title to classify.
    if (!label.title || !label.path?.startsWith("/")) continue;
    articles.push({
      id,
      title: label.title,
      canonicalPath: label.path,
      publishedAt: label.publishedAt,
      tags: label.tags,
    });
  }
  const known = new Set(articles.map((a) => a.id));
  const paths = new Map<string, string>();
  for (const route of routes) {
    const { articleId } = resolveAnalyticsArticle(route.path, routes);
    if (articleId && known.has(articleId) && !paths.has(route.path))
      paths.set(route.path, articleId);
  }
  return {
    contractVersion: 1,
    generatedAt: now,
    articles,
    paths: [...paths]
      .toSorted(([a], [b]) => a.localeCompare(b))
      .map(([path, articleId]) => ({ path, articleId })),
    affiliateHosts: [...affiliateHosts].toSorted((a, b) => a.host.localeCompare(b.host)),
  };
}

/** Reads the live routes, labels and offer hosts from D1 (three reads, no JSON scans of analytics data). */
export async function readAnalyticsCatalog(db: SqlDatabase, now: string) {
  const rows = await db
    .prepare(
      "SELECT id,path,locale,target_type,target_id,is_canonical,redirect_to,redirect_status,is_legacy,noindex FROM routes",
    )
    .all<{
      id: string;
      path: string;
      locale: string;
      target_type: string;
      target_id: string | null;
      is_canonical: number;
      redirect_to: string | null;
      redirect_status: number | null;
      is_legacy: number;
      noindex: number;
    }>();
  const routes = rows.map((r) => ({
    id: r.id,
    path: r.path,
    locale: r.locale,
    targetType: r.target_type,
    targetId: r.target_id,
    isCanonical: Boolean(r.is_canonical),
    redirectTo: r.redirect_to,
    redirectStatus: r.redirect_status,
    isLegacy: Boolean(r.is_legacy),
    noindex: Boolean(r.noindex),
  })) as unknown as Route[];
  const ids = [
    ...new Set(
      routes.filter((r) => r.targetType === "article" && r.targetId).map((r) => r.targetId!),
    ),
  ];
  const [labels, hosts] = await Promise.all([
    analyticsArticleLabels(db, ids),
    analyticsAffiliateHosts(db),
  ]);
  return buildAnalyticsCatalog(routes, labels, hosts, now);
}
