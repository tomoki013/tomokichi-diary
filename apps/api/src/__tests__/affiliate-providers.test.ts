import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRepositories } from "@tomokichi/infra-d1";
import { fromNodeSqlite, openInMemoryDatabase } from "@tomokichi/infra-d1/testing";
import { createTestContext, loadMigrations } from "@tomokichi/infra-d1/testing-context";
import {
  createArticle,
  loadContentSnapshot,
  publishArticle,
  updateArticleDraft,
  type AppContext,
} from "@tomokichi/application";
import {
  LEGACY_AFFILIATE_PROVIDERS,
  affiliateProviderSettings,
  publicAffiliateProviders,
  type AffiliateProviderInput,
  type AffiliateProviderManifest,
} from "@tomokichi/contracts";
import type { ArticleId, AuthorId } from "@tomokichi/domain";
import { createApp } from "../app.js";
import type { Env } from "../env.js";

const authorId = "author-tomokichi" as AuthorId;
const env = {
  ADMIN_TOKEN: "test",
  ANALYTICS_CATALOG_TOKEN: "catalog",
  ANALYTICS_BACKEND_URL: "https://analytics.example",
  ANALYTICS_ACCESS_CLIENT_ID: "id",
  ANALYTICS_ACCESS_CLIENT_SECRET: "access-secret",
} as Env;
const TEST: AffiliateProviderInput = {
  id: "testtravel",
  name: "Test Travel",
  eventName: "TestTravel",
  officialUrl: "https://www.test-travel.example/",
  status: "active",
  policyVisible: true,
  policyNote: "",
  links: ["go.test-travel.example/{id}"],
  collectionMode: "file",
  adapter: null,
  attributionStatus: "unknown",
};

let ctx: AppContext;
let db: ReturnType<typeof fromNodeSqlite>;
let raw: ReturnType<typeof openInMemoryDatabase>;
let app: ReturnType<typeof createApp>;
const publishSite = vi.fn(async () => ({ state: "queued" }));
const platform = vi.fn(async (..._args: unknown[]) => Response.json({ state: "accepted" }));
const op = async (name: string, input: unknown = {}, token = "test") => {
  const response = await app.request(
    `/v1/admin/ops/${name}`,
    {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(input),
    },
    env,
  );
  return { status: response.status, body: (await response.json()) as Record<string, any> };
};
const save = (provider: AffiliateProviderInput, expectedRevision: number | null) =>
  op("provider.save", { provider, expectedRevision });
const stored = async (id: string) =>
  (await ctx.repos.affiliateProviders.list()).find((p) => p.id === id)!;
const change = async (id: string, patch: Partial<AffiliateProviderInput>) => {
  const old = await stored(id);
  return save({ ...affiliateProviderSettings(old), ...patch }, old.revision);
};
/** Published pages need some length; the tests look at the part before it. */
const FILLER = `\n\n${"広告の扱いについて説明する文章です。".repeat(20)}`;
const byId = <T extends { id: string }>(list: readonly T[]) =>
  list.toSorted((a, b) => a.id.localeCompare(b.id));
const ask = (token?: string) =>
  app.request(
    "/v1/analytics/affiliate-providers",
    { headers: token ? { authorization: `Bearer ${token}` } : {} },
    env,
  );
async function page(bodyMarkdown: string): Promise<ArticleId> {
  const created = await createArticle(ctx, {
    slug: "affiliates",
    locale: "ja",
    authorId,
    kind: "page",
    path: "/legal/affiliates",
    draft: {
      title: "アフィリエイトポリシー",
      summary: "広告の扱いについての説明です。",
      bodyMarkdown: bodyMarkdown + FILLER,
    },
  });
  if (!created.ok) throw new Error(JSON.stringify(created.errors));
  const id = created.value.article.id;
  const published = await publishArticle(ctx, id);
  if (!published.ok) throw new Error(JSON.stringify(published.errors));
  return id;
}
const livePolicy = async (id: ArticleId) => {
  const snapshot = await loadContentSnapshot(ctx);
  return snapshot.revisions.find((r) => r.articleId === id)!;
};

beforeEach(async () => {
  raw = openInMemoryDatabase();
  for (const { sql } of loadMigrations()) raw.exec(sql);
  db = fromNodeSqlite(raw);
  const repos = createRepositories(db);
  await repos.authors.save({ id: authorId, name: "ともきち", url: null, bio: null });
  ctx = {
    ...(await createTestContext()),
    repos,
    ids: { next: <T extends string>() => crypto.randomUUID() as T },
  };
  publishSite.mockClear();
  platform.mockClear();
  vi.stubGlobal("fetch", platform);
  app = createApp({ contextFactory: () => ctx, publishSite, auditDb: db });
});
afterEach(() => vi.unstubAllGlobals());

