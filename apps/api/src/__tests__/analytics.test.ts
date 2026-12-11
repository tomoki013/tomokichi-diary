import { afterEach, describe, expect, it, vi } from "vitest";
import { createTestContext } from "@tomokichi/infra-d1/testing-context";
import { createApp } from "../app.js";
import type { Env } from "../env.js";

/**
 * The private analytics boundary. The numbers come from Tomokichi Analytics
 * (analytics-backend.test.ts covers the reshaping); this file covers who may
 * ask, and what is refused before anything is sent.
 */
async function fixture(backend = true) {
  const context = await createTestContext();
  const app = createApp({
    contextFactory: () => context,
    verifyAccess: async () => ({ subject: "operator", email: "test@example.com" }),
  });
  const env = {
    // Writes the audit trail; no analytics read may touch D1.
    DB: {
      prepare: (sql: string) => {
        if (/analytics_/i.test(sql)) throw new Error("D1 read on an analytics operation");
        const statement = {
          bind: () => statement,
          all: async () => ({ results: [] }),
          first: async () => null,
          run: async () => ({ success: true }),
        };
        return statement;
      },
      batch: async () => [],
    },
    ADMIN_TOKEN: "test",
    ACCESS_TEAM_DOMAIN: "example.cloudflareaccess.com",
    ACCESS_AUD: "aud",
    ...(backend
      ? {
          ANALYTICS_BACKEND_URL: "https://analytics.example.com",
          ANALYTICS_ACCESS_CLIENT_ID: "id.access",
          ANALYTICS_ACCESS_CLIENT_SECRET: "s3cret",
        }
      : {}),
  } as unknown as Env;
  const send = vi.fn(
    async () =>
      new Response(
        JSON.stringify({
          generatedAt: "2026-12-09T00:00:00Z",
          dashboard: {
            segments: [],
            experiments: [],
            sections: [],
            articles: { rows: [] },
            queries: { rows: [] },
            daily: [],
          },
        }),
        {
          headers: { "content-type": "application/json" },
        },
      ),
  );
  vi.stubGlobal("fetch", send);
  const op = (name: string, input: unknown, headers: Record<string, string> = {}) =>
    app.request(
      `/v1/admin/ops/${name}`,
      { method: "POST", headers, body: JSON.stringify(input) },
      env,
    );
  const admin = { authorization: "Bearer test", "content-type": "application/json" };
  return { op, admin, send, app, env };
}

afterEach(() => vi.unstubAllGlobals());

describe("private analytics HTTP boundary", () => {
  it("requires authentication and has no public counterpart", async () => {
    const { op, app, env, send } = await fixture();
    const week = { start: "2026-10-01", end: "2026-10-07" };
    expect((await op("analytics.dashboard", week)).status).toBe(401);
    expect((await app.request("/v1/analytics", {}, env)).status).toBe(404);
    expect(send).not.toHaveBeenCalled();
    const res = await op("analytics.dashboard", week, { "cf-access-jwt-assertion": "valid" });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(JSON.stringify(await res.json())).not.toContain("s3cret");
  });

  it("rejects impossible dates and injection before calling the platform", async () => {
    const { op, admin, send } = await fixture();
    for (const input of [
      { start: "2026-02-30", end: "2026-03-01" },
      { start: "x' OR 1=1--", end: "2026-03-01" },
      { start: "2026-03-02", end: "2026-03-01" },
      { start: "2026-01-01", end: "2026-06-01" },
    ])
      expect((await op("analytics.dashboard", input, admin)).status).toBe(400);
    expect(
      (await op("analytics.recollect", { start: "2026-08-01", end: "2026-10-01" }, admin)).status,
    ).toBe(400);
    expect(send).not.toHaveBeenCalled();
  });

  it("queues a recollection on the platform, never a workflow here", async () => {
    const { op, admin, send } = await fixture();
    const res = await op(
      "analytics.recollect",
      { start: "2026-10-01", end: "2026-10-07", scope: "all" },
      admin,
    );
    expect(res.status).toBe(200);
    const [url, init] = send.mock.calls[0] as unknown as [URL, RequestInit];
    expect(String(url)).toBe(
      "https://analytics.example.com/v1/properties/tomokichi-diary/jobs/recollect",
    );
    expect(JSON.parse(String(init.body))).toEqual({ start: "2026-10-01", end: "2026-10-07" });
  });

  it("refuses every analytics read while the platform is not configured", async () => {
    const { op, admin, send } = await fixture(false);
    for (const [name, input] of [
      ["analytics.dashboard", { start: "2026-10-01", end: "2026-10-07" }],
      ["analytics.report", { period: "weekly" }],
      ["analytics.savedReports", {}],
    ] as const) {
      const res = await op(name, input, admin);
      expect(res.status).toBe(503);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
        "ANALYTICS_UNCONFIGURED",
      );
    }
    expect(send).not.toHaveBeenCalled();
  });
});
