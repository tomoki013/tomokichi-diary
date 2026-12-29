import { beforeEach, describe, expect, it } from "vitest";
import { createTestContext } from "@tomokichi/infra-d1/testing-context";
import type { AppContext } from "@tomokichi/application";
import { createProjectOperatorClient, type ProjectOperatorApi } from "@inquiry-platform/sdk";
import { createApp } from "../app.js";
import type { Env } from "../env.js";
import { INQUIRY_PROJECT_SLUG } from "../inquiry.js";

/*
 * The status platform reads the contact pipeline's state through
 * /internal/status-probe. It must stay invisible without the right token,
 * call the platform read-only, and say nothing beyond states and two numbers.
 */

const TOKEN = "probe-token-for-tests-0123456789abcdef";
const baseEnv = {
  STATUS_PROBE_TOKEN: TOKEN,
  TURNSTILE_SECRET_KEY: "turnstile-secret",
} as unknown as Env;

let ctx: AppContext;
let calls: string[];
let answers: Partial<Record<keyof ProjectOperatorApi, () => Promise<unknown>>>;

const platform = new Proxy({} as ProjectOperatorApi, {
  get: (_target, method: string) => async () => {
    calls.push(method);
    const answer = answers[method as keyof ProjectOperatorApi];
    if (answer) return answer();
    if (method === "project")
      return {
        ok: true,
        value: { id: "p", slug: INQUIRY_PROJECT_SLUG, name: "x", mailConfigured: true },
      };
    if (method === "listDeliveryJobs") return { ok: true, value: { items: [], total: 0 } };
    throw new Error(`unexpected call: ${method}`);
  },
});

function app(bound = true) {
  return createApp({
    contextFactory: () => ctx,
    inquiryOperator: () =>
      bound ? createProjectOperatorClient(platform, INQUIRY_PROJECT_SLUG) : null,
  });
}

function probe(init: { token?: string | null; env?: Partial<Env>; bound?: boolean } = {}) {
  const headers: Record<string, string> = {};
  const token = init.token === undefined ? TOKEN : init.token;
  if (token !== null) headers.authorization = `Bearer ${token}`;
  return app(init.bound ?? true).request("/internal/status-probe", { headers }, {
    ...baseEnv,
    ...init.env,
  } as Env);
}

const job = (state: string, minutesAgo: number) => {
  const at = new Date(Date.now() - minutesAgo * 60_000).toISOString();
  return {
    id: "j",
    projectId: "p",
    kind: "notification_email",
    state,
    attempts: 1,
    lastError: "rejected owner@example.com",
    nextAttemptAt: at,
    createdAt: at,
    updatedAt: at,
  };
};

/** The verdict on these jobs, none of whose contents may show in the answer. */
const delivery = async (items: unknown[], total = items.length) => {
  answers.listDeliveryJobs = async () => ({ ok: true, value: { items, total } });
  const text = await (await probe()).text();
  expect(text).not.toMatch(/owner@|rejected|notification_email/);
  return JSON.parse(text).checks.mail_delivery;
};

beforeEach(async () => {
  ctx = await createTestContext();
  calls = [];
  answers = {};
});

