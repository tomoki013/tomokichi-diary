import type { OperatorAccess } from "./hosts.js";

export function escapeHtml(text: string) {
  return text.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
}

export interface IdentityEnv {
  /** The API's `OperatorIdentity` entrypoint, which verifies the Access token. */
  OPERATOR_IDENTITY?: { fetch(request: Request): Promise<Response> };
  /** Access subject of the one person who may connect. Unset closes everything. */
  OPERATOR_OWNER_SUBJECT?: string;
}

/**
 * The owner's Access subject, if Access signed this request for the owner and
 * for exactly this host's application. Access refuses everyone else before the
 * Worker runs; this is what holds if a host ever loses its application.
 */
export async function ownerSubject(
  request: Request,
  env: IdentityEnv,
  access: OperatorAccess,
): Promise<string | null> {
  const owner = env.OPERATOR_OWNER_SUBJECT;
  const assertion = request.headers.get("cf-access-jwt-assertion");
  if (!owner || !assertion) return null;
  const response = await env.OPERATOR_IDENTITY?.fetch(
    new Request("https://internal/operator-identity", {
      headers: { "cf-access-jwt-assertion": assertion },
    }),
  );
  if (!response?.ok) return null;
  const identity = (await response.json()) as { subject?: string; access?: string };
  return identity.subject === owner && identity.access === access ? owner : null;
}
