import { WorkerEntrypoint } from "cloudflare:workers";
import { createApp } from "./app.js";
import type { Env } from "./env.js";
import { OPERATOR_CALLER, operatorFetch } from "./operator.js";
import { verifyAccessJwt } from "./access.js";

const app = createApp();
export default {
  fetch: app.fetch,
};

/** Reached only through the MCP Worker's `OPERATOR_API` binding; see operator.ts. */
export class AdminOperator extends WorkerEntrypoint<Env> {
  override fetch(request: Request): Response | Promise<Response> {
    return operatorFetch(
      request,
      this.env,
      this.ctx,
      (this.ctx.props as { caller?: unknown })?.caller,
    );
  }
}

/**
 * Who an operator MCP request is from, and which of its hosts Access admitted
 * them to. Each host has its own Access application, so the audience says what
 * the connection may do; the admin's own audience is not one of them.
 */
export class OperatorIdentity extends WorkerEntrypoint<Env> {
  override async fetch(request: Request): Promise<Response> {
    if ((this.ctx.props as { caller?: unknown })?.caller !== OPERATOR_CALLER)
      return new Response("Forbidden", { status: 403 });
    if (new URL(request.url).pathname !== "/operator-identity")
      return new Response("Not found", { status: 404 });
    const assertion = request.headers.get("cf-access-jwt-assertion");
    const team = this.env.ACCESS_TEAM_DOMAIN?.trim();
    if (assertion && team)
      for (const [access, audience] of Object.entries(this.env.OPERATOR_ACCESS_AUDS ?? {})) {
        const identity = audience ? await verifyAccessJwt(assertion, team, audience) : null;
        if (identity)
          return Response.json(
            { subject: identity.subject, access },
            { headers: { "cache-control": "no-store" } },
          );
      }
    return new Response("Unauthorized", { status: 401 });
  }
}
