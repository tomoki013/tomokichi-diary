import { beforeEach, describe, expect, it } from "vitest";
import { createTestContext } from "@tomokichi/infra-d1/testing-context";
import type { AppContext } from "@tomokichi/application";
import { createApp } from "../app.js";
import type { Env } from "../env.js";

/*
 * Why this exists: these counts are the only way the status platform can see
 * that readers fail to send a message or press like. They must say whose fault
 * it was, hold nothing about the reader, and never change the answer.
 */

type Point = { indexes: string[]; blobs: string[]; doubles: number[] };

let ctx: AppContext;
let points: Point[];
let accepts: boolean;
const SIGNALS = { writeDataPoint: (point: Point) => void points.push(point) };

const env = (more: object = {}) =>
  ({
    TURNSTILE_SECRET_KEY: "secret",
    IP_HASH_SALT: "salt",
    CONTACT_RATE_LIMITER: { limit: async () => ({ success: true }) },
    SIGNALS,
    ...more,
  }) as unknown as Env;
const app = () =>
  createApp({ contextFactory: () => ctx, verifyChallenge: async (_s, token) => token === "ok" });
const outcomes = () => points.map(({ blobs }) => blobs.slice(0, 2).join(":"));

const valid = {
  name: "ともきち",
  email: "reader@example.com",
  subject: "記事について",
  body: "アブシンベルへのバスの時刻について教えてください。",
  "cf-turnstile-response": "ok",
};
const send = (fields: Record<string, string>, bindings = env()) =>
  app().request(
    "/v1/contact",
    {
      method: "POST",
      headers: { accept: "application/json", "cf-connecting-ip": "203.0.113.5" },
      body: new URLSearchParams(fields),
    },
    bindings,
  );
const press = (path: string, visitorId: string, bindings = env()) =>
  app().request(
    path,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ visitorId }),
    },
    bindings,
  );

beforeEach(async () => {
  points = [];
  accepts = true;
  ctx = {
    ...(await createTestContext()),
    inquiry: { file: async () => (accepts ? { ticketNumber: "TK-000001" } : null) },
  };
});

describe("contact", () => {
  it("counts sent, refused and failed apart, with nothing the reader wrote", async () => {
    expect((await send(valid)).status).toBe(200);
    await send({ ...valid, "cf-turnstile-response": "bad" });
    accepts = false;
    expect((await send(valid)).status).toBe(503);
    expect(outcomes()).toEqual(["contact:ok", "contact:rejected", "contact:failed"]);
    expect(points[0]?.indexes).toEqual(["tomokichi-diary-api"]);
    expect(JSON.stringify(points)).not.toMatch(/reader@|203\.0|ともきち|アブシンベル/);
  });

  it("does not count a bot as a reader who got through", async () => {
    const response = await send({ ...valid, website: "https://spam.example" });
    expect(await response.json()).toEqual({ result: "sent" });
    expect(outcomes()).toEqual(["contact:rejected"]);
  });
});

describe("like", () => {
  const visitor = "visitor-0123456789abcdefghij";

  it.each(["/v1/likes/missing", "/v1/photo-likes/missing"])(
    "counts a refused press on %s",
    async (path) => {
      await press(path, "short");
      await press(path, visitor);
      expect(outcomes()).toEqual(["like:rejected", "like:rejected"]);
    },
  );

  it("counts a press that breaks on our side as failed", async () => {
    const broken = env({
      LIKE_RATE_LIMITER: {
        limit: async () => {
          throw new Error("limiter down");
        },
      },
    });
    expect((await press("/v1/likes/any", visitor, broken)).status).toBe(500);
    expect(outcomes()).toEqual(["like:failed"]);
  });

  it("does not count reads", async () => {
    await app().request("/v1/likes", {}, env());
    expect(points).toEqual([]);
  });
});

it("answers the same without the binding, or when writing fails", async () => {
  const throwing = {
    writeDataPoint: () => {
      throw new Error("no");
    },
  };
  for (const signals of [undefined, throwing])
    expect((await send(valid, env({ SIGNALS: signals }))).status).toBe(200);
});
