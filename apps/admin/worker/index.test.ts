import { expect, it } from "vitest";
import worker from "./index";

it("preserves Access authentication and write bodies through the same-origin proxy", async () => {
  let forwarded: Request | undefined;
  const response = await worker.fetch(
    new Request("https://admin.example/api/v1/admin/articles/a/draft?x=1", {
      method: "PUT",
      headers: {
        "cf-access-jwt-assertion": "identity",
        cookie: "CF_Authorization=session",
        "content-type": "application/json",
      },
      body: '{"title":"saved"}',
    }),
    {
      API: {
        fetch: async (request) => {
          forwarded = request;
          return Response.json({ ok: true });
        },
      },
      ASSETS: { fetch: async () => new Response("incorrect SPA response") },
    },
  );
  expect(new URL(forwarded!.url).pathname).toBe("/v1/admin/articles/a/draft");
  expect(new URL(forwarded!.url).search).toBe("?x=1");
  expect(forwarded!.headers.get("cf-access-jwt-assertion")).toBe("identity");
  expect(await forwarded!.json()).toEqual({ title: "saved" });
  expect(await response.json()).toEqual({ ok: true });
});

it("serves the app, not MCP consent, at the old consent paths", async () => {
  for (const path of ["/analytics-connect", "/operator-connect?client_id=c"]) {
    const response = await worker.fetch(new Request("https://admin.tomokichidiary.com" + path), {
      ASSETS: { fetch: async () => new Response("SPA") },
      API: { fetch: async () => new Response("API") },
    });
    expect(await response.text()).toBe("SPA");
  }
});

it("routes external mail through the dedicated Gateway and preserves the Access assertion", async () => {
  const forwarded = new Request("https://admin.example/api/external-mail/project-1/imports", {
    headers: { "cf-access-jwt-assertion": "verified-by-gateway" },
  });
  const base = {
    API: { fetch: async () => new Response("wrong API", { status: 500 }) },
    ASSETS: { fetch: async () => new Response("wrong SPA", { status: 500 }) },
  };
  expect((await worker.fetch(forwarded, base)).status).toBe(404);
  const response = await worker.fetch(forwarded, {
    ...base,
    EXTERNAL_MAIL_GATEWAY: {
      fetch: async (request) => {
        expect(request.url).toBe(forwarded.url);
        expect(request.headers.get("cf-access-jwt-assertion")).toBe("verified-by-gateway");
        return new Response(null, { status: 204 });
      },
    },
  });
  expect(response.status).toBe(204);
});
