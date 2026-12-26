import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTestContext } from "@tomokichi/infra-d1/testing-context";
import {
  fixedClock,
  retryContacts,
  type AppContext,
  type ContactFiling,
  type OperatorNotice,
} from "@tomokichi/application";
import { instantFrom } from "@tomokichi/domain";
import type { IntakeBinding } from "@inquiry-platform/sdk";
import { createApp } from "../app.js";
import type { Env } from "../env.js";
import { createContactOutbox } from "../contact-outbox.js";
import { createOperatorNotices, NOTICE_SERVICE } from "../operator-notices.js";
import { createInquiryInbox, INQUIRY_PROJECT_BY_LANE, INQUIRY_PROJECT_SLUG } from "../inquiry.js";

/*
 * Why this exists: `/v1/contact` is the only unauthenticated write in the
 * system. The HTTP layer — Turnstile, the honeypot, the rate limit, the
 * fail-closed secrets and the redirect-with-reason — is where it is decided
 * what reaches the inquiry platform. These run the real Hono app with the
 * challenge verifier, the limiter and the platform stood in for.
 */

const SITE = "https://tomokichidiary.com";
const KEY = btoa("0123456789abcdef0123456789abcdef");

let ctx: AppContext;
let filed: ContactFiling[];
let accepts: boolean;
let notices: OperatorNotice[];
let hubAccepts: boolean;
let woken: number;
let limiterKeys: string[];
let limiterAllows: boolean;

function configured(): Env {
  return {
    TURNSTILE_SECRET_KEY: "secret",
    IP_HASH_SALT: "salt",
    PUBLIC_SITE_URL: SITE,
    CONTACT_RATE_LIMITER: {
      limit: async ({ key }: { key: string }) => {
        limiterKeys.push(key);
        return { success: limiterAllows };
      },
    },
  } as unknown as Env;
}

function form(fields: Record<string, string>): RequestInit {
  const body = new URLSearchParams(fields);
  return {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      "cf-connecting-ip": "203.0.113.5",
    },
    body,
  };
}

/** What the contact page's fetch sends: the same form, asking for JSON back. */
function asJson(init: RequestInit): RequestInit {
  return {
    ...init,
    headers: { ...(init.headers as Record<string, string>), accept: "application/json" },
  };
}

const valid = {
  name: "ともきち",
  email: "reader@example.com",
  subject: "記事について",
  body: "アブシンベルへのバスの時刻について教えてください。",
  "cf-turnstile-response": "token-ok",
};

function appWith(verifyChallenge: (secret: string, token: string) => Promise<boolean>) {
  return createApp({
    contextFactory: () => ctx,
    verifyChallenge: (secret, token) => verifyChallenge(secret, token),
  });
}

beforeEach(async () => {
  filed = [];
  accepts = true;
  notices = [];
  hubAccepts = true;
  woken = 0;
  limiterKeys = [];
  limiterAllows = true;
  const base = await createTestContext();
  ctx = {
    ...base,
    inquiry: {
      file: async (filing) => {
        filed.push(filing);
        return accepts ? { ticketNumber: "TK-000001" } : null;
      },
    },
    contactOutbox: createContactOutbox(base.repos.contactOutbox, KEY, {
      getByName: () => ({
        wake: async () => {
          woken++;
        },
      }),
    }),
    operatorNotices: {
      publish: async (notice) => {
        notices.push(notice);
        return hubAccepts;
      },
    },
  };
});

