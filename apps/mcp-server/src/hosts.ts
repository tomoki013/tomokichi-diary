import { MCP_ORIGIN } from "./owner.js";

/** Everything is served on mcp.tomokichidiary.com alone; the workers.dev URL is off. */
export function servedHere(url: URL): boolean {
  return url.origin === MCP_ORIGIN;
}
