import { afterEach, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import type { Env } from "../env.js";

/*
 * Scanners reach this Worker with paths that do not exist and with no
 * credentials. Each such request already costs one invocation of the quota all
 * services share; it must not also cost a D1 query, an R2 read, a call to
 * another Worker or a fetch. The app runs with its real context, and any use of
 * a binding fails the test.
 */
const touched: string[] = [];
const trap = (binding: string) =>
  new Proxy(
    {},
    {
      get(_target, member) {
        touched.push(`${binding}.${String(member)}`);
        throw new Error(`${binding} was used`);
      },
    },
  );

const env = {
  ADMIN_TOKEN: "admin-token-for-tests",
  STATUS_PROBE_TOKEN: "probe-token-for-tests",
  ANALYTICS_CATALOG_TOKEN: "catalog-token-for-tests",
  ACCESS_TEAM_DOMAIN: "team.example.com",
  ACCESS_AUD: "audience",
  ...Object.fromEntries(
    [
      "DB",
      "MEDIA",
      "INQUIRY",
      "INQUIRY_OPERATOR",
      "MCP_CONNECTIONS",
      "CONTACT_RATE_LIMITER",
      "LIKE_RATE_LIMITER",
      "STATUS_PROBE_RATE_LIMITER",
    ].map((name) => [name, trap(name)]),
  ),
} as unknown as Env;

afterEach(() => {
  touched.length = 0;
  vi.unstubAllGlobals();
});

it.each([
  ["GET", "/", 404],
  ["GET", "/.env", 404],
  ["GET", "/config.json", 404],
  ["POST", "/v1/nope", 404],
  ["GET", "/v1/contact", 404],
  ["GET", "/internal/status-probe", 404],
  ["GET", "/v1/analytics/catalog", 404],
  ["GET", "/v1/analytics/affiliate-providers", 404],
  ["POST", "/v1/admin/ops/article.list", 401],
  ["GET", "/v1/admin/media/m1/file", 401],
  ["GET", "/v1/admin/nope", 401],
])("answers %s %s with %i before touching anything", async (method, path, status) => {
  const fetched = vi.fn(() => Promise.reject(new Error("no outbound requests")));
  vi.stubGlobal("fetch", fetched);
  for (const headers of [
    {},
    { authorization: "Bearer wrong" },
    { "cf-access-jwt-assertion": "x" },
  ]) {
    const response = await createApp().request(path, { method, headers }, env);
    expect(response.status).toBe(status);
  }
  expect(touched).toEqual([]);
  expect(fetched).not.toHaveBeenCalled();
});