describe("GET /internal/status-probe", () => {
  it("does not exist without a configured token", async () => {
    const response = await probe({ env: { STATUS_PROBE_TOKEN: undefined } });
    expect(response.status).toBe(404);
    expect(calls).toEqual([]);
  });

  it.each([
    ["no token", null],
    ["a wrong token", "wrong-token"],
    ["a prefix of the token", TOKEN.slice(0, 10)],
  ])("answers like a missing route for %s", async (_label, token) => {
    const response = await probe({ token });
    const missing = await app().request("/internal/no-such-route", {}, baseEnv);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      ...(await missing.json()),
      error: expect.objectContaining({ message: "no route for /internal/status-probe" }),
    });
    expect(calls).toEqual([]);
  });

  it("reports a healthy pipeline using read-only platform calls", async () => {
    const response = await probe();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.json();
    expect(body).toMatchObject({
      schema_version: 1,
      checks: {
        inquiry_core: { state: "UP" },
        mail_delivery: { state: "UP", failed: 0, oldest_queued_seconds: 0 },
        turnstile: { state: "UP", configured: true },
      },
    });
    expect(Number.isFinite(Date.parse(body.checked_at))).toBe(true);
    expect(calls.toSorted()).toEqual(["listDeliveryJobs", "project"]);
  });

  it("reports the platform as down when it refuses or does not answer", async () => {
    answers.project = async () => ({ ok: false, error: { code: "UNAVAILABLE", message: "down" } });
    expect((await (await probe()).json()).checks.inquiry_core.state).toBe("DOWN");
    answers.project = async () => {
      throw new Error("binding exploded");
    };
    expect((await (await probe()).json()).checks.inquiry_core.state).toBe("DOWN");
  });

  it("is UNKNOWN, not DOWN, when the binding is not configured", async () => {
    const body = await (await probe({ bound: false })).json();
    expect(body.checks.inquiry_core.state).toBe("UNKNOWN");
    expect(body.checks.mail_delivery).toEqual({
      state: "UNKNOWN",
      failed: null,
      oldest_queued_seconds: null,
    });
  });

  it.each([
    ["a job on its way", [job("queued", 5)], { state: "UP", failed: 0 }],
    ["a failure of two days ago", [job("failed", 48 * 60)], { state: "UP", failed: 0 }],
    ["a failure of today", [job("failed", 60)], { state: "DEGRADED", failed: 1 }],
    ["a queued job that is stuck", [job("queued", 31)], { state: "DEGRADED", failed: 0 }],
    ["a running job that is stuck", [job("running", 31)], { state: "DEGRADED", failed: 0 }],
  ])("judges %s, without any of its contents", async (_label, items, expected) => {
    expect(await delivery(items)).toMatchObject(expected);
  });

  it("says how long the oldest job has waited", async () => {
    const { oldest_queued_seconds } = await delivery([job("queued", 5), job("queued", 60)]);
    expect(oldest_queued_seconds).toBeGreaterThanOrEqual(3600);
    expect(oldest_queued_seconds).toBeLessThan(3660);
  });

  it("does not call a cut-off list fine, but does report the trouble in it", async () => {
    expect(await delivery([job("failed", 48 * 60)], 101)).toEqual({
      state: "UNKNOWN",
      failed: null,
      oldest_queued_seconds: null,
    });
    expect(await delivery([job("failed", 60)], 101)).toMatchObject({ state: "DEGRADED" });
  });

  it.each([
    ["refuses", async () => ({ ok: false, error: { code: "FORBIDDEN", message: "no" } })],
    [
      "fails",
      async () => {
        throw new Error("binding exploded");
      },
    ],
    ["does not answer", () => new Promise(() => {})],
  ])("says delivery is unknown, never 'fine', when the platform %s", async (_label, answer) => {
    answers.listDeliveryJobs = answer;
    const { checks } = await (await probe()).json();
    expect(checks.inquiry_core.state).toBe("UP");
    expect(checks.mail_delivery).toEqual({
      state: "UNKNOWN",
      failed: null,
      oldest_queued_seconds: null,
    });
  });

  it("treats a missing Turnstile secret as a closed form", async () => {
    const body = await (await probe({ env: { TURNSTILE_SECRET_KEY: undefined } })).json();
    expect(body.checks.turnstile).toEqual({ state: "DOWN", configured: false });
  });

  it("is rate limited when the limiter says so", async () => {
    const limiter = { limit: async () => ({ success: false }) };
    const response = await probe({
      env: { STATUS_PROBE_RATE_LIMITER: limiter as unknown as RateLimit },
    });
    expect(response.status).toBe(429);
    expect(calls).toEqual([]);
  });
});
