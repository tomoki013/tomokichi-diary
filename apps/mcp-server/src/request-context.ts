/** What the MCP Worker tells the API about a call, beside who made it. */

/** The program a client says it is, from its User-Agent: a claim for the log, never a permission. */
export function clientNameFromRequest(request: Request): string | undefined {
  return /^[A-Za-z0-9_.-]{1,60}/.exec(request.headers.get("user-agent") ?? "")?.[0];
}

/**
 * The tool a JSON-RPC call names, for the audit log. Caller-supplied headers
 * are ignored; the SDK validates the name against the registered tools.
 */
export async function toolNameFromRequest(request: Request): Promise<string | undefined> {
  try {
    const value = (await request.clone().json()) as {
      method?: unknown;
      params?: { name?: unknown };
    };
    if (value.method !== "tools/call" || typeof value.params?.name !== "string") return undefined;
    return /^[A-Za-z0-9_.-]{1,100}$/.test(value.params.name) ? value.params.name : undefined;
  } catch {
    return undefined;
  }
}
