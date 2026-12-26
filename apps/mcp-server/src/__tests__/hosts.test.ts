import { expect, it, vi } from "vitest";
vi.mock("cloudflare:workers", () => ({
  WorkerEntrypoint: class {
    fetch() {}
  },
}));
import { servedHere } from "../hosts";

const served = (url: string) => servedHere(new URL(url));

it("answers only on mcp.tomokichidiary.com", () => {
  // The retired consent paths and issuers: gone from the old host and the admin.
  for (const url of [
    "https://tomokichi-diary-mcp.tomoki-ttttt.workers.dev/analytics-connect",
    "https://tomokichi-diary-mcp.tomoki-ttttt.workers.dev/operator-connect",
    "https://tomokichi-diary-mcp.tomoki-ttttt.workers.dev/analytics/mcp",
    "https://tomokichi-diary-mcp.tomoki-ttttt.workers.dev/.well-known/oauth-authorization-server",
    "https://tomokichi-diary-mcp.tomoki-ttttt.workers.dev/mcp",
    "https://admin.tomokichidiary.com/analytics-connect",
    "https://admin.tomokichidiary.com/operator-connect",
  ])
    expect(served(url)).toBe(false);
  expect(served("https://mcp.tomokichidiary.com/mcp")).toBe(true);
  expect(served("https://mcp.tomokichidiary.com/analytics-connect")).toBe(true);
});
