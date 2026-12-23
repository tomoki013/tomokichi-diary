import { beforeEach, expect, it } from "vitest";
import { createTestContext } from "@tomokichi/infra-d1/testing-context";
import {
  createArticle,
  loadContentSnapshot,
  publishArticle,
  updateArticleDraft,
  type AppContext,
} from "@tomokichi/application";
import { buildExportFiles } from "@tomokichi/data";
import {
  defaultArticleMonetization,
  DEFAULT_MONETIZATION_SETTINGS,
  type ArticleId,
  type AuthorId,
  type MediaId,
} from "@tomokichi/domain";
import { createApp } from "../app.js";
import type { Env } from "../env.js";
const authorId = "author-tomokichi" as AuthorId;
const body = `導入文。\n\n## おすすめの回答\n\n${"体験した内容を説明する文章。".repeat(80)}\n\n{{monetization:answer-end}}\n\n続きの文章。`;
let ctx: AppContext;
let app: ReturnType<typeof createApp>;
let id: ArticleId;
const env = { ADMIN_TOKEN: "test" } as Env;
const headers = { authorization: "Bearer test", "content-type": "application/json" };
const op = (name: string, input: unknown = {}, auth = headers) =>
  app.request(
    `/v1/admin/ops/${name}`,
    { method: "POST", headers: auth, body: JSON.stringify(input) },
    env,
  );
