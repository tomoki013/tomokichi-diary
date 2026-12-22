export interface ArticleVersion {
  id: string;
  updatedAt: string;
}

/**
 * Articles the seed would take back in time: the database holds a newer edit
 * than the export. D1 is where articles are edited, so an old export must not
 * quietly replace them.
 */
export function articlesNewerThanExport(
  exported: readonly ArticleVersion[],
  current: readonly ArticleVersion[],
): string[] {
  const seeded = new Map(exported.map((article) => [article.id, Date.parse(article.updatedAt)]));
  return current
    .filter((article) => {
      const at = seeded.get(article.id);
      // An unreadable date counts as newer: refusing is the safe answer.
      return at !== undefined && !(Date.parse(article.updatedAt) <= at);
    })
    .map((article) => article.id);
}
