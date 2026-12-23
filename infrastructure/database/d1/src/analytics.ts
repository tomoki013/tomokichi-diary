import {
  affiliateProviderHosts,
  type AffiliateProvider,
  type AnalyticsArticleLabel,
} from "@tomokichi/contracts";
import type { SqlDatabase } from "./sql.js";

/**
 * What Tomokichi Analytics reads about articles through the content catalog
 * (apps/api/src/analytics-catalog.ts). The analytics data itself lives on the
 * platform; the D1 analytics_* tables are no longer written (2026-12-09).
 */
/** Published title, canonical path, first publication and tag names, for naming and classifying articles. */
export async function analyticsArticleLabels(db: SqlDatabase, ids: readonly string[]) {
  const labels = new Map<string, AnalyticsArticleLabel>();
  if (!ids.length) return labels;
  const rows = await db
    .prepare(
      `SELECT a.id,a.published_at AS publishedAt,r.title,
         (SELECT path FROM routes WHERE target_type='article' AND target_id=a.id AND is_canonical=1 ORDER BY path LIMIT 1) AS path,
         (SELECT json_group_array(t.name) FROM publication_metadata m, json_each(m.metadata,'$.tags') j
            JOIN tags t ON t.id=json_extract(j.value,'$.tagId') WHERE m.revision_id=r.id) AS tags
       FROM articles a LEFT JOIN article_revisions r ON r.id=a.published_revision_id
       WHERE a.id IN (SELECT value FROM json_each(?))`,
    )
    .bind(JSON.stringify(ids))
    .all<{
      id: string;
      publishedAt: string | null;
      title: string | null;
      path: string | null;
      tags: string | null;
    }>();
  for (const row of rows)
    labels.set(row.id, {
      title: row.title,
      path: row.path,
      publishedAt: row.publishedAt,
      tags: row.tags ? (JSON.parse(row.tags) as string[]) : [],
    });
  return labels;
}
/**
 * Hosts of affiliate links: the registry's (any provider past draft, so a
 * partnership that ended keeps its history), then any other host an offer
 * links to, whatever its status. Never the URLs.
 */
export async function analyticsAffiliateHosts(db: SqlDatabase) {
  const rows = await db
    .prepare(
      "SELECT json_extract(payload,'$.provider') AS provider,json_extract(payload,'$.url') AS url FROM affiliate_offers",
    )
    .all<{ provider: string | null; url: string | null }>();
  const providers = await db
    .prepare("SELECT payload FROM affiliate_providers WHERE status<>'draft' ORDER BY id")
    .all<{ payload: string }>();
  const hosts = new Map<string, string>();
  for (const row of providers) {
    const provider = JSON.parse(row.payload) as AffiliateProvider;
    for (const host of affiliateProviderHosts(provider)) hosts.set(host, provider.eventName);
  }
  for (const row of rows) {
    if (!URL.canParse(row.url ?? "")) continue;
    const host = new URL(row.url!).hostname.toLowerCase();
    if (!hosts.has(host)) hosts.set(host, row.provider ?? host);
  }
  return [...hosts].map(([host, provider]) => ({ host, provider }));
}
