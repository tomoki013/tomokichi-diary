import { describe, expect, it, vi } from "vitest";
import { createTestContext } from "@tomokichi/infra-d1/testing-context";
import { createApp } from "../app.js";
import type { Env } from "../env.js";

const ORIGIN = "https://admin.example";
const access = { "cf-access-jwt-assertion": "jwt" };

async function setup(connected = true) {
  const ctx = await createTestContext();
  const serve = vi.fn(async (_request: Request, _visit: object) => new Response("desk"));
  const env = {
    ACCESS_TEAM_DOMAIN: "team.example",
    ACCESS_AUD: "aud",
    ADMIN_TOKEN: "secret",
    ...(connected ? { TICKET_DESK: { serve } } : {}),
  } as unknown as Env;
  const app = createApp({
    contextFactory: () => ctx,
    verifyAccess: async () => ({ subject: "owner-subject", email: "owner@example.com" }),
  });
  const send = (path: string, init: RequestInit = {}) =>
    app.request(`${ORIGIN}/v1/admin/ticket-desk${path}`, { headers: access, ...init }, env);
  return { serve, send };
}

describe("the ticket platform's console inside the admin", () => {
  it("is shown to the signed-in person, under the address their browser uses", async () => {
    const { serve, send } = await setup();
    expect(await (await send("/app.js")).text()).toBe("desk");
    const [request, visit] = serve.mock.calls[0]!;
    expect(new URL(request.url).pathname).toBe("/api/v1/admin/ticket-desk/app.js");
    expect(visit).toEqual({
      base: "/api/v1/admin/ticket-desk",
      operator: { id: "owner-subject" },
      home: "/#/inquiries",
    });
    await send("/");
    expect(new URL(serve.mock.calls[1]![0].url).pathname).toBe("/api/v1/admin/ticket-desk/");
  });

  it("refuses the shared token, nobody at all and another site's request", async () => {
    const { serve, send } = await setup();
    expect((await send("/", { headers: { authorization: "Bearer secret" } })).status).toBe(403);
    expect((await send("/", { headers: {} })).status).toBe(401);
    const post = (headers: Record<string, string>) =>
      send("/api/list", { method: "POST", body: "{}", headers: { ...access, ...headers } });
    expect((await post({ origin: "https://evil.example" })).status).toBe(403);
    expect((await post({})).status).toBe(403);
    expect(serve).not.toHaveBeenCalled();
    expect((await post({ origin: ORIGIN })).status).toBe(200);
  });

  it("says so when the platform is not connected", async () => {
    const { send } = await setup(false);
    expect((await send("/")).status).toBe(503);
  });
});
