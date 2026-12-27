import { createMcpHandler } from "agents/mcp/server";
import { operatorFetch, type OperatorEnv } from "./operator.js";
import { createServer } from "./server.js";
import { MCP_ORIGIN, operatorAccess } from "./hosts.js";
import { publicRequest } from "./public-limit.js";
import evidenceAppHtml from "../ui-dist/index.html";

const privateHeaders = (response: Response) => {
  const headers = new Headers(response.headers);
  headers.set("cache-control", "private, no-store");
  headers.set("x-robots-tag", "noindex, nofollow");
  return new Response(response.body, { status: response.status, headers });
};

interface Env extends OperatorEnv {
  SITE_ORIGIN: string;
  PUBLIC_MCP_LIMITER?: RateLimit;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const access = operatorAccess(url);
    if (access) return privateHeaders(await operatorFetch(request, env, ctx, access));
    if (url.origin !== MCP_ORIGIN) return new Response("Not found", { status: 404 });
    if (url.pathname === "/health") return Response.json({ status: "ok" });
    if (url.pathname !== "/mcp") return new Response("Not found", { status: 404 });
    const admitted = await publicRequest(request, env.PUBLIC_MCP_LIMITER);
    if (admitted instanceof Response) return admitted;
    return createMcpHandler(() => createServer(env.SITE_ORIGIN, evidenceAppHtml))(
      admitted,
      env,
      ctx,
    );
  },
};
