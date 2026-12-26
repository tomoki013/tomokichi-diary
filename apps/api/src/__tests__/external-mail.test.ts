import { beforeEach, describe, expect, it } from "vitest";
import {
  createProjectOperatorClient,
  type IntakeResult,
  type ProjectOperatorApi,
} from "@inquiry-platform/sdk";
import type { AppContext } from "@tomokichi/application";
import { createTestContext } from "@tomokichi/infra-d1/testing-context";
import { createApp } from "../app.js";
import type { Env } from "../env.js";
import { INQUIRY_PROJECT_SLUG } from "../inquiry.js";

const env = {
  ACCESS_TEAM_DOMAIN: "team.example",
  ACCESS_AUD: "aud",
  ADMIN_TOKEN: "secret",
} as Env;
const ORIGIN = "https://admin.example";
let ctx: AppContext;
let calls: unknown[][];
let answer: IntakeResult<unknown>;

beforeEach(async () => {
  ctx = await createTestContext();
  calls = [];
  answer = { ok: true, value: [] };
});

function call(path: string, init: RequestInit = {}, headers: Record<string, string> = {}) {
  const platform = {
    externalMail: async (...args: unknown[]) => {
      calls.push(args);
      return answer;
    },
  } as unknown as ProjectOperatorApi;
  return createApp({
    contextFactory: () => ctx,
    verifyAccess: async () => ({ subject: "owner-subject", email: "owner@example.com" }),
    inquiryOperator: () => createProjectOperatorClient(platform, INQUIRY_PROJECT_SLUG),
  }).request(
    `${ORIGIN}/v1/admin/external-mail${path}`,
    { ...init, headers: { "cf-access-jwt-assertion": "jwt", ...headers } },
    env,
  );
}
const json = { origin: ORIGIN, "content-type": "application/json" };

describe("the admin's external mail", () => {
  it("asks the platform as the signed-in person, for this site only", async () => {
    const response = await call("/conversations?origin=manual&limit=30");
    expect(await response.json()).toEqual({ ok: true, data: [] });
    await call("/outbound/m1/send", { method: "POST", body: '{"revision":2}' }, json);
    await call(
      "/imports/i1/eml",
      { method: "PUT", body: "From: a" },
      { origin: ORIGIN, "content-type": "message/rfc822" },
    );
    const who = { id: "owner-subject" };
    expect(calls).toEqual([
      ["tomokichi-diary", { kind: "conversations", query: { origin: "manual", limit: "30" } }, who],
      ["tomokichi-diary", { kind: "send", id: "m1", revision: 2 }, who],
      [
        "tomokichi-diary",
        { kind: "uploadEml", id: "i1", bytes: new TextEncoder().encode("From: a") },
        who,
      ],
    ]);
  });

  it("refuses another site's request, and anyone who is not signed in as a person", async () => {
    const send = { method: "POST", body: '{"revision":2}' };
    for (const origin of ["https://evil.example", ""])
      expect((await call("/outbound/m1/send", send, { ...json, origin })).status).toBe(403);
    const token = { "cf-access-jwt-assertion": "", authorization: "Bearer secret" };
    expect((await call("/imports", {}, token)).status).toBe(403);
    expect((await call("/imports", {}, { "cf-access-jwt-assertion": "" })).status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it("passes the platform's refusal on in the words the screen shows", async () => {
    answer = { ok: false, error: { code: "NOT_FOUND", message: "見つかりません" } };
    const response = await call("/imports/i1");
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ ok: false, error: { message: "見つかりません" } });
  });
});