describe("POST /v1/contact", () => {
  it("files a valid submission, keeps no copy and redirects back with ?sent=1", async () => {
    const app = appWith(async (secret, token) => secret === "secret" && token === "token-ok");
    const response = await app.request("/v1/contact", form(valid), configured());
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(`${SITE}/contact?sent=1`);

    // The platform announces the new ticket; the blog sends nothing of its own.
    expect(notices).toHaveLength(0);
    expect(filed).toHaveLength(1);
    expect(filed[0]).toMatchObject({
      email: "reader@example.com",
      subject: "記事について",
      lane: "general",
    });
    expect(filed[0]?.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    // The address reaches the limiter only as a salted hash, and the platform not at all.
    expect(limiterKeys[0]).not.toContain("203.0.113.5");
    expect(JSON.stringify(filed[0])).not.toContain("203.0.113.5");
    // The copy made before filing is gone.
    expect(await ctx.repos.contactOutbox.list(10)).toHaveLength(0);
    expect(await ctx.repos.contactMessages.list(10)).toHaveLength(0);
  });

  it("files a topic key under its label and lane", async () => {
    const app = appWith(async () => true);
    const response = await app.request(
      "/v1/contact",
      form({ ...valid, subject: "work" }),
      configured(),
    );
    expect(response.headers.get("location")).toBe(`${SITE}/contact?sent=1`);
    expect(filed[0]).toMatchObject({ subject: "お仕事・取材の相談", lane: "media" });
  });

  it("refuses a topic the form does not offer, before the rate limit", async () => {
    const app = appWith(async () => true);
    const response = await app.request(
      "/v1/contact",
      form({ ...valid, subject: "SEO対策のご提案" }),
      configured(),
    );
    expect(response.headers.get("location")).toBe(`${SITE}/contact?error=invalid`);
    expect(limiterKeys).toHaveLength(0);
    expect(filed).toHaveLength(0);
  });

  it("fails closed when a secret or the limiter is missing", async () => {
    const app = appWith(async () => true);
    const { TURNSTILE_SECRET_KEY, IP_HASH_SALT, CONTACT_RATE_LIMITER } = configured();
    for (const env of [
      { IP_HASH_SALT, CONTACT_RATE_LIMITER },
      { TURNSTILE_SECRET_KEY, CONTACT_RATE_LIMITER },
      { TURNSTILE_SECRET_KEY, IP_HASH_SALT },
      { PUBLIC_SITE_URL: SITE },
    ]) {
      const response = await app.request("/v1/contact", form(valid), env as unknown as Env);
      // Back to the form with a message, never a bare error body.
      expect(response.status).toBe(303);
      expect(response.headers.get("location")).toBe(`${SITE}/contact?error=unavailable`);
    }
    expect(filed).toHaveLength(0);
  });

  it("silently drops a submission that filled the honeypot", async () => {
    const app = appWith(async () => true);
    const response = await app.request(
      "/v1/contact",
      form({ ...valid, website: "https://spam.example" }),
      configured(),
    );
    // Looks like success to the bot; nothing is filed.
    expect(response.headers.get("location")).toBe(`${SITE}/contact?sent=1`);
    expect(filed).toHaveLength(0);
  });

  it("rejects a missing or failed challenge without filing anything", async () => {
    const app = appWith(async (_secret, token) => token === "token-ok");
    const missing = await app.request(
      "/v1/contact",
      form({ ...valid, "cf-turnstile-response": "" }),
      configured(),
    );
    expect(missing.headers.get("location")).toBe(`${SITE}/contact?error=challenge`);
    const failed = await app.request(
      "/v1/contact",
      form({ ...valid, "cf-turnstile-response": "token-bad" }),
      configured(),
    );
    expect(failed.headers.get("location")).toBe(`${SITE}/contact?error=challenge`);
    expect(filed).toHaveLength(0);
  });

  it("reports invalid input without spending the sender's rate limit", async () => {
    const app = appWith(async () => true);
    const short = await app.request("/v1/contact", form({ ...valid, body: "短い" }), configured());
    expect(short.headers.get("location")).toBe(`${SITE}/contact?error=invalid`);

    const empty = await app.request("/v1/contact", { method: "POST" }, configured());
    expect(empty.headers.get("location")).toBe(`${SITE}/contact?error=invalid`);

    expect(limiterKeys).toHaveLength(0);
    expect(filed).toHaveLength(0);
  });

  it("reports a too-fast resubmission without filing it", async () => {
    const app = appWith(async () => true);
    limiterAllows = false;
    const response = await app.request("/v1/contact", form(valid), configured());
    expect(response.headers.get("location")).toBe(`${SITE}/contact?error=toofast`);
    expect(filed).toHaveLength(0);
  });

  it("accepts and keeps an encrypted copy when the platform refused", async () => {
    const app = appWith(async () => true);
    accepts = false;
    const response = await app.request("/v1/contact", form(valid), configured());
    expect(response.headers.get("location")).toBe(`${SITE}/contact?sent=1`);
    expect(woken).toBe(1);

    const rows = await ctx.repos.contactOutbox.list(10);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).toBe(filed[0]?.idempotencyKey);
    for (const secret of [valid.name, valid.email, valid.body])
      expect(JSON.stringify(rows)).not.toContain(secret);
    expect((await ctx.contactOutbox?.waiting(10))?.[0]?.filing).toEqual(filed[0]);
  });

  it("accepts a filed message even when no copy could be made", async () => {
    const app = appWith(async () => true);
    ctx = { ...ctx, contactOutbox: undefined };
    const response = await app.request("/v1/contact", form(valid), configured());
    expect(response.headers.get("location")).toBe(`${SITE}/contact?sent=1`);
  });

  it("tells the sender to try again when it was neither filed nor stored", async () => {
    const app = appWith(async () => true);
    accepts = false;
    for (const contactOutbox of [
      undefined,
      createContactOutbox(ctx.repos.contactOutbox, "not a key", {
        getByName: () => ({ wake: async () => {} }),
      }),
    ]) {
      ctx = { ...ctx, contactOutbox };
      const refused = await app.request("/v1/contact", form(valid), configured());
      expect(refused.headers.get("location")).toBe(`${SITE}/contact?error=unavailable`);
    }
  });

  it("sends the sender back to the form when something throws", async () => {
    const app = appWith(async () => {
      throw new Error("siteverify timed out");
    });
    const response = await app.request("/v1/contact", form(valid), configured());
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(`${SITE}/contact?error=unavailable`);
    expect(filed).toHaveLength(0);
  });

  it("answers the page's fetch with JSON instead of a redirect", async () => {
    const app = appWith(async (_secret, token) => token === "token-ok");

    const sent = await app.request("/v1/contact", asJson(form(valid)), configured());
    expect(sent.status).toBe(200);
    expect(await sent.json()).toEqual({ result: "sent" });

    const challenge = await app.request(
      "/v1/contact",
      asJson(form({ ...valid, "cf-turnstile-response": "token-bad" })),
      configured(),
    );
    expect(challenge.status).toBe(400);
    expect(await challenge.json()).toEqual({ result: "challenge" });

    limiterAllows = false;
    const tooFast = await app.request("/v1/contact", asJson(form(valid)), configured());
    expect(tooFast.status).toBe(429);
    expect(await tooFast.json()).toEqual({ result: "toofast" });

    const unconfigured = await app.request("/v1/contact", asJson(form(valid)), {
      PUBLIC_SITE_URL: SITE,
    } as unknown as Env);
    expect(unconfigured.status).toBe(503);
    expect(await unconfigured.json()).toEqual({ result: "unavailable" });
  });
});

