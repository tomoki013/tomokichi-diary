import type { APIRoute } from "astro";
import { COUNTRY_LABEL, TEA_LABEL } from "../lib/labels";
import { repo } from "../lib/repo";
import { searchAll } from "../lib/search";
import { absoluteUrl } from "../lib/seo";
import { SITE } from "../lib/site";
import type { RegionNote } from "../lib/types";

const byCountry = (notes: RegionNote[]) =>
  notes.map(({ country, note }) => ({ country: COUNTRY_LABEL[country], note }));

/** The /search page as data, for the WebMCP tools. The same public rows, nothing more. */
export const GET: APIRoute = async ({ url }) => {
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 50);
  if (q === "") return Response.json({ error: "q is required" }, { status: 400 });
  const data = repo();
  const [menus, stores, news, columns] = await Promise.all([
    data.menus(),
    data.stores(),
    data.news(),
    data.columns(),
  ]);
  const found = searchAll(q, { menus, stores, news, columns });
  return Response.json(
    {
      query: q,
      disclaimer: SITE.disclaimer,
      total: found.total,
      menus: found.menus.map((menu) => ({
        name: menu.nameJa,
        nameZh: menu.nameZh,
        nameEn: menu.nameEn,
        summary: menu.shortDescription,
        tea: TEA_LABEL[menu.teaBase],
        prices: byCountry(menu.priceNotes),
        tastedByEditor: menu.tasted,
        checkedAt: menu.checkedAt,
        url: absoluteUrl(`/menu/${menu.slug}`),
      })),
      stores: found.stores.map((store) => ({
        name: store.name,
        country: COUNTRY_LABEL[store.country],
        city: store.city,
        area: store.area,
        openingHours: store.openingHours,
        access: store.access,
        visitedByEditor: store.visited,
        checkedAt: store.checkedAt,
        url: absoluteUrl(`/stores/${store.slug}`),
      })),
      news: found.news.map((item) => ({
        title: item.title,
        summary: item.summary,
        verification: item.verificationStatus,
        publishedAt: item.publishedAt,
        url: absoluteUrl(`/news/${item.slug}`),
      })),
      reports: found.columns.map(({ title, excerpt, url: link }) => ({
        title,
        excerpt,
        url: link,
      })),
    },
    { headers: { "Cache-Control": "public, max-age=60, s-maxage=300" } },
  );
};
