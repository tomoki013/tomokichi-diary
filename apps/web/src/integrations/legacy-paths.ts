import type { Route } from "@tomokichi/domain";

/**
 * Article addresses the sites before 2026-05 used, as Search Console recorded
 * them (2025-09-29 to 2026-05-01). They were mixed case; the routes are lower
 * case and static assets match case exactly, so each one answered 404.
 */
const MIXED_CASE = [
  "Airport-Access-Athens",
  "Airport-Access-DonMuang",
  "Airport-Access-Kansai",
  "Airport-Access-Santorini",
  "Airport-Access-Suvarnabhumi",
  "Arabic-Number",
  "Bankok-Sandaijiin",
  "Bathing-Ganga",
  "France1",
  "Howtoget-AbuSimbel-from-Asuwan",
  "Howtoget-Mirador-del-Valle",
  "India1",
  "Oia-Sunset-Guide",
  "Paris-Navigo-Easy",
  "Paris-Restraunt",
  "Route-of-Arrival-to-ARL-at-Suvarnabhumi",
  "Santorini-Tourism",
  "Santorini-Transportation",
  "Spain-Restaurant",
  "Sunset1",
  "Thai-Traditional-Massage",
  "Thai3",
  "Thai4",
  "Trip_com-Lounge-Benefits",
  "Wat-Arun",
];

/** Old addresses whose article got another slug. */
const RENAMED: Readonly<Record<string, string>> = {
  "AshuminaPilgrimage-in-Spain": "ashumina-pilgrimage-in-spain",
  "ashuminapilgrimage-in-spain": "ashumina-pilgrimage-in-spain",
};

/**
 * `_redirects` lines for the old addresses. One is written only while its
 * article has a route (following that route if it moved on) and nothing else
 * is served at the old address, so a retired article keeps answering 404.
 */
export function legacyPathRedirects(routes: readonly Route[]): string[] {
  const byPath = new Map(routes.map((route) => [route.path as string, route]));
  const moves = [
    ...MIXED_CASE.map((slug) => [slug, slug.toLowerCase()] as const),
    ...Object.entries(RENAMED),
  ];
  return moves.flatMap(([from, to]) => {
    const route = byPath.get(`/posts/${to}`);
    if (!route || byPath.has(`/posts/${from}`)) return [];
    const target = route.targetType === "redirect" ? route.redirectTo : route.path;
    return target ? [`/posts/${from} ${target} 301`] : [];
  });
}
