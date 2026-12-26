import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { ExternalMailOperation, ProjectOperatorClient } from "@inquiry-platform/sdk";
import type { AppEnv } from "../app.js";
import type { Env } from "../env.js";

type C = Context<AppEnv>;
const MIB = 1024 * 1024;
const STATUS: Record<string, 400 | 403 | 404 | 409 | 502> = {
  VALIDATION_ERROR: 400,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  INVALID_STATUS_TRANSITION: 409,
};

const refuse = (c: C, status: 400 | 403 | 404 | 409 | 413 | 415 | 502 | 503, message: string) =>
  c.json({ ok: false, error: { message } }, status, { "cache-control": "private, no-store" });

const id = (c: C) => c.req.param("id") ?? "";

const fields = async (c: C): Promise<Record<string, unknown>> => {
  const value: unknown = await c.req.json().catch(() => null);
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
};

/**
 * The admin's 対外メール: mail this site starts or files itself. The rules, the
 * records and the sending are the inquiry platform's, over the same binding as
 * the inbox, so it reaches this site's project only. The platform lets in the
 * Access subjects its deployment lists, which is why the shared admin token
 * and the MCP servers have no way through here.
 */
export function externalMailRoutes(operator: (env: Env) => ProjectOperatorClient | null) {
  const routes = new Hono<AppEnv>();

  routes.use("*", async (c, next) => {
    if (c.get("auditContext").actorType !== "access-user")
      return refuse(c, 403, "対外メールは管理画面にログインした本人だけが使えます。");
    // The Access cookie rides along with any page's request; only our own page
    // may change something with it.
    if (c.req.method !== "GET" && c.req.header("origin") !== new URL(c.req.url).origin)
      return refuse(c, 403, "この操作は許可されていません。");
    return next();
  });
  routes.use(
    "*",
    bodyLimit({
      maxSize: 12 * MIB,
      onError: (c) => refuse(c as C, 413, "メールサイズが上限を超えています。"),
    }),
  );

  const run = async (c: C, operation: ExternalMailOperation) => {
    const client = operator(c.env);
    if (!client) return refuse(c, 503, "問い合わせ基盤につながっていません。");
    const subject = c.get("auditContext").actorSubject;
    if (!subject) return refuse(c, 403, "この操作は許可されていません。");
    const result = await client.externalMail(operation, { id: subject });
    if (!result.ok) return refuse(c, STATUS[result.error.code] ?? 502, result.error.message);
    return c.json({ ok: true, data: result.value }, 200, { "cache-control": "private, no-store" });
  };

  routes.get("/conversations", (c) =>
    run(c, { kind: "conversations", query: Object.fromEntries(new URL(c.req.url).searchParams) }),
  );
  routes.put("/conversations/:id/read", (c) => run(c, { kind: "markRead", id: id(c) }));
  routes.get("/imports", (c) => run(c, { kind: "imports" }));
  routes.post("/imports", async (c) => run(c, { kind: "manualImport", input: await fields(c) }));
  routes.get("/imports/:id", (c) => run(c, { kind: "importDetail", id: id(c) }));
  routes.delete("/imports/:id", (c) => run(c, { kind: "discard", id: id(c) }));
  routes.put("/imports/:id/eml", async (c) => {
    if (!c.req.header("content-type")?.startsWith("message/rfc822"))
      return refuse(c, 415, "メールファイル（.eml）を選んでください。");
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    if (bytes.length === 0 || bytes.length > 5 * MIB)
      return refuse(c, 413, "メールサイズが上限を超えています。");
    return run(c, { kind: "uploadEml", id: id(c), bytes });
  });
  routes.post("/imports/:id/approve", async (c) =>
    run(c, { kind: "approve", id: id(c), input: await fields(c) }),
  );
  routes.post("/imports/:id/relink", async (c) => {
    const { threadId } = await fields(c);
    return run(c, {
      kind: "relink",
      id: id(c),
      threadId: typeof threadId === "string" ? threadId : "",
    });
  });
  routes.get("/identities", (c) => run(c, { kind: "identities" }));
  routes.get("/outbound", (c) => {
    const threadId = c.req.query("threadId");
    return run(c, { kind: "outbound", ...(threadId ? { threadId } : {}) });
  });
  routes.put("/outbound", async (c) => run(c, { kind: "saveDraft", input: await fields(c) }));
  routes.post("/outbound/:id/send", async (c) =>
    run(c, { kind: "send", id: id(c), revision: Number((await fields(c))["revision"]) }),
  );
  routes.post("/outbound/:id/retry", (c) => run(c, { kind: "retry", id: id(c) }));

  return routes;
}
