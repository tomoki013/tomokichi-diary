export const MCP_ORIGIN = "https://mcp.tomokichidiary.com";

export function escapeHtml(text: string) {
  return text.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
}

/** The verified Access subject of the person at the consent page, if it is `owner`. */
export async function ownerIdentity(
  request: Request,
  env: { CONSENT_IDENTITY?: { fetch(request: Request): Promise<Response> } },
  owner: string | undefined,
): Promise<string | null> {
  if (!owner) return null;
  const assertion = request.headers.get("cf-access-jwt-assertion");
  if (!assertion) return null;
  // Consent pages live only on mcp.tomokichidiary.com, behind their own Access app.
  if (new URL(request.url).origin !== MCP_ORIGIN) return null;
  const response = await env.CONSENT_IDENTITY?.fetch(
    new Request("https://internal/mcp-consent-identity", {
      headers: { "cf-access-jwt-assertion": assertion },
    }),
  );
  if (!response?.ok) return null;
  const { subject } = (await response.json()) as { subject?: string };
  return subject === owner ? subject : null;
}