describe("the seeded registry", () => {
  it("holds the three providers the code used to name, unchanged, and Klook off the policy", async () => {
    const providers = await ctx.repos.affiliateProviders.list();
    const legacy = new Set(LEGACY_AFFILIATE_PROVIDERS.map((p) => p.id));
    expect(byId(publicAffiliateProviders(providers).filter((p) => legacy.has(p.id)))).toEqual(
      byId(LEGACY_AFFILIATE_PROVIDERS),
    );
    expect(await stored("klook")).toMatchObject({
      policyVisible: false,
      links: ["www.klook.com/* aid=149879"],
    });
  });
});

describe("registering one provider once", () => {
  it("reaches offers, measurement, the policy, the build and the analytics platform", async () => {
    const policy = await page("前文。\n\n{{affiliate-providers}}\n\n後文。");
    const offer = {
      id: "o1",
      name: "案件",
      provider: "testtravel",
      category: "",
      heading: "予約",
      description: "",
      imageUrl: null,
      url: "https://go.test-travel.example/abc",
      format: "booking_card",
      notes: "",
      status: "ready",
      checkedAt: "2026-12-23T00:00:00.000Z",
      publicationApproved: true,
      updatedAt: null,
    };
    expect((await op("offer.update", { offer })).status).toBe(400);

    const result = await save(TEST, null);
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ changed: true, analytics: { state: "accepted" } });

    // Offers: accepted, stored under the measured name and linked to the registry.
    expect((await op("offer.update", { offer })).status).toBe(200);
    expect(raw.prepare("SELECT provider_id, payload FROM affiliate_offers").get()).toMatchObject({
      provider_id: "testtravel",
      payload: expect.stringContaining('"provider":"TestTravel"'),
    });
    // The policy and the build.
    expect((await livePolicy(policy)).bodyMarkdown).toBe(
      "前文。\n\n- Agoda\n- Omio\n- Test Travel\n- Trip.com\n\n後文。" + FILLER,
    );
    expect(publishSite).toHaveBeenCalledTimes(1);
    expect((await loadContentSnapshot(ctx)).affiliateProviders).toContainEqual({
      id: "testtravel",
      name: "Test Travel",
      eventName: "TestTravel",
      links: TEST.links,
      active: true,
    });
    // The analytics platform, by push and by pull.
    const [url, init] = platform.mock.calls[0] as unknown as [URL, RequestInit];
    expect(String(url)).toBe(
      "https://analytics.example/v1/properties/tomokichi-diary/affiliate/registry",
    );
    const pushed = JSON.parse(String(init.body)) as AffiliateProviderManifest;
    const entry = {
      id: "testtravel",
      name: "Test Travel",
      eventName: "TestTravel",
      status: "active",
      collectionMode: "file",
      adapter: null,
      attributionStatus: "unknown",
      hosts: ["go.test-travel.example"],
      revision: 1,
    };
    expect(pushed.providers).toContainEqual(entry);
    const pulled = (await (
      await app.request(
        "/v1/analytics/affiliate-providers",
        { headers: { authorization: "Bearer catalog" } },
        env,
      )
    ).json()) as AffiliateProviderManifest;
    expect(pulled.providers).toEqual(pushed.providers);
    expect(pulled.registryRevision).toBe(pushed.registryRevision);
    // The admin and MCP list.
    expect((await op("provider.list")).body).toMatchObject({
      policy: { linked: true },
      registryRevision: pushed.registryRevision,
    });
  });
});

