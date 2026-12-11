import { afterEach, describe, expect, it, vi } from "vitest";
import { createTestContext } from "@tomokichi/infra-d1/testing-context";
import type { AnalyticsArticleLabel } from "@tomokichi/contracts";
import type { Route } from "@tomokichi/domain";
import { createApp } from "../app.js";
import type { Env } from "../env.js";
import { buildAnalyticsCatalog } from "../analytics-catalog.js";
import { remoteSections, toLegacyView } from "../ops/handlers/analytics-remote.js";

const route = (
  path: string,
  targetType: string,
  targetId: string | null,
  isCanonical = false,
  redirectTo: string | null = null,
) =>
  ({
    id: path,
    path,
    locale: "ja",
    targetType,
    targetId,
    isCanonical,
    redirectTo,
    redirectStatus: redirectTo ? 301 : null,
    isLegacy: false,
    noindex: false,
  }) as unknown as Route;

describe("content catalog for Tomokichi Analytics", () => {
  const routes = [
    route("/posts/menu", "article", "menu", true),
    route("/posts/menu-old", "article", "menu"),
    route("/old/chagee", "redirect", null, false, "/posts/menu-old"),
    route("/posts/draft", "article", "draft", true),
    route("/about", "static", "about", true),
  ];
  const labels = new Map<string, AnalyticsArticleLabel>([
    [
      "menu",
      {
        title: "CHAGEE メニュー",
        path: "/posts/menu",
        publishedAt: "2026-09-01T00:00:00Z",
        tags: ["台湾"],
      },
    ],
    ["draft", { title: null, path: "/posts/draft", publishedAt: null, tags: [] }],
  ]);
  const catalog = buildAnalyticsCatalog(
    routes,
    labels,
    [{ host: "px.a8.net", provider: "a8" }],
    "2026-12-09T00:00:00Z",
  );

  it("lists published articles and every path that resolves to one, through redirects", () => {
    expect(catalog.contractVersion).toBe(1);
    expect(catalog.articles).toEqual([
      {
        id: "menu",
        title: "CHAGEE メニュー",
        canonicalPath: "/posts/menu",
        publishedAt: "2026-09-01T00:00:00Z",
        tags: ["台湾"],
      },
    ]);
    expect(catalog.paths).toEqual([
      { path: "/old/chagee", articleId: "menu" },
      { path: "/posts/menu", articleId: "menu" },
      { path: "/posts/menu-old", articleId: "menu" },
    ]);
    expect(catalog.affiliateHosts).toEqual([{ host: "px.a8.net", provider: "a8" }]);
  });

  it("never names a draft or a non-article page", () => {
    expect(JSON.stringify(catalog)).not.toContain("draft");
    expect(JSON.stringify(catalog)).not.toContain("/about");
  });
});

describe("GET /v1/analytics/catalog", () => {
  const db = {
    prepare: (sql: string) => {
      const rows = sql.startsWith("SELECT id,path,locale")
        ? [
            {
              id: "r1",
              path: "/posts/menu",
              locale: "ja",
              target_type: "article",
              target_id: "menu",
              is_canonical: 1,
              redirect_to: null,
              redirect_status: null,
              is_legacy: 0,
              noindex: 0,
            },
          ]
        : sql.includes("FROM articles")
          ? [{ id: "menu", publishedAt: null, title: "メニュー", path: "/posts/menu", tags: "[]" }]
          : [];
      const statement = {
        bind: () => statement,
        all: async () => ({ results: rows }),
        first: async () => rows[0] ?? null,
        run: async () => ({}),
      };
      return statement;
    },
  };
  const ask = (env: Partial<Env>, token?: string) =>
    createApp().request(
      "/v1/analytics/catalog",
      { headers: token ? { authorization: `Bearer ${token}` } : {} },
      { DB: db, ...env } as unknown as Env,
    );

  it("does not exist without the configured token", async () => {
    expect((await ask({})).status).toBe(404);
    expect((await ask({}, "anything")).status).toBe(404);
    expect((await ask({ ANALYTICS_CATALOG_TOKEN: "secret" }, "wrong")).status).toBe(404);
    expect((await ask({ ANALYTICS_CATALOG_TOKEN: "secret" })).status).toBe(404);
  });

  it("answers with the catalog for the right token", async () => {
    const response = await ask({ ANALYTICS_CATALOG_TOKEN: "secret" }, "secret");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = (await response.json()) as { paths: unknown[]; articles: unknown[] };
    expect(body.paths).toEqual([{ path: "/posts/menu", articleId: "menu" }]);
    expect(body.articles).toHaveLength(1);
  });
});

