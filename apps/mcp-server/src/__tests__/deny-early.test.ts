import { afterEach, expect, it, vi } from "vitest";
vi.mock("cloudflare:workers", () => ({
  WorkerEntrypoint: class {
    fetch() {}
  },
}));
import worker from "../index";

/*
 * Unknown paths and unauthenticated calls must end before KV, D1 or another
 * Worker is used: scanners send plenty of both. Any use of a binding fails the
 * test.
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
  SITE_ORIGIN: "https://tomokichidiary.com",
  OPERATOR_OWNER_SUBJECT: "owner",
  ...Object.fromEntries(
    ["DB", "OAUTH_KV", "API", "OPERATOR_API", "CONSENT_IDENTITY"].map((name) => [name, trap(name)]),
  ),
} as unknown as Parameters<typeof worker.fetch>[1];
const ctx = {
  props: {},
  waitUntil() {},
  passThroughOnException() {},
} as unknown as ExecutionContext;

afterEach(() => {
  touched.length = 0;
});

const own = "https://mcp.tomokichidiary.com";
const workersDev = "https://tomokichi-diary-mcp.tomoki-ttttt.workers.dev";

it.each([
  ["GET", `${own}/`, 404],
  ["GET", `${own}/.env`, 404],
  ["GET", `${own}/config.json`, 404],
  ["POST", `${workersDev}/operator/mcp`, 404],
  ["GET", `${workersDev}/.env`, 404],
  ["POST", `${own}/operator/mcp`, 401],
  ["POST", `${own}/analytics/mcp`, 404],
  ["GET", `${own}/analytics-connect`, 404],
  ["GET", `${own}/.well-known/oauth-authorization-server`, 404],
])("answers %s %s with %i before touching anything", async (method, url, status) => {
  const response = await worker.fetch(new Request(url, { method }), env, ctx);
  expect(response.status).toBe(status);
  expect(touched).toEqual([]);
});
