/**
 * Turns the committed content files (content/*.json) into the site's data. A
 * bad entry throws, so `pnpm test` and the build stop before it is published.
 */
import {
  COLUMN_CATEGORIES,
  COUNTRIES,
  MENU_CATEGORIES,
  MILK_TYPES,
  NEWS_CATEGORIES,
  SWEETNESS,
  TEA_BASES,
  TEMPERATURES,
  VERIFICATION,
  type ColumnLink,
  type Country,
  type Link,
  type Menu,
  type News,
  type RegionNote,
  type Source,
  type Store,
  type Temperature,
} from "./types";

type Json = Record<string, unknown>;

export class ContentError extends Error {}

function need(entry: Json, where: string, key: string): unknown {
  const value = entry[key];
  if (value === undefined) throw new ContentError(`${where}: "${key}" is missing`);
  return value;
}

function str(entry: Json, where: string, key: string): string {
  const value = need(entry, where, key);
  if (typeof value !== "string" || value.trim() === "")
    throw new ContentError(`${where}: "${key}" must be a non-empty string`);
  return value;
}

function opt(entry: Json, where: string, key: string): string | null {
  const value = entry[key];
  if (value === null || value === undefined) return null;
  if (typeof value !== "string")
    throw new ContentError(`${where}: "${key}" must be a string or null`);
  return value;
}

function oneOf<T extends string>(
  entry: Json,
  where: string,
  key: string,
  allowed: readonly T[],
): T {
  const value = str(entry, where, key);
  if (!(allowed as readonly string[]).includes(value))
    throw new ContentError(
      `${where}: "${key}" must be one of ${allowed.join(", ")} (got "${value}")`,
    );
  return value as T;
}

function scale(entry: Json, where: string, key: string): number {
  const value = need(entry, where, key);
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 5)
    throw new ContentError(`${where}: "${key}" must be an integer 1-5`);
  return value;
}

function optScale(entry: Json, where: string, key: string): number | null {
  return entry[key] === null || entry[key] === undefined ? null : scale(entry, where, key);
}

function list<T>(
  entry: Json,
  where: string,
  key: string,
  check: (item: unknown) => item is T,
): T[] {
  const value = entry[key] ?? [];
  if (!Array.isArray(value)) throw new ContentError(`${where}: "${key}" must be an array`);
  if (!value.every(check)) throw new ContentError(`${where}: "${key}" has an invalid item`);
  return value;
}

function date(entry: Json, where: string, key: string): string {
  const value = str(entry, where, key);
  if (!/^\d{4}-\d{2}-\d{2}/.test(value))
    throw new ContentError(`${where}: "${key}" must be an ISO date`);
  return value;
}

function optDate(entry: Json, where: string, key: string): string | null {
  return opt(entry, where, key) === null ? null : date(entry, where, key);
}

function url(value: unknown): boolean {
  if (typeof value !== "string") return false;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

const isCountry = (v: unknown): v is Country =>
  typeof v === "string" && (COUNTRIES as readonly string[]).includes(v);
const isRegionNote = (v: unknown): v is RegionNote =>
  typeof v === "object" &&
  v !== null &&
  isCountry((v as Json).country) &&
  typeof (v as Json).note === "string";
const isLink = (v: unknown): v is Link =>
  typeof v === "object" &&
  v !== null &&
  typeof (v as Json).title === "string" &&
  url((v as Json).url);
const isSource = (v: unknown): v is Source =>
  typeof v === "object" &&
  v !== null &&
  typeof (v as Json).name === "string" &&
  ((v as Json).url === undefined || url((v as Json).url));
const isTemperature = (v: unknown): v is Temperature =>
  (TEMPERATURES as readonly unknown[]).includes(v);
const isString = (v: unknown): v is string => typeof v === "string";

/** Drafts are checked too, and then left out. */
function published<T>(entries: Json[], read: (entry: Json, index: number) => T): T[] {
  return entries.map(read).filter((_, i) => (entries[i]?.status ?? "published") === "published");
}

function unique(values: string[], what: string): void {
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) throw new ContentError(`duplicate ${what}: ${value}`);
    seen.add(value);
  }
}