/** The old REST paths these cases were written against, as the operations that replaced them. */
async function request(
  path: string,
  value?: unknown,
  method = value === undefined ? "GET" : "PUT",
) {
  const [, area, key] = path.split("/");
  if (area === "settings") return op("ads.saveSettings", { settings: value });
  if (area === "articles")
    return method === "GET"
      ? op("ads.article", { articleId: key })
      : op("ads.saveArticle", { articleId: key, config: value });
  if (area === "offers")
    return method === "DELETE"
      ? op("offer.archive", { offerId: key })
      : op("offer.update", { offer: value });
  throw new Error(`unmapped ${method} ${path}`);
}
beforeEach(async () => {
  ctx = {
    ...(await createTestContext()),
    ids: { next: <T extends string>() => crypto.randomUUID() as T },
  };
  app = createApp({ contextFactory: () => ctx, publishSite: async () => ({ state: "queued" }) });
  const article = await createArticle(ctx, {
    slug: "monetization",
    locale: "ja",
    authorId,
    path: "/posts/monetization",
    draft: {
      title: "体験したおすすめメニューの紹介",
      summary: "実際に訪ねた体験をもとにまとめた記事です。",
      bodyMarkdown: body,
    },
  });
  if (!article.ok) throw new Error("fixture");
  id = article.value.article.id;
  const mediaId = "cover" as MediaId;
  await ctx.repos.media.save({
    id: mediaId,
    storageKey: "cover.jpg",
    mimeType: "image/jpeg",
    width: 300,
    height: 200,
    size: 100,
    sha256: "a".repeat(64),
    createdAt: ctx.clock.now(),
  });
  await ctx.repos.media.replaceForArticle(id, [
    { articleId: id, mediaId, role: "cover", sortOrder: 0, alt: "旅の写真", caption: null },
  ]);
});
it("protects all operations and exposes no public monetization route", async () => {
  for (const name of [
    "ads.overview",
    "ads.article",
    "ads.saveSettings",
    "offer.update",
    "ads.setLayout",
  ]) {
    const response = await op(name, { articleId: id }, { "content-type": "application/json" });
    expect(response.status).toBe(401);
  }
  expect((await app.request("/v1/monetization", {}, env)).status).toBe(404);
});
it("refuses to publish a tracking link with no advertising disclosure marker", async () => {
  const draft = await updateArticleDraft(
    ctx,
    id,
    {
      title: "体験したおすすめメニューの紹介",
      summary: "実際に訪ねた体験をもとにまとめた記事です。",
      bodyMarkdown: `${body}\n\n[予約先](https://www.trip.com/t/FixtureLink)`,
    },
    authorId,
  );
  expect(draft.ok).toBe(true);
  const result = await publishArticle(ctx, id);
  expect(result.ok).toBe(false);
  if (!result.ok) {
    expect(result.errors.some((error) => error.code === "MONETIZATION_INVALID")).toBe(true);
  }
  expect((await ctx.repos.articles.findById(id))?.publishedRevisionId).toBeNull();
});
it("keeps offer content private, archives referenced offers, and retains assignments", async () => {
  const offer = {
    id: "offer-one",
    name: "PRIVATE_OFFER",
    provider: "Agoda",
    category: "宿泊",
    heading: "予約",
    description: "PRIVATE_DESCRIPTION",
    imageUrl: null,
    url: "https://example.com/private-affiliate",
    format: "booking_card",
    notes: "PRIVATE_NOTE",
    status: "draft",
    checkedAt: null,
    updatedAt: null,
  };
  const unregistered = await request("/offers/offer-one", { ...offer, provider: "未選定" });
  expect(unregistered.status).toBe(400);
  expect(await unregistered.text()).toContain("登録されていません");
  expect((await request("/offers/offer-one", offer)).status).toBe(200);
  const config = {
    ...defaultArticleMonetization(),
    placements: [
      ...defaultArticleMonetization().placements,
      {
        key: "answer-end",
        kind: "affiliate",
        position: "marker",
        status: "ready",
        adUnit: "7152502134",
        offerId: "offer-one",
      },
    ],
  };
  expect((await request(`/articles/${id}`, config)).status).toBe(200);
  expect((await publishArticle(ctx, id)).ok).toBe(true);
  const files = JSON.stringify(buildExportFiles(await loadContentSnapshot(ctx)));
  for (const secret of [
    "PRIVATE_OFFER",
    "PRIVATE_DESCRIPTION",
    "PRIVATE_NOTE",
    "private-affiliate",
    "offer-one",
  ])
    expect(files).not.toContain(secret);
  expect((await request("/offers/offer-one", undefined, "DELETE")).status).toBe(200);
  expect((await (await request(`/articles/${id}`)).json()).draft.placements[1].offerId).toBe(
    "offer-one",
  );
  expect((await request("/offers/offer-one", offer)).status).toBe(400);
});
it("rejects unsafe URLs, unsupported statuses and cross-article or missing references", async () => {
  const offer = {
    id: "offer-one",
    name: "案件",
    provider: "",
    category: "",
    heading: "",
    description: "",
    imageUrl: null,
    url: "javascript:alert(1)",
    format: "booking_card",
    notes: "",
    status: "draft",
    checkedAt: null,
  };
  expect((await request("/offers/offer-one", offer)).status).toBe(400);
  expect(
    (await request("/offers/offer-one", { ...offer, url: null, status: "active" })).status,
  ).toBe(400);
  expect(
    (await request("/settings", { ...DEFAULT_MONETIZATION_SETTINGS, affiliateEnabled: true }))
      .status,
  ).toBe(200);
  expect(
    (
      await request(`/articles/${id}`, {
        ...defaultArticleMonetization(),
        experimentId: "other-article",
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await request(`/articles/${id}`, {
        ...defaultArticleMonetization(),
        placements: [
          {
            key: "answer-end",
            kind: "affiliate",
            position: "marker",
            status: "ready",
            adUnit: "7152502134",
            offerId: "missing",
          },
        ],
      })
    ).status,
  ).toBe(400);
  const c = defaultArticleMonetization();
  expect(
    (await request(`/articles/${id}`, { ...c, placements: [...c.placements, ...c.placements] }))
      .status,
  ).toBe(400);
});
it("fixes a misplaced body ad on an unpublished draft so it can be published", async () => {
  const story = `導入文。\n\n## 見どころ\n\n${"体験した内容を説明する文章。".repeat(80)}`;
  const misplaced = `${story}\n\n{{monetization:body-ad}}\n\n![旅の写真](https://example.com/a.jpg)\n\n${"続きの文章を書いています。".repeat(40)}\n\n${"さらに続きの文章です。".repeat(40)}`;
  // The ad fitted when it was placed; a photo added later sits right after it.
  const first = await updateArticleDraft(
    ctx,
    id,
    {
      title: "体験したおすすめメニューの紹介",
      summary: "実際に訪ねた体験をもとにまとめた記事です。",
      bodyMarkdown: `${story}\n\n{{monetization:body-ad}}\n\n${"続きの文章を書いています。".repeat(40)}`,
    },
    authorId,
  );
  expect(first.ok).toBe(true);
  const config = {
    ...defaultArticleMonetization(),
    placements: [
      ...defaultArticleMonetization().placements,
      {
        key: "body-ad",
        kind: "adsense",
        position: "marker",
        status: "ready",
        adUnit: "7152502134",
        offerId: null,
      },
    ],
  };
  expect((await request(`/articles/${id}`, config)).status).toBe(200);
  const saved = await updateArticleDraft(
    ctx,
    id,
    {
      title: "体験したおすすめメニューの紹介",
      summary: "実際に訪ねた体験をもとにまとめた記事です。",
      bodyMarkdown: misplaced,
    },
    authorId,
  );
  expect(saved.ok).toBe(true);
  expect((await publishArticle(ctx, id)).ok).toBe(false);

  const fixed = await op("ads.setLayout", { articleId: id, layout: "standard" });
  expect(fixed.status).toBe(200);
  const result = await publishArticle(ctx, id);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  const article = await ctx.repos.articles.findById(id);
  const revision = await ctx.repos.revisions.findById(article!.currentRevisionId!);
  expect(revision!.bodyMarkdown).toContain("![旅の写真](https://example.com/a.jpg)");
  expect(revision!.bodyMarkdown).not.toMatch(/\{\{monetization:body-ad\}\}\n\n!\[/);
});
const withPhoto = (mediaId: string) => ({
  ...defaultArticleMonetization(),
  mode: "hybrid",
  placements: [
    ...defaultArticleMonetization().placements,
    {
      key: "answer-end",
      kind: "affiliate",
      position: "marker",
      status: "ready",
      adUnit: "7152502134",
      offerId: "offer-photo",
      display: { variant: "card", image: { mediaId, alt: "旅の写真" } },
    },
  ],
});
it("accepts a card photo only from the library and hands its preview URL to the admin", async () => {
  const offer = {
    id: "offer-photo",
    name: "Omio",
    provider: "Omio",
    category: "鉄道",
    heading: "予約",
    description: "",
    imageUrl: null,
    url: "https://omio.sjv.io/oN3NYe",
    format: "booking_card",
    notes: "",
    status: "draft",
    checkedAt: null,
    updatedAt: null,
  };
  expect((await request("/offers/offer-photo", offer)).status).toBe(200);
  const missing = await request(`/articles/${id}`, withPhoto("not-in-library"));
  expect(missing.status).not.toBe(200);
  expect(await missing.text()).toContain("写真が画像ライブラリにありません");
  expect((await request(`/articles/${id}`, withPhoto("cover"))).status).toBe(200);
  const overview = await (await op("ads.overview")).json();
  expect(overview.photos.cover).toContain("cover.jpg");
});
