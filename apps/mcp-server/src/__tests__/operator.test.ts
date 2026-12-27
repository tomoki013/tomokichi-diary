import { describe, expect, it, vi } from "vitest";
import worker from "../index";

/** One owner, three hosts: a token here is the access it was issued for. */
const HOSTS = {
  read: "https://operator-read.tomokichidiary.com",
  reports: "https://operator-reports.tomokichidiary.com",
  write: "https://operator.tomokichidiary.com",
} as const;
type Access = keyof typeof HOSTS;
const ctx = {
  props: {},
  waitUntil() {},
  passThroughOnException() {},
} as unknown as ExecutionContext;

function fixture(overrides: Record<string, unknown> = {}) {
  const adminCalls: Request[] = [];
  const env = {
    SITE_ORIGIN: "https://tomokichidiary.com",
    OPERATOR_OWNER_SUBJECT: "owner",
    OPERATOR_IDENTITY: {
      fetch: vi.fn(async (request: Request) => {
        const [subject, access] = request.headers.get("cf-access-jwt-assertion")!.split(":");
        return Response.json({ subject, access });
      }),
    },
    OPERATOR_API: {
      fetch: vi.fn(async (request: Request) => {
        adminCalls.push(request);
        return Response.json({ items: [{ id: "a1", title: "京都" }] });
      }),
    },
    ...overrides,
  } as unknown as Parameters<typeof worker.fetch>[1];
  return { env, adminCalls };
}
type Env = ReturnType<typeof fixture>["env"];

const rpc = (env: Env, host: Access, token: string | null, body: object) =>
  worker.fetch(
    new Request(`${HOSTS[host]}/mcp`, {
      method: "POST",
      headers: {
        host: new URL(HOSTS[host]).hostname,
        accept: "application/json, text/event-stream",
        "content-type": "application/json",
        "user-agent": "ChatGPT-User/1.0",
        ...(token ? { "cf-access-jwt-assertion": token } : {}),
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, ...body }),
    }),
    env,
    ctx,
  );

/** Tool names from a tools/list reply; descriptions may mention other tools. */
async function toolNames(env: Env, host: Access) {
  const text = await (await rpc(env, host, `owner:${host}`, { method: "tools/list" })).text();
  const data = text.split("\n").find((line) => line.startsWith("data: "))!;
  return (JSON.parse(data.slice(6)) as { result: { tools: { name: string }[] } }).result.tools.map(
    (tool) => tool.name,
  );
}
const auditOf = (request: Request) =>
  JSON.parse(request.headers.get("x-operator-audit-context")!) as Record<string, unknown>;

describe("who may use an operator host", () => {
  it("admits the owner with that host's own token and nobody else", async () => {
    const { env } = fixture();
    const list = { method: "tools/list" };
    for (const host of Object.keys(HOSTS) as Access[]) {
      expect((await rpc(env, host, `owner:${host}`, list)).status).toBe(200);
      expect((await rpc(env, host, null, list)).status).toBe(403);
      expect((await rpc(env, host, `someone:${host}`, list)).status).toBe(403);
      for (const other of Object.keys(HOSTS))
        if (other !== host) expect((await rpc(env, host, `owner:${other}`, list)).status).toBe(403);
    }
    expect(env.OPERATOR_API!.fetch).not.toHaveBeenCalled();
  });

  it("closes when the owner secret or the identity check is gone", async () => {
    for (const gone of [
      { OPERATOR_OWNER_SUBJECT: undefined },
      { OPERATOR_IDENTITY: undefined },
      { OPERATOR_IDENTITY: { fetch: async () => new Response(null, { status: 401 }) } },
    ])
      expect(
        (await rpc(fixture(gone).env, "read", "owner:read", { method: "tools/list" })).status,
      ).toBe(403);
  });
});

describe("operator tools", () => {
  it("lists only read tools on the read host and calls the admin API without any token", async () => {
    const { env, adminCalls } = fixture();
    const names = await toolNames(env, "read");
    expect(names).toEqual(expect.arrayContaining(["list_articles", "check_publishable"]));
    expect(names).not.toContain("save_article_draft");
    expect(names).not.toContain("publish_article");
    const called = await rpc(env, "read", "owner:read", {
      method: "tools/call",
      params: { name: "list_articles", arguments: {} },
    });
    expect(called.headers.get("cache-control")).toBe("private, no-store");
    expect(await called.text()).toContain("京都");
    expect(adminCalls).toHaveLength(1);
    expect(new URL(adminCalls[0]!.url).pathname).toBe("/v1/admin/ops/article.list");
    expect(adminCalls[0]!.headers.get("authorization")).toBeNull();
    expect(adminCalls[0]!.headers.get("cf-access-jwt-assertion")).toBeNull();
    // The API records the call; this Worker only says who made it and with which tool.
    expect(auditOf(adminCalls[0]!)).toEqual({
      actorType: "remote-operator",
      actorSubject: "owner",
      clientName: "ChatGPT-User",
      clientTrust: "self-asserted",
      operatorWrite: false,
      operatorIngest: false,
      mcpToolName: "list_articles",
    });
    expect(adminCalls[0]!.headers.get("x-request-id")).toBeTruthy();
  });

  it("lets the reports host hand over report files and write nothing else", async () => {
    const { env, adminCalls } = fixture();
    const read = await toolNames(env, "read");
    expect((await toolNames(env, "reports")).filter((name) => !read.includes(name))).toEqual([
      "create_affiliate_report_upload",
      "upload_affiliate_report_file",
      "finalize_affiliate_report_upload",
    ]);
    await rpc(env, "reports", "owner:reports", {
      method: "tools/call",
      params: { name: "get_affiliate_collection_status", arguments: {} },
    });
    expect(auditOf(adminCalls[0]!)).toMatchObject({ operatorWrite: false, operatorIngest: true });
  });

  it("lists write tools on the write host, still requiring the publish confirmation", async () => {
    const { env, adminCalls } = fixture();
    const names = await toolNames(env, "write");
    // Everything the admin can do, apart from the named exceptions.
    for (const name of [
      "save_article_draft",
      "publish_article",
      "upload_media",
      "unpublish_article",
      "propose_travel_facts",
      "list_activity",
    ])
      expect(names).toContain(name);
    expect(names.some((name) => name.startsWith("delete_"))).toBe(false);
    // The reply templates are the one part of the inbox an operator may edit,
    // and the tickets the one part it may read (once the owner allowed it).
    expect(names).toEqual(expect.arrayContaining(["list_inquiries", "get_inquiry"]));
    for (const name of names)
      expect(
        name.replace(/^((list|create|update)_inquiry_templates?|list_inquiries|get_inquiry)$/, ""),
      ).not.toMatch(/inquiry|revoke|review/);
    const refused = await rpc(env, "write", "owner:write", {
      method: "tools/call",
      params: { name: "publish_article", arguments: { articleId: "a1", confirmArticleId: "a2" } },
    });
    expect(await refused.text()).toContain("confirmArticleId");
    expect(adminCalls).toHaveLength(0);
  });
});
