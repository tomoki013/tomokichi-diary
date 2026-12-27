import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("cloudflare:workers", () => ({
  WorkerEntrypoint: class {
    readonly mocked = true;
  },
}));
vi.mock("../access.js", () => ({
  verifyAccessJwt: vi.fn(),
}));

import { OperatorIdentity } from "../index.js";
import { verifyAccessJwt } from "../access.js";
import type { Env } from "../env.js";

const TEAM = "tomoki-ttttt.cloudflareaccess.com";

function entrypoint(caller = "tomokichi-diary-mcp", overrides: Partial<Env> = {}) {
  const entry = Object.create(OperatorIdentity.prototype) as OperatorIdentity;
  Object.assign(entry, {
    ctx: { props: { caller } },
    env: {
      ACCESS_TEAM_DOMAIN: TEAM,
      ACCESS_AUD: "admin-audience",
      OPERATOR_ACCESS_AUDS: { write: "write-aud", reports: "reports-aud", read: "read-aud" },
      ...overrides,
    },
  });
  return entry;
}
const request = (assertion?: string) =>
  new Request("https://internal/operator-identity", {
    headers: assertion ? { "cf-access-jwt-assertion": assertion } : {},
  });

describe("operator identity entrypoint", () => {
  // A token here is the audience it was issued for.
  beforeEach(() =>
    vi
      .mocked(verifyAccessJwt)
      .mockReset()
      .mockImplementation(async (token, team, audience) =>
        team === TEAM && token === audience
          ? { subject: "owner", email: "owner@example.com" }
          : null,
      ),
  );

  it("names the access of the application that issued the token", async () => {
    for (const access of ["read", "reports", "write"]) {
      const response = await entrypoint().fetch(request(`${access}-aud`));
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ subject: "owner", access });
    }
  });

  it("refuses other callers, the admin's own token, and anything unverified", async () => {
    expect((await entrypoint("untrusted-worker").fetch(request("read-aud"))).status).toBe(403);
    expect(verifyAccessJwt).not.toHaveBeenCalled();
    for (const assertion of [undefined, "invalid", "admin-audience"])
      expect((await entrypoint().fetch(request(assertion))).status).toBe(401);
    for (const auds of [undefined, { read: "" }])
      expect(
        (
          await entrypoint(undefined, { OPERATOR_ACCESS_AUDS: auds } as Partial<Env>).fetch(
            request("read-aud"),
          )
        ).status,
      ).toBe(401);
  });
});