async function dashboard(env: Partial<Env>, fetcher: ReturnType<typeof vi.fn>) {
  vi.stubGlobal("fetch", fetcher);
  const context = await createTestContext();
  const app = createApp({ contextFactory: () => context });
  // D1 must not be touched on this path: every read throws.
  const DB = {
    prepare: () => {
      throw new Error("D1 read on the remote path");
    },
  };
  return app.request(
    "/v1/admin/ops/analytics.dashboard",
    {
      method: "POST",
      headers: { authorization: "Bearer test", "content-type": "application/json" },
      body: JSON.stringify({
        start: "2026-11-30",
        end: "2026-12-06",
        sections: ["themes", "daily"],
      }),
    },
    { DB, ADMIN_TOKEN: "test", ...env } as unknown as Env,
  );
}

describe("analytics operations on Tomokichi Analytics", () => {
  afterEach(() => vi.unstubAllGlobals());

  const platformView = {
    property: "tomokichi-diary",
    range: { start: "2026-11-30", end: "2026-12-06" },
    previousRange: { start: "2026-11-23", end: "2026-11-29" },
    scope: "site",
    features: ["ga4"],
    sources: [],
    totals: { current: { pageViews: 2892 }, previous: { pageViews: 3426 } },
    segments: [{ segment: "chagee", pageViews: 2000, share: 0.69 }],
    articles: {
      total: 1,
      offset: 0,
      returned: 1,
      rows: [{ articleId: "menu", segment: "chagee", pageViews: 2000 }],
    },
    queries: { total: 1, offset: 0, returned: 1, rows: [{ query: "chagee", intent: "brand" }] },
    querySummary: { rows: { current: 1, previous: 0 } },
    breakdowns: {
      devices: [],
      channels: [],
      referrers: [],
      landings: [],
      searchTypes: [],
      entryDays: 7,
    },
    daily: [{ date: "2026-11-30", pageViews: 400, segmentPageViews: { chagee: 300 } }],
    experiments: [
      { experimentId: "anchor-v1", variant: "A", device: "all", views: 10 },
      { experimentId: "other", variant: "A", device: "all", views: 1 },
    ],
    sections: [
      "segments",
      "articles",
      "queries",
      "querySummary",
      "breakdowns",
      "daily",
      "experiments",
    ],
    notes: ["n"],
  };

  it("reshapes the property-neutral view into this site's contract", () => {
    const legacy = toLegacyView(platformView, "2026-12-09T00:00:00Z") as Record<string, any>;
    expect(legacy["property"]).toBeUndefined();
    expect(legacy["segments"]).toBeUndefined();
    expect(legacy["themes"]).toEqual([{ theme: "chagee", pageViews: 2000, share: 0.69 }]);
    expect(legacy["articles"].rows[0]).toEqual({
      articleId: "menu",
      theme: "chagee",
      pageViews: 2000,
    });
    expect(legacy["daily"][0]).toEqual({
      date: "2026-11-30",
      pageViews: 400,
      chageePageViews: 300,
    });
    expect(legacy["anchorTest"]).toEqual([
      {
        experimentId: "anchor-v1",
        variant: "A",
        device: "all",
        views: 10,
        anchorUnitRequests: null,
        anchorUnitFilled: null,
      },
    ]);
    expect(legacy["queries"]).toMatchObject({ builtAt: "2026-12-09T00:00:00Z", stale: false });
    expect(legacy["sections"]).toContain("themes");
    expect(legacy["sections"]).toContain("anchorTest");
  });

  it("maps section names both ways, old aliases included", () => {
    expect(remoteSections(undefined)).toBeUndefined();
    expect(remoteSections([])).toBe("");
    expect(remoteSections(["themes", "experiments", "pages"])).toBe(
      "segments,articles,experiments",
    );
  });

  const remote = {
    ANALYTICS_BACKEND_URL: "https://analytics.example.com/",
    ANALYTICS_ACCESS_CLIENT_ID: "id.access",
    ANALYTICS_ACCESS_CLIENT_SECRET: "s3cret",
  };

  it("forwards the dashboard with the service token and answers in the old shape", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ generatedAt: "2026-12-09T00:00:00Z", dashboard: platformView }),
          {
            headers: { "content-type": "application/json" },
          },
        ),
    );
    const response = await dashboard(remote, fetcher);
    expect(response.status).toBe(200);
    const [url, init] = fetcher.mock.calls[0] as unknown as [URL, RequestInit];
    expect(String(url)).toBe(
      "https://analytics.example.com/v1/properties/tomokichi-diary/dashboard?start=2026-11-30&end=2026-12-06&sections=segments%2Cdaily",
    );
    expect(init.headers).toMatchObject({
      "cf-access-client-id": "id.access",
      "cf-access-client-secret": "s3cret",
    });
    const body = (await response.json()) as { dashboard: { themes: unknown[] } };
    expect(body.dashboard.themes).toHaveLength(1);
  });

  it("turns a refused service token into a stable error without the backend body", async () => {
    const fetcher = vi.fn(async () => new Response("<html>login</html>", { status: 403 }));
    const response = await dashboard(remote, fetcher);
    expect(response.status).toBe(502);
    const body = (await response.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe("ANALYTICS_BACKEND_FAILED");
    expect(body.error.message).not.toContain("html");
  });

  it("refuses, without reading D1, when the backend is not fully configured", async () => {
    const fetcher = vi.fn();
    const response = await dashboard(
      { ANALYTICS_BACKEND_URL: remote.ANALYTICS_BACKEND_URL },
      fetcher,
    );
    expect(fetcher).not.toHaveBeenCalled();
    expect(response.status).toBe(503);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe("ANALYTICS_UNCONFIGURED");
  });

  it("forwards an affiliate file import to the platform and keeps D1 out of it", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(JSON.stringify({ importId: "i1", records: 2, window: {} }), {
          headers: { "content-type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", fetcher);
    const context = await createTestContext();
    const app = createApp({ contextFactory: () => context });
    const DB = {
      prepare: () => {
        throw new Error("D1 used for affiliate data");
      },
    };
    const input = {
      provider: "agoda",
      fileName: "agoda.csv",
      contentBase64: btoa("Booking ID,Commission\n1,2\n"),
      basis: "event",
    };
    const response = await app.request(
      "/v1/admin/ops/analytics.affiliateImport",
      {
        method: "POST",
        headers: { authorization: "Bearer test", "content-type": "application/json" },
        body: JSON.stringify(input),
      },
      { DB, ADMIN_TOKEN: "test", ...remote } as unknown as Env,
    );
    const [url, init] = fetcher.mock.calls[0] as unknown as [URL, RequestInit];
    expect(String(url)).toBe(
      "https://analytics.example.com/v1/properties/tomokichi-diary/affiliate/imports",
    );
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual(input);
    expect(response.status).toBe(200);
  });

  it("refuses an affiliate file over the size limit before reading it", async () => {
    const context = await createTestContext();
    const app = createApp({ contextFactory: () => context });
    const response = await app.request(
      "/v1/admin/ops/analytics.affiliatePreview",
      {
        method: "POST",
        headers: { authorization: "Bearer test", "content-type": "application/json" },
        body: JSON.stringify({
          provider: "agoda",
          fileName: "a.csv",
          contentBase64: "A".repeat(7_200_000),
        }),
      },
      { ADMIN_TOKEN: "test", ...remote } as unknown as Env,
    );
    expect(response.status).toBe(400);
  });
});