const binding = (submitContact: IntakeBinding["submitContact"]) =>
  ({ submitContact }) as unknown as IntakeBinding;

describe("createInquiryInbox", () => {
  const filing: ContactFiling = {
    idempotencyKey: "test-filing-1",
    lane: "general",
    name: "ともきち",
    email: "reader@example.com",
    subject: "記事について",
    body: "アブシンベルへのバスの時刻について教えてください。",
  };

  it("files a web-form contact for this site's project", async () => {
    const submitContact = vi.fn().mockResolvedValue({
      ok: true,
      value: { ticketNumber: "TK-000001", receiptId: "r1", status: "OPEN", duplicate: false },
    });
    expect(await createInquiryInbox(binding(submitContact)).file(filing)).toEqual({
      ticketNumber: "TK-000001",
    });
    expect(submitContact).toHaveBeenCalledWith({
      projectSlug: INQUIRY_PROJECT_SLUG,
      idempotencyKey: filing.idempotencyKey,
      name: filing.name,
      email: filing.email,
      subject: filing.subject,
      message: filing.body,
      channel: "web_form",
    });
  });

  it("treats a refusal and a thrown binding alike", async () => {
    const refused = vi.fn().mockResolvedValue({
      ok: false,
      error: { code: "FORBIDDEN", message: "not granted" },
    });
    expect(await createInquiryInbox(binding(refused)).file(filing)).toBeNull();
    const thrown = vi.fn().mockRejectedValue(new Error("binding is down"));
    expect(await createInquiryInbox(binding(thrown)).file(filing)).toBeNull();
  });

  it("files every lane to a project both bindings are granted", () => {
    const config = readFileSync(new URL("../../cloudflare.config.ts", import.meta.url), "utf8");
    for (const slug of Object.values(INQUIRY_PROJECT_BY_LANE)) {
      expect(config).toContain(`projects: ["${slug}"`);
    }
  });

  it("is granted exactly this site's project in cloudflare.config.ts", () => {
    const config = readFileSync(new URL("../../cloudflare.config.ts", import.meta.url), "utf8");
    const block = config.slice(config.indexOf("INQUIRY: bindings.worker("));
    const intake = block.slice(0, block.indexOf("}),"));
    expect(intake).toMatch(/exportName: "Intake"/);
    expect(intake).toContain(`projects: ["${INQUIRY_PROJECT_SLUG}"]`);
  });
});

