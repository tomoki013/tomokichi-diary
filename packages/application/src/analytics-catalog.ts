import type { Route } from "@tomokichi/domain";

/**
 * How a page address from GA4 or Search Console resolves to an article, for the
 * content catalog Tomokichi Analytics reads (GET /v1/analytics/catalog). The
 * analytics themselves are computed on the platform.
 */
export function normalizeAnalyticsUrl(value: string): string | null {
  try {
    const url = new URL(value, "https://tomokichidiary.com");
    if (
      !["https:", "http:"].includes(url.protocol) ||
      !["tomokichidiary.com", "www.tomokichidiary.com"].includes(url.hostname) ||
      url.port ||
      url.username ||
      url.password
    )
      return null;
    return url.pathname.replace(/\/+$/, "") || "/";
  } catch {
    return null;
  }
}
export function resolveAnalyticsArticle(
  value: string,
  routes: readonly Route[],
): { path: string | null; articleId: string | null } {
  const path = normalizeAnalyticsUrl(value);
  if (!path) return { path: null, articleId: null };
  const byPath = new Map(routes.map((route) => [route.path as string, route]));
  let route = byPath.get(path);
  const visited = new Set<string>();
  while (route?.targetType === "redirect" && route.redirectTo) {
    if (visited.has(route.path)) return { path, articleId: null };
    visited.add(route.path);
    route = byPath.get(route.redirectTo);
  }
  if (route?.targetType !== "article" || !route.targetId) return { path, articleId: null };
  const canonical = routes.find(
    (r) =>
      r.targetType === "article" &&
      r.targetId === route.targetId &&
      r.isCanonical &&
      r.locale === route.locale,
  );
  return { path: canonical?.path ?? route.path, articleId: route.targetId };
}
