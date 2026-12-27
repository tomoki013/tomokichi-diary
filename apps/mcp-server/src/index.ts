import { createMcpHandler } from "agents/mcp/server";
import { analyticsOAuth, analyticsOAuthEnv, type AnalyticsEnv } from "./analytics-auth.js";
import { isOperatorPath, operatorFetch, type OperatorEnv } from "./operator-auth.js";
import { createServer } from "./server.js";
import { servedHere } from "./hosts.js";
import { publicRequest } from "./public-limit.js";
import evidenceAppHtml from "../ui-dist/index.html";
export { OperatorConnections } from "./connections.js";

const privateHeaders = (response: Response) => {
  const headers = new Headers(response.headers);
  headers.set("cache-control", "private, no-store");
  headers.set("x-robots-tag", "noindex, nofollow");
  return new Response(response.body, { status: response.status, headers });
};

interface Env extends AnalyticsEnv, OperatorEnv {
  SITE_ORIGIN: string;
  PUBLIC_MCP_LIMITER?: RateLimit;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (!servedHere(url)) return new Response("Not found", { status: 404 });
    if (
      (url.pathname === "/analytics/oauth/register" ||
        url.pathname === "/operator/oauth/register") &&
      request.method === "POST"
    ) {
      if (!env.OAUTH_REGISTRATION_LIMITER) return new Response("Unavailable", { status: 503 });
      const digest = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(request.headers.get("cf-connecting-ip") ?? "unknown"),
      );
      const key = Array.from(new Uint8Array(digest), (byte) =>
        byte.toString(16).padStart(2, "0"),
      ).join("");
      if (!(await env.OAUTH_REGISTRATION_LIMITER.limit({ key })).success)
        return new Response("Too many registrations", {
          status: 429,
          headers: { "retry-after": "60", "cache-control": "no-store" },
        });
    }
    if (url.pathname === "/health") return Response.json({ status: "ok" });
    if (isOperatorPath(url.pathname)) return privateHeaders(await operatorFetch(request, env, ctx));
    if (
      url.pathname.startsWith("/analytics/") ||
      url.pathname === "/analytics-connect" ||
      url.pathname.startsWith("/.well-known/oauth-")
    ) {
      return privateHeaders(await analyticsOAuth.fetch(request, analyticsOAuthEnv(env), ctx));
    }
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
