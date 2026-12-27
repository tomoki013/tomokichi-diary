import columnEntries from "../../content/columns.json";
import menuEntries from "../../content/menus.json";
import newsEntries from "../../content/news.json";
import storeEntries from "../../content/stores.json";
import { toColumns, toMenus, toNews, toStores } from "./content";
import type { ColumnLink, Menu, News, Store } from "./types";

/** Orders by each key in turn, ascending; give a negated number for descending. */
function by<T>(...keys: ((item: T) => string | number)[]) {
  return (a: T, b: T): number => {
    for (const key of keys) {
      const [x, y] = [key(a), key(b)];
      if (x !== y) return x < y ? -1 : 1;
    }
    return 0;
  };
}

const newest = (date: string) => -Date.parse(date);

const menus: Menu[] = toMenus(menuEntries).toSorted(
  by(
    (m) => -Number(m.tasted),
    (m) => -(m.popularity ?? 0),
    (m) => m.nameJa,
  ),
);
const stores: Store[] = toStores(storeEntries).toSorted(
  by(
    (s) => s.country,
    (s) => s.city,
    (s) => -Number(s.editorPick),
    (s) => s.name,
  ),
);
const news: News[] = toNews(newsEntries).toSorted(by((n) => newest(n.publishedAt)));
const columns: ColumnLink[] = toColumns(columnEntries).toSorted(
  by(
    (c) => c.sortOrder,
    (c) => newest(c.publishedAt),
  ),
);

/** Every read the site makes, from the files in `content/`. */
export const content = {
  menus: () => menus,
  menu: (slug: string) => menus.find((m) => m.slug === slug) ?? null,
  stores: () => stores,
  store: (slug: string) => stores.find((s) => s.slug === slug) ?? null,
  news: (limit = 100) => news.slice(0, limit),
  newsItem: (slug: string) => news.find((n) => n.slug === slug) ?? null,
  columns: () => columns,
};