export function toMenus(entries: Json[]): Menu[] {
  unique(
    entries.map((e) => String(e.slug)),
    "menu slug",
  );
  return published(entries, (e, i) => {
    const where = `menus[${i}]`;
    const slug = str(e, where, "slug");
    if (!/^[a-z0-9-]+$/.test(slug)) throw new ContentError(`${where}: slug must be kebab-case`);
    const tasted = need(e, where, "tasted") === true;
    const rating = e.editorRating ?? null;
    if (!tasted && (rating !== null || opt(e, where, "editorComment") !== null))
      throw new ContentError(`${where}: rating and comment are only for menus the editor tasted`);
    // Sweetness, lightness and popularity are judgements from tasting.
    const sweetness =
      e.sweetness === null || e.sweetness === undefined
        ? null
        : oneOf(e, where, "sweetness", SWEETNESS);
    const lightness = optScale(e, where, "lightness");
    const popularity = optScale(e, where, "popularity");
    if (tasted && (sweetness === null || lightness === null || popularity === null))
      throw new ContentError(`${where}: a tasted menu needs sweetness, lightness and popularity`);
    return {
      id: slug,
      slug,
      nameJa: str(e, where, "nameJa"),
      nameZh: str(e, where, "nameZh"),
      nameEn: opt(e, where, "nameEn"),
      shortDescription: str(e, where, "shortDescription"),
      description: str(e, where, "description"),
      imageKey: opt(e, where, "imageKey"),
      category: oneOf(e, where, "category", MENU_CATEGORIES),
      teaBase: oneOf(e, where, "teaBase", TEA_BASES),
      teaDetail: str(e, where, "teaDetail"),
      milkType: oneOf(e, where, "milkType", MILK_TYPES),
      sweetness,
      lightness,
      popularity,
      temperatures: list(e, where, "temperatures", isTemperature),
      aromaTags: list(e, where, "aromaTags", isString),
      flavorTags: list(e, where, "flavorTags", isString),
      beginnerFriendly: e.beginnerFriendly === true,
      availability: list(e, where, "availability", isRegionNote),
      priceNotes: list(e, where, "priceNotes", isRegionNote),
      recommendedFor: list(e, where, "recommendedFor", isString),
      notRecommendedFor: list(e, where, "notRecommendedFor", isString),
      tasted,
      editorRating: rating === null ? null : scale(e, where, "editorRating"),
      editorComment: opt(e, where, "editorComment"),
      blogLinks: list(e, where, "blogLinks", isLink),
      sources: list(e, where, "sources", isSource),
      checkedAt: optDate(e, where, "checkedAt"),
      updatedAt: date(e, where, "updatedAt"),
    };
  });
}

export function toStores(entries: Json[]): Store[] {
  unique(
    entries.map((e) => String(e.slug)),
    "store slug",
  );
  return published(entries, (e, i) => {
    const where = `stores[${i}]`;
    const slug = str(e, where, "slug");
    const mapUrl = opt(e, where, "mapUrl");
    if (mapUrl !== null && !url(mapUrl)) throw new ContentError(`${where}: mapUrl must be https`);
    return {
      id: slug,
      slug,
      name: str(e, where, "name"),
      nameLocal: opt(e, where, "nameLocal"),
      country: oneOf(e, where, "country", COUNTRIES),
      city: str(e, where, "city"),
      area: str(e, where, "area"),
      address: opt(e, where, "address"),
      openingHours: opt(e, where, "openingHours"),
      access: opt(e, where, "access"),
      mapUrl,
      mapLabel: opt(e, where, "mapLabel"),
      features: list(e, where, "features", isString),
      cautions: list(e, where, "cautions", isString),
      goodFor: list(e, where, "goodFor", isString),
      ordering: opt(e, where, "ordering"),
      editorComment: opt(e, where, "editorComment"),
      visited: e.visited === true,
      visitedOn: optDate(e, where, "visitedOn"),
      editorPick: e.editorPick === true,
      imageKeys: list(e, where, "imageKeys", isString),
      blogLinks: list(e, where, "blogLinks", isLink),
      checkedAt: optDate(e, where, "checkedAt"),
      updatedAt: date(e, where, "updatedAt"),
    };
  });
}

export function toNews(entries: Json[]): News[] {
  unique(
    entries.map((e) => String(e.slug)),
    "news slug",
  );
  return published(entries, (e, i) => {
    const where = `news[${i}]`;
    const slug = str(e, where, "slug");
    const status = oneOf(e, where, "verificationStatus", VERIFICATION);
    const sources = list(e, where, "sources", isSource);
    if (status !== "unverified" && sources.length === 0)
      throw new ContentError(`${where}: official or reported news needs at least one source`);
    return {
      id: slug,
      slug,
      title: str(e, where, "title"),
      summary: str(e, where, "summary"),
      body: str(e, where, "body"),
      category: oneOf(e, where, "category", NEWS_CATEGORIES),
      verificationStatus: status,
      sources,
      coverKey: opt(e, where, "coverKey"),
      publishedAt: date(e, where, "publishedAt"),
      updatedAt: date(e, where, "updatedAt"),
    };
  });
}

export function toColumns(entries: Json[]): ColumnLink[] {
  unique(
    entries.map((e) => String(e.url)),
    "column url",
  );
  return published(entries, (e, i) => {
    const where = `columns[${i}]`;
    const link = str(e, where, "url");
    if (!url(link)) throw new ContentError(`${where}: url must be https`);
    const country = e.country ?? null;
    if (country !== null && !isCountry(country))
      throw new ContentError(`${where}: unknown country`);
    return {
      id: link,
      title: str(e, where, "title"),
      excerpt: str(e, where, "excerpt"),
      url: link,
      category: oneOf(e, where, "category", COLUMN_CATEGORIES),
      country,
      sortOrder: typeof e.sortOrder === "number" ? e.sortOrder : 0,
      publishedAt: date(e, where, "publishedAt"),
      updatedAt: date(e, where, "updatedAt"),
    };
  });
}