const MINUTE = 60_000;
const later = (ms: number) => ({ ...ctx, clock: fixedClock(instantFrom(Date.now() + ms)) });

/** Leaves one message waiting, as a submission during an outage does. */
async function outage() {
  accepts = false;
  await appWith(async () => true).request("/v1/contact", form(valid), configured());
}

describe("retryContacts", () => {
  it("files a waiting message under its own key once the platform is back", async () => {
    await outage();
    accepts = true;
    expect(await retryContacts(later(MINUTE))).toBeNull();
    expect(filed).toHaveLength(2);
    expect(filed[1]).toEqual(filed[0]);
    expect(await ctx.repos.contactOutbox.list(10)).toHaveLength(0);
    expect(notices).toHaveLength(0);
  });

  it("tells the owner, without the message, while it is still waiting", async () => {
    await outage();
    expect(await retryContacts(later(0))).toBe(MINUTE);
    expect(notices).toHaveLength(0);

    expect(await retryContacts(later(2 * MINUTE))).toBe(5 * MINUTE);
    expect(await retryContacts(later(90 * MINUTE))).toBe(30 * MINUTE);
    expect(await retryContacts(later(25 * 60 * MINUTE))).toBe(30 * MINUTE);
    // The hub drops a repeated id: one notice now, one a day after that.
    expect(new Set(notices.map(({ id }) => id)).size).toBe(2);
    expect(notices.map(({ requiresAction }) => requiresAction)).toEqual([false, false, true]);
    for (const secret of [valid.name, valid.email, valid.body])
      expect(JSON.stringify(notices)).not.toContain(secret);
    expect(await ctx.repos.contactOutbox.list(10)).toHaveLength(1);
  });

  it("asks again soon when the hub did not take the notice", async () => {
    await outage();
    hubAccepts = false;
    expect(await retryContacts(later(90 * MINUTE))).toBe(5 * MINUTE);
  });

  it("keeps a message it cannot decrypt and still files the others", async () => {
    await outage();
    await ctx.repos.contactOutbox.add({
      id: "other-key",
      sealed: "v1.AAAA.AAAA",
      createdAt: instantFrom(Date.now() - 1000),
    });
    accepts = true;
    expect(await retryContacts(later(2 * MINUTE))).toBe(5 * MINUTE);
    expect((await ctx.repos.contactOutbox.list(10)).map(({ id }) => id)).toEqual(["other-key"]);
    expect(notices).toHaveLength(1);
  });

  it("has nothing to do without waiting messages", async () => {
    expect(await retryContacts(ctx)).toBeNull();
  });
});

describe("createOperatorNotices", () => {
  const notice: OperatorNotice = {
    id: "n1",
    kind: "contact.waiting",
    title: "t",
    body: "b",
    requiresAction: false,
  };

  it("counts only a recorded notice as delivered", async () => {
    for (const [status, delivered] of [
      ["accepted", true],
      ["conflict", true],
      ["ignored", false],
      ["unauthorized", false],
    ] as const) {
      const publish = vi.fn().mockResolvedValue({ status });
      expect(await createOperatorNotices({ publish }).publish(notice)).toBe(delivered);
      expect(publish).toHaveBeenCalledWith(NOTICE_SERVICE, notice);
    }
    const down = vi.fn().mockRejectedValue(new Error("hub is down"));
    expect(await createOperatorNotices({ publish: down }).publish(notice)).toBe(false);
  });

  it("publishes as itself in cloudflare.config.ts", () => {
    const config = readFileSync(new URL("../../cloudflare.config.ts", import.meta.url), "utf8");
    expect(config).toContain(`props: { publisher: "${NOTICE_SERVICE}" }`);
  });
});