describe("saving", () => {
  it("answers a repeated save with what is stored, and refuses a stale edit", async () => {
    expect((await save(TEST, null)).body.changed).toBe(true);
    expect((await save(TEST, null)).body).toMatchObject({
      changed: false,
      provider: { revision: 1 },
    });
    expect(platform).toHaveBeenCalledTimes(1);
    expect((await save({ ...TEST, name: "New" }, 1)).body.provider.revision).toBe(2);
    expect((await save({ ...TEST, name: "Other" }, 1)).status).toBe(409);
    expect((await save({ ...TEST, id: "nobody", eventName: "Nobody" }, 1)).status).toBe(409);
    const history = raw
      .prepare("SELECT revision FROM affiliate_provider_revisions WHERE provider_id='testtravel'")
      .all();
    expect(history).toHaveLength(2);
  });

  it("stores one of two saves racing for the same revision, whole", async () => {
    const old = await stored("klook");
    const next = { ...old, revision: 2, name: "A" };
    expect(await ctx.repos.affiliateProviders.save(next)).toBe(true);
    expect(await ctx.repos.affiliateProviders.save({ ...next, name: "B" })).toBe(false);
    expect((await stored("klook")).name).toBe("A");
  });

  it("refuses shared hosts and link shapes that would drop an approved offer", async () => {
    expect((await save({ ...TEST, links: ["omio.sjv.io/{id}"] }, null)).status).toBe(400);
    await save(TEST, null);
    const offer = {
      id: "o1",
      name: "承認済み",
      provider: "TestTravel",
      category: "",
      heading: "予約",
      description: "",
      imageUrl: null,
      url: "https://go.test-travel.example/abc",
      format: "text",
      notes: "",
      status: "ready",
      checkedAt: "2026-12-23T00:00:00.000Z",
      publicationApproved: true,
      updatedAt: null,
    };
    expect((await op("offer.update", { offer })).status).toBe(200);
    const refused = await change("testtravel", { links: ["go.test-travel.example/x/{id}"] });
    expect(refused.status).toBe(400);
    expect(JSON.stringify(refused.body)).toContain("承認済み");
  });

  it("needs the owner", async () => {
    for (const name of ["provider.list", "provider.status", "provider.save", "provider.sync"])
      expect((await op(name, {}, "wrong")).status, name).toBe(401);
  });

  it("is recorded in the audit history", async () => {
    await save(TEST, null);
    const events = raw.prepare("SELECT * FROM operator_audit_events").all();
    expect(JSON.stringify(events)).toContain("provider.save");
  });
});

describe("the affiliate policy", () => {
  it("follows the registry without publishing any draft, and is dated by the change", async () => {
    const id = await page("一覧。\n\n{{affiliate-providers}}");
    const before = await livePolicy(id);
    const edited = await updateArticleDraft(
      ctx,
      id,
      {
        title: "アフィリエイトポリシー",
        summary: "広告の扱いについての説明です。",
        bodyMarkdown: "UNPUBLISHED\n\n{{affiliate-providers}}" + FILLER,
      },
      authorId,
    );
    expect(edited.ok).toBe(true);
    ctx = { ...ctx, clock: { now: () => "2026-12-24T00:00:00.000Z" as never } };
    app = createApp({ contextFactory: () => ctx, publishSite, auditDb: db });
    expect((await change("klook", { policyVisible: true })).body.publication).not.toBeNull();
    const after = await livePolicy(id);
    expect(after.bodyMarkdown).toContain("- Klook");
    expect(JSON.stringify(await loadContentSnapshot(ctx))).not.toContain("UNPUBLISHED");
    expect(after.id).toBe(before.id);
    expect(after.createdAt).toBe("2026-12-24T00:00:00.000Z");
  });

  it("does not rebuild for a change readers cannot see", async () => {
    await page("一覧。\n\n{{affiliate-providers}}");
    await change("klook", { collectionMode: "disabled" });
    expect(publishSite).not.toHaveBeenCalled();
    await change("klook", { status: "suspended" });
    expect(publishSite).toHaveBeenCalledTimes(1);
  });

  it("leaves a handwritten policy alone", async () => {
    const id = await page("- Trip.com");
    await change("klook", { policyVisible: true });
    expect(publishSite).not.toHaveBeenCalled();
    expect((await livePolicy(id)).bodyMarkdown).toBe("- Trip.com" + FILLER);
  });
});

describe("the analytics platform", () => {
  it("keeps the save when it cannot be reached, and can be sent again", async () => {
    platform.mockRejectedValueOnce(new Error("down"));
    const failed = await save(TEST, null);
    expect(failed.status).toBe(200);
    expect(failed.body.analytics.state).toBe("failed");
    expect(JSON.stringify(failed.body)).not.toContain("access-secret");
    expect((await stored("testtravel")).revision).toBe(1);
    expect((await op("provider.sync")).body.state).toBe("accepted");
  });

  it("passes on why the platform refused", async () => {
    const message = "受け取った台帳は、いま使っているものより古い版です";
    platform.mockResolvedValueOnce(
      Response.json({ error: { code: "REGISTRY_STALE", message } }, { status: 409 }),
    );
    const { body } = await op("provider.sync");
    expect(body.state).toBe("failed");
    expect(body.message).toContain(message);
  });

  it("gets the manifest only with the token, and no drafts, links or offers in it", async () => {
    await save({ ...TEST, status: "draft" }, null);
    expect((await ask()).status).toBe(404);
    expect((await ask("test")).status).toBe(404);
    const response = await ask("catalog");
    expect(response.headers.get("cache-control")).toBe("no-store");
    const text = await response.text();
    expect(text).not.toContain("testtravel");
    expect(text).not.toContain("149879");
    expect(text).toContain("www.klook.com");
  });
});
