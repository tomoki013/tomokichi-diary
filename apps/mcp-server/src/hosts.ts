/** The public travel knowledge, open to anyone. */
export const MCP_ORIGIN = "https://mcp.tomokichidiary.com";

/** What a connection may do: read, also hand over report files, or everything. */
export type OperatorAccess = "read" | "reports" | "write";

/**
 * The owner's management MCP. Each host has its own Cloudflare Access
 * application (Managed OAuth), so a token issued for one is refused by the
 * others: what a client may do is decided by the URL the owner gave it.
 */
const OPERATOR_HOSTS: Readonly<Record<string, OperatorAccess>> = {
  "https://operator.tomokichidiary.com": "write",
  "https://operator-reports.tomokichidiary.com": "reports",
  "https://operator-read.tomokichidiary.com": "read",
};

export function operatorAccess(url: URL): OperatorAccess | undefined {
  return Object.hasOwn(OPERATOR_HOSTS, url.origin) ? OPERATOR_HOSTS[url.origin] : undefined;
}
