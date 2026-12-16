import { beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { createTestContext } from "@tomokichi/infra-d1/testing-context";
import {
  inspectImage,
  sha256Hex,
  uploadMediaWithResult,
  type AppContext,
} from "@tomokichi/application";
import type { MediaAsset } from "@tomokichi/domain";
import { createApp } from "../app.js";
import type { Env } from "../env.js";

const auth = { authorization: "Bearer test", "content-type": "application/json" };
const env = { ADMIN_TOKEN: "test", PUBLIC_IMAGE_URL: "https://api.example/v1/images" } as Env;
let ctx: AppContext;
let app: ReturnType<typeof createApp>;
let bytes: ArrayBuffer;
const image = async (color = "red", format: "jpeg" | "png" | "webp" | "avif" | "gif" = "png") =>
  Uint8Array.from(
    await sharp({ create: { width: 4, height: 3, channels: 4, background: color } })
      .toFormat(format)
      .toBuffer(),
  ).buffer;
const input = (body = bytes, name = "photo.png", slug?: string) => ({
  body,
  originalName: name,
  mimeType: "image/png",
  ...(slug ? { slug } : {}),
});
const request = (path: string, init: RequestInit = {}) => app.request(`/v1${path}`, init, env);
const op = (name: string, payload: unknown = {}) =>
  request(`/admin/ops/${name}`, { method: "POST", headers: auth, body: JSON.stringify(payload) });
async function post(body = bytes, name = "photo.png", type = "image/png", slug = "photo") {
  const form = new FormData();
  form.append("file", new File([body], name, { type }));
  // Untrusted client dimensions must not be stored.
  form.append("width", "99999999");
  if (slug) form.append("slug", slug);
  return request("/admin/ops/media.upload", {
    method: "POST",
    headers: { authorization: auth.authorization },
    body: form,
  });
}
async function asset(): Promise<MediaAsset> {
  const result = await uploadMediaWithResult(ctx, input());
  if (!result.ok) throw new Error("fixture failed");
  return result.value.asset;
}
beforeEach(async () => {
  ctx = await createTestContext();
  app = createApp({ contextFactory: () => ctx });
  bytes = await image();
});

describe("media upload API", () => {
  it("pauses uploads without changing storage or closing authenticated reads", async () => {
    const put = vi.spyOn(ctx.storage, "put");
    const paused = { ...env, MEDIA_UPLOADS_PAUSED: "1" };
    const response = await app.request(
      "/v1/admin/ops/media.upload",
      {
        method: "POST",
        headers: { authorization: auth.authorization },
        body: "not parsed during maintenance",
      },
      paused,
    );
    expect(response.status).toBe(503);
    expect(response.headers.get("Retry-After")).toBe("60");
    expect(put).not.toHaveBeenCalled();
    expect(await ctx.repos.media.listPendingUploads()).toHaveLength(0);
    expect(
      (
        await app.request(
          "/v1/admin/ops/media.list",
          { method: "POST", headers: auth, body: "{}" },
          paused,
        )
      ).status,
    ).toBe(200);
  });
  it("looks up hashes only after authentication", async () => {
    const saved = await asset();
    const anonymous = (name: string, payload: unknown) =>
      request(`/admin/ops/${name}`, { method: "POST", body: JSON.stringify(payload) });
    expect((await anonymous("media.lookup", { sha256: saved.sha256 })).status).toBe(401);
    const lookup = await op("media.lookup", { sha256: saved.sha256 });
    expect((await lookup.json()).asset.id).toBe(saved.id);
    expect((await op("media.lookup", { sha256: "not-a-hash" })).status).toBe(400);
    for (const name of ["media.list", "media.hashStatus"])
      expect((await anonymous(name, {})).status).toBe(401);
    expect((await request(`/admin/media/${saved.id}/file`)).status).toBe(401);
    expect(
      (await anonymous("media.update", { mediaId: saved.id, slug: "unauthorized" })).status,
    ).toBe(401);
  });
  it("rejects forged MIME, text payloads, SVG, truncated images and oversized files", async () => {
    const malformed = bytes.slice(0, 30);
    const damaged = bytes.slice(0);
    new Uint8Array(damaged)[20] ^= 1;
    for (const [body, type] of [
      [bytes, "image/jpeg"],
      [new TextEncoder().encode("not an image").buffer, "image/png"],
      [new TextEncoder().encode("<svg><script>alert(1)</script></svg>").buffer, "image/svg+xml"],
      [malformed, "image/png"],
      [damaged, "image/png"],
      [new ArrayBuffer(20 * 1024 * 1024 + 1), "image/png"],
    ] as const) {
      expect((await post(body, "fake.png", type)).status).toBe(400);
    }
    expect(await ctx.repos.media.listAll()).toHaveLength(0);
  });
  it("does not trust a client-supplied hash", async () => {
    await asset();
    const form = new FormData();
    form.append("file", new File([await image("blue")], "photo.png", { type: "image/png" }));
    form.append("sha256", await sha256Hex(bytes));
    form.append("slug", "blue-photo");
    expect(
      (
        await request("/admin/ops/media.upload", {
          method: "POST",
          headers: { authorization: auth.authorization },
          body: form,
        })
      ).status,
    ).toBe(200);
    expect(await ctx.repos.media.listAll()).toHaveLength(2);
  });
  it("preserves CORS and request headers on authenticated binary responses", async () => {
    const saved = await asset();
    const response = await app.request(
      `/v1/admin/media/${saved.id}/file`,
      {
        headers: { ...auth, origin: "http://localhost:5173" },
      },
      { ...env, ALLOWED_ORIGINS: "http://localhost:5173" },
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe("http://localhost:5173");
    expect(response.headers.get("x-request-id")).toBeTruthy();
    expect(response.headers.get("api-version")).toBe("1");
    expect(await response.arrayBuffer()).toEqual(bytes);
  });
  it.each(["jpeg", "png", "webp", "avif", "gif"] as const)(
    "accepts real %s content",
    async (format) => {
      const body = await image("green", format);
      expect(inspectImage(body)?.mimeType).toBe(`image/${format}`);
      expect((await post(body, `photo.${format}`, `image/${format}`)).status).toBe(200);
    },
  );
  it("refuses an upload without a public slug", async () => {
    for (const slug of ["", "   "])
      expect((await post(bytes, "photo.png", "image/png", slug)).status).toBe(400);
    expect(await ctx.repos.media.listAll()).toHaveLength(0);
  });
});

const location = (id: string, slug: string, parentId: string | null) =>
  ({ id, slug, type: "city", parentId }) as never;

const ids = async (q: string) =>
  (
    (await (await op("media.list", { limit: 10, query: q })).json()) as {
      items: { id: string }[];
    }
  ).items.map((item) => item.id);

describe("media search", () => {
  it("finds photos by the area of the articles that use them, parents included", async () => {
    const kyoto = await asset();
    const other = await uploadMediaWithResult(ctx, input(await image("blue"), "other.png"));
    if (!other.ok) throw new Error("fixture failed");
    vi.spyOn(ctx.repos.locations, "listAll").mockResolvedValue([
      location("loc-kyoto", "kyoto", null),
      location("loc-fushimi", "fushimi", "loc-kyoto"),
    ]);
    vi.spyOn(ctx.repos.locations, "listNames").mockResolvedValue([
      { locationId: "loc-kyoto", locale: "ja", name: "京都", shortName: null, romanizedName: null },
      {
        locationId: "loc-fushimi",
        locale: "ja",
        name: "伏見",
        shortName: null,
        romanizedName: null,
      },
    ] as never);
    vi.spyOn(ctx.repos.relations, "listArticleLocations").mockResolvedValue([
      { articleId: "a1", locationId: "loc-fushimi", relation: "primary" },
    ] as never);
    vi.spyOn(ctx.repos.media, "listAllUsages").mockResolvedValue([
      { articleId: "a1", mediaId: kyoto.id, role: "body", sortOrder: 0, alt: "", caption: null },
    ] as never);

    expect(await ids("京都")).toEqual([kyoto.id]);
    expect(await ids("fushimi")).toEqual([kyoto.id]);
    expect(await ids("京都 photo")).toEqual([kyoto.id]);
    expect(await ids("大阪")).toEqual([]);
    expect((await ids("")).length).toBe(2);
  });
});

const bodyDraft = (bodyMarkdown: string) => ({
  title: "t",
  summary: "s",
  bodyMarkdown,
  seoTitleOverride: null,
  seoDescriptionOverride: null,
  changeSummary: null,
});
const create = async (bodyMarkdown: string) => {
  const created = await op("article.create", {
    slug: "body-photos",
    path: "/posts/body-photos",
    ...bodyDraft(bodyMarkdown),
  });
  return ((await created.json()) as { id: string }).id;
};
const detail = async (id: string) =>
  (await (await op("article.get", { articleId: id })).json()) as {
    currentRevision: { bodyMarkdown: string };
    media: { mediaId: string; role: string; alt: string }[];
  };

describe("photos in an article body", () => {
  it("points a pasted media URL at the slug alias and lists the photo on the article", async () => {
    const slugged = await uploadMediaWithResult(ctx, input(bytes, "tower.png", "eiffel-tower"));
    const plain = await uploadMediaWithResult(ctx, input(await image("blue"), "night.png"));
    if (!slugged.ok || !plain.ok) throw new Error("fixture failed");
    const media = (key: string) => ctx.mediaUrls.resolve(key);
    const id = await create(
      [
        `![塔](${media(slugged.value.asset.storageKey)})`,
        `![](${media(plain.value.asset.storageKey)} "夜")`,
        "![外部](https://example.com/a.jpg)",
      ].join("\n\n"),
    );

    const created = await detail(id);
    expect(created.currentRevision.bodyMarkdown).toBe(
      [
        "![塔](https://api.example/v1/images/eiffel-tower.png)",
        `![](${media(plain.value.asset.storageKey)} "夜")`,
        "![外部](https://example.com/a.jpg)",
      ].join("\n\n"),
    );
    expect(created.media).toEqual([
      expect.objectContaining({
        mediaId: slugged.value.asset.id,
        role: "inline",
        alt: "塔",
        bodyUrls: ["https://api.example/v1/images/eiffel-tower.png"],
      }),
      expect.objectContaining({
        mediaId: plain.value.asset.id,
        role: "inline",
        alt: "night",
        bodyUrls: [media(plain.value.asset.storageKey)],
      }),
    ]);

    // An editor saving the list it loaded earlier cannot drop a body photo,
    // and a photo already listed keeps its role and alt.
    await op("article.setMedia", {
      articleId: id,
      media: [
        {
          mediaId: plain.value.asset.id,
          role: "cover",
          sortOrder: 0,
          alt: "カバー",
          caption: null,
        },
      ],
    });
    expect((await detail(id)).media).toEqual([
      expect.objectContaining({ mediaId: plain.value.asset.id, role: "cover", alt: "カバー" }),
      expect.objectContaining({ mediaId: slugged.value.asset.id, role: "inline", alt: "塔" }),
    ]);

    // A draft save lists a photo added later, written as its slug alias.
    await op("article.saveDraft", {
      articleId: id,
      ...bodyDraft("![塔](https://api.example/v1/images/eiffel-tower.png)"),
    });
    expect((await detail(id)).media).toHaveLength(2);
  });
});

describe("public slug alias (/v1/images/<slug>.<ext>), kept for links already shared", () => {
  it("serves the stored original with its type, CORS and a cache lifetime", async () => {
    const result = await uploadMediaWithResult(ctx, input(bytes, "tower.png", "eiffel-tower"));
    if (!result.ok) throw new Error("fixture failed");
    const response = await request("/images/eiffel-tower.png");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    expect(response.headers.get("cache-control")).toBe("public, max-age=3600");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array(bytes));
  });

  it("answers 404 for an unknown slug or a wrong extension, without listing anything", async () => {
    const result = await uploadMediaWithResult(ctx, input(bytes, "tower.png", "eiffel-tower"));
    if (!result.ok) throw new Error("fixture failed");
    expect((await request("/images/eiffel-tower.jpg")).status).toBe(404);
    expect((await request("/images/nothing.png")).status).toBe(404);
    expect((await request("/images/")).status).toBe(404);
  });
});
