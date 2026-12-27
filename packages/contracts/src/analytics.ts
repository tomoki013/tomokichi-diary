/** What the API knows of each article, to name and classify it. */
export interface AnalyticsArticleLabel {
  title: string | null;
  path: string | null;
  publishedAt: string | null;
  tags: string[];
}
