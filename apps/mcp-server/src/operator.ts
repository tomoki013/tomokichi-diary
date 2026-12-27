import { createMcpHandler } from "agents/mcp/server";
import type { OperatorAccess } from "./hosts.js";
import { createOperatorServer } from "./operator-server.js";
import { ownerSubject, type IdentityEnv } from "./owner.js";
import { uploadPage } from "./report-upload.js";
import { clientNameFromRequest, toolNameFromRequest } from "./request-context.js";
import { operationCaller } from "./tools.js";

export interface OperatorEnv extends IdentityEnv {
  /** The API's `AdminOperator` entrypoint, where the tools run `/v1/admin/ops/*`. */
  OPERATOR_API?: { fetch(request: Request): Promise<Response> };
}

/** Serves one of the operator hosts (hosts.ts) to the owner. */
export async function operatorFetch(
  request: Request,
  env: OperatorEnv,
  ctx: ExecutionContext,
  access: OperatorAccess,
): Promise<Response> {
  const url = new URL(request.url);
  const upload = access === "reports" && url.pathname === "/upload";
  if (!upload && url.pathname !== "/mcp") return new Response("Not found", { status: 404 });
  const subject = await ownerSubject(request, env, access);
  if (!subject) return new Response("Forbidden", { status: 403 });
  const api = env.OPERATOR_API;
  if (!api) return new Response("Operator unavailable", { status: 503 });
  if (upload) return uploadPage(request, api, subject, url.searchParams.get("id") ?? "");

  const writes = access === "write";
  const ingest = access === "reports";
  const clientName = clientNameFromRequest(request);
  const toolName = await toolNameFromRequest(request);
  const call = operationCaller((req) => api.fetch(req), "https://api.tomokichidiary.com", {
    "x-request-id": crypto.randomUUID(),
    "x-operator-audit-context": JSON.stringify({
      actorType: "remote-operator",
      actorSubject: subject,
      ...(clientName ? { clientName, clientTrust: "self-asserted" } : { clientTrust: "unknown" }),
      operatorWrite: writes,
      operatorIngest: ingest,
      ...(toolName ? { mcpToolName: toolName } : {}),
    }),
  });
  return createMcpHandler(() => createOperatorServer(call, writes, ingest), { route: "/mcp" })(
    request,
    env,
    ctx,
  );
}
