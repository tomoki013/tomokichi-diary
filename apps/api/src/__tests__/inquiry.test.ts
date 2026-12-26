import { beforeEach, describe, expect, it } from "vitest";
import { createTestContext } from "@tomokichi/infra-d1/testing-context";
import type { AppContext } from "@tomokichi/application";
import {
  createProjectOperatorClient,
  type OperatorReplyTemplate,
  type OperatorTicketDetail,
  type ProjectOperatorApi,
} from "@inquiry-platform/sdk";
import { readFileSync } from "node:fs";
import { fromNodeSqlite, openInMemoryDatabase } from "@tomokichi/infra-d1/testing";
import type { SqlDatabase } from "@tomokichi/infra-d1";
import type { AuditContext } from "../audit.js";
import { createApp } from "../app.js";
import type { Env } from "../env.js";
import { INQUIRY_PROJECT_SLUG } from "../inquiry.js";
import { DEFAULT_TEMPLATES, OPENING_KEY, RECEIPT_KEY, SUBJECT_KEY } from "../inquiry-templates.js";

/*
 * The admin's inquiry screen works this site's tickets through the platform's
 * `ProjectOperator` binding. The platform owns scope and rules; what matters
 * here is that this API only ever names its own project, sends the fields it
 * means to, tells the platform who acted, and turns the platform's answers
 * into this API's errors without passing their details through.
 */

const TOKEN = "test-admin-token";
const auth = { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" };
const env = { ADMIN_TOKEN: TOKEN } as unknown as Env;

interface Call {
  method: string;
  args: unknown[];
}

let ctx: AppContext;
let calls: Call[];
/** A fixed answer, or one worked out from the call's arguments. */
let answer: Partial<Record<keyof ProjectOperatorApi, unknown>>;
let templates: OperatorReplyTemplate[];

function ticket(overrides: Partial<OperatorTicketDetail> = {}): OperatorTicketDetail {
  return {
    id: "t1",
    number: "TK-000001",
    status: "NEW",
    type: "contact",
    source: "web_form",
    assignee: null,
    receiptId: "receipt-1",
    resolution: null,
    priority: "P3",
    subject: "記事について",
    mailSubject: "お問い合わせを受け付けました: 記事について [TK-000001]",
    requesterEmail: "reader@example.com",
    slaState: "OK",
    nextAction: "返信する",
    nextActionAt: null,
    createdAt: "2026-09-27T00:00:00.000Z",
    updatedAt: "2026-09-27T00:00:00.000Z",
    revision: 3,
    acknowledgedAt: null,
    resolvedAt: null,
    closedAt: null,
    allowedStatuses: ["TRIAGE", "ACKNOWLEDGED", "RESOLVED"],
    canReply: true,
    timeline: [
      {
        kind: "message",
        id: "m1",
        direction: "inbound",
        sender: "reader@example.com",
        body: "バスの時刻を教えてください",
        createdAt: "2026-09-27T00:00:00.000Z",
      },
    ],
    totalTimeline: 1,
    ...overrides,
  };
}

const project = { id: "app-diary", slug: "tomokichi-diary", name: "ともきちの旅行日記" };
const LANES = [
  { key: "general", label: "一般" },
  { key: "media", label: "メディア・お仕事" },
];

function template(overrides: Partial<OperatorReplyTemplate> = {}): OperatorReplyTemplate {
  return {
    id: "tpl1",
    key: "diary_abc",
    name: "お礼",
    subject: null,
    body: "{{userName}} 様\n\nご連絡ありがとうございます。",
    isActive: true,
    sortOrder: 100,
    updatedAt: "2026-11-01T00:00:00.000Z",
    ...overrides,
  };
}

/** The site's defaults as the platform would hold them once created. */
function seeded(): OperatorReplyTemplate[] {
  return [
    ...DEFAULT_TEMPLATES.map((entry, index) =>
      template({ ...entry, id: `tpl-${entry.key}`, sortOrder: entry.sortOrder + index * 0 }),
    ),
    template({
      id: "tpl-carrier",
      key: SUBJECT_KEY,
      name: "（システム）返信の件名",
      subject: "【ともきちの旅行日記】お問い合わせいただいた件について",
      isActive: false,
    }),
  ];
}

/**
 * What the platform does for these calls when a test sets nothing: tickets
 * move where they are told, a template applied to a form message keeps its
 * own subject, and a reply returns the ticket.
 */
function platformDefault(method: string, args: unknown[]): unknown {
  switch (method) {
    case "project":
    case "setSignature":
      return { ...project, mailConfigured: true, signature: "" };
    case "setSender": {
      const sender = args[1] as { fromName: string; signature: string };
      return { ...project, mailConfigured: true, ...sender };
    }
    case "listTickets":
      return { items: [ticket()], total: 1 };
    case "listTemplates":
      return templates;
    case "previewReply":
      return {
        from: "ともきちの旅行日記 <contact@tomokichidiary.com>",
        to: ["reader@example.com"],
        cc: ["friend@example.com"],
        subject: "Re: 写真の件",
        overridesAllowed: true,
      };
    case "applyTemplate": {
      const found = templates.find((entry) => entry.id === args[2]);
      return {
        body: found?.body.replace("{{userName}}", "ともきち") ?? "",
        unresolved: [],
        subject: found?.subject ?? "お問い合わせいただいた件について",
      };
    }
    case "createTemplate":
      return template(args[1] as Partial<OperatorReplyTemplate>);
    case "updateTemplate":
      return template({ id: String(args[1]), ...(args[2] as Partial<OperatorReplyTemplate>) });
    case "changeTicket": {
      const change = args[2] as { revision: number; status?: OperatorTicketDetail["status"] };
      const next = change.status ?? "NEW";
      return ticket({
        status: next,
        revision: change.revision + 1,
        allowedStatuses:
          next === "ACKNOWLEDGED"
            ? ["IN_PROGRESS", "RESOLVED"]
            : next === "IN_PROGRESS"
              ? ["WAITING_CUSTOMER", "RESOLVED"]
              : [],
      });
    }
    case "reply":
      return {
        ...ticket({
          status: "IN_PROGRESS",
          revision: 9,
          allowedStatuses: ["WAITING_CUSTOMER", "RESOLVED"],
        }),
      };
    default:
      return ticket();
  }
}

/** A stand-in platform: records what it was asked, answers what the test set. */
const platform = new Proxy({} as ProjectOperatorApi, {
  get:
    (_target, method: string) =>
    async (...args: unknown[]) => {
      calls.push({ method, args });
      const set = answer[method as keyof ProjectOperatorApi];
      if (typeof set === "function") return (set as (...a: unknown[]) => unknown)(...args);
      return set ?? { ok: true, value: platformDefault(method, args) };
    },
});

function app(bound = true) {
  return createApp({
    contextFactory: () => ctx,
    inquiryOperator: () =>
      bound ? createProjectOperatorClient(platform, INQUIRY_PROJECT_SLUG) : null,
  });
}

function op(name: string, input: unknown = {}, bound = true) {
  return app(bound).request(
    `/v1/admin/ops/${name}`,
    { method: "POST", headers: auth, body: JSON.stringify(input) },
    env,
  );
}

const last = (method: string) => calls.findLast((call) => call.method === method);

beforeEach(async () => {
  ctx = await createTestContext();
  calls = [];
  answer = {};
  templates = seeded();
});

const calledWith = (method: string) => calls.filter((call) => call.method === method);

const many = (from: number, count: number) =>
  Array.from({ length: count }, (_, index) =>
    ticket({
      id: `t${from + index}`,
      createdAt: `2026-10-01T00:00:${String(index % 60).padStart(2, "0")}.000Z`,
    }),
  );

const subjectFor = async (subject: string) => {
  answer.getTicket = { ok: true, value: ticket({ subject }) };
  return (await (await op("inquiry.compose", { ticketId: "t1" })).json()).subject;
};

describe("inquiry operations", () => {
  it("sits behind the admin gate", async () => {
    const response = await app().request(
      "/v1/admin/ops/inquiry.tickets",
      { method: "POST", body: "{}" },
      env,
    );
    expect(response.status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it("reports an unbound platform instead of calling anything", async () => {
    expect(await (await op("inquiry.status", {}, false)).json()).toEqual({
      configured: false,
      registered: false,
      mailConfigured: false,
      lanes: LANES,
    });
    expect((await op("inquiry.tickets", {}, false)).status).toBe(503);
  });

  it("reports an unregistered project", async () => {
    answer.project = { ok: false, error: { code: "NOT_FOUND", message: "x" } };
    expect(await (await op("inquiry.status")).json()).toEqual({
      configured: true,
      registered: false,
      mailConfigured: false,
      lanes: LANES,
    });
  });

  it("names only this site's project, whatever the request says", async () => {
    await op("inquiry.tickets", { status: "open", query: "バス", project: "remeet" });
    expect(last("listTickets")?.args).toEqual([
      "tomokichi-diary",
      { query: "バス", limit: 100, offset: 0 },
    ]);
    expect(calls.every((call) => call.args[0] === "tomokichi-diary")).toBe(true);
  });

  it("reads the whole inbox in the platform's largest pages", async () => {
    answer.listTickets = (_slug: string, query: { offset: number }) => ({
      ok: true,
      value: { items: query.offset === 0 ? many(0, 100) : many(100, 20), total: 120 },
    });
    const body = await (await op("inquiry.tickets")).json();
    expect(
      calledWith("listTickets").map((call) => (call.args[1] as { offset: number }).offset),
    ).toEqual([0, 100]);
    expect(body).toMatchObject({ total: 120, offset: 0, limit: 50, hasMore: true });
    expect(body.items).toHaveLength(50);
  });

  it("counts every ticket, then narrows by status and lane, open and newest first", async () => {
    answer.listTickets = {
      ok: true,
      value: {
        items: [
          ticket({ id: "old-done", status: "CLOSED", createdAt: "2026-10-03T00:00:00.000Z" }),
          ticket({
            id: "media-new",
            subject: "お仕事・取材の相談",
            createdAt: "2026-10-02T00:00:00.000Z",
          }),
          ticket({
            id: "general-late",
            status: "IN_PROGRESS",
            slaState: "BREACHED",
            createdAt: "2026-10-01T00:00:00.000Z",
          }),
        ],
        total: 3,
      },
    };
    const all = await (await op("inquiry.tickets")).json();
    expect(all.items.map((item: { id: string }) => item.id)).toEqual([
      "media-new",
      "general-late",
      "old-done",
    ]);
    expect(all.counts).toEqual({
      all: 3,
      open: 2,
      new: 1,
      overdue: 1,
      openByLane: { general: 1, media: 1 },
      byStatus: { CLOSED: 1, NEW: 1, IN_PROGRESS: 1 },
    });

    const media = await (await op("inquiry.tickets", { status: "open", lane: "media" })).json();
    expect(media.items.map((item: { id: string }) => item.id)).toEqual(["media-new"]);
    expect(media.counts.all).toBe(3);

    const closed = await (await op("inquiry.tickets", { status: "CLOSED" })).json();
    expect(closed.items.map((item: { id: string }) => item.id)).toEqual(["old-done"]);
  });

  it("ignores a status or lane filter it does not know", async () => {
    const body = await (await op("inquiry.tickets", { status: "DROP TABLE", lane: "x" })).json();
    expect(last("listTickets")?.args[1]).toEqual({ limit: 100, offset: 0 });
    expect(body.total).toBe(1);
  });

  it("opens a ticket by number, as a notification link carries it", async () => {
    const body = await (await op("inquiry.ticket", { ticketId: "TK-000001" })).json();
    expect(last("getTicket")?.args).toEqual(["tomokichi-diary", "TK-000001", 0]);
    expect(body).toMatchObject({
      id: "t1",
      revision: 3,
      canReply: true,
      receiptId: "receipt-1",
      lane: "general",
    });
  });

  it("names the lane a ticket's topic belongs to, and none for other subjects", async () => {
    answer.listTickets = {
      ok: true,
      value: {
        items: [
          ticket({ id: "a", subject: "お仕事・取材の相談" }),
          ticket({ id: "b", subject: "Re: 先日の件" }),
        ],
        total: 2,
      },
    };
    const body = await (await op("inquiry.tickets")).json();
    expect(body.items.map((item: { lane: string | null }) => item.lane)).toEqual(["media", null]);
  });

  it("carries the conversation's mail subject beside the ticket's heading", async () => {
    answer.listTickets = {
      ok: true,
      value: { items: [ticket(), ticket({ id: "b", mailSubject: null })], total: 2 },
    };
    const body = await (await op("inquiry.tickets")).json();
    expect(
      body.items.map((item: { subject: string; mailSubject: string | null }) => [
        item.subject,
        item.mailSubject,
      ]),
    ).toEqual([
      ["記事について", "お問い合わせを受け付けました: 記事について [TK-000001]"],
      ["記事について", null],
    ]);
  });

  it("answers 404 when the platform says the ticket is not this site's", async () => {
    answer.getTicket = { ok: false, error: { code: "NOT_FOUND", message: "secret detail" } };
    const response = await op("inquiry.ticket", { ticketId: "other" });
    expect(response.status).toBe(404);
    expect(JSON.stringify(await response.json())).not.toContain("secret detail");
  });

  it("passes exactly the fields that were sent, and says who acted", async () => {
    const response = await op("inquiry.changeTicket", {
      ticketId: "t1",
      revision: 3,
      status: "ACKNOWLEDGED",
    });
    expect(response.status).toBe(200);
    expect(last("changeTicket")?.args).toEqual([
      "tomokichi-diary",
      "t1",
      { revision: 3, status: "ACKNOWLEDGED" },
      { id: "admin-token" },
    ]);

    // An explicit null clears; it is not dropped like an absent field.
    await op("inquiry.changeTicket", {
      ticketId: "t1",
      revision: 3,
      nextAction: null,
      nextActionAt: null,
    });
    expect(last("changeTicket")?.args[2]).toEqual({
      revision: 3,
      nextAction: null,
      nextActionAt: null,
    });
  });

  it("rejects a change it does not recognise before calling the platform", async () => {
    const response = await op("inquiry.changeTicket", {
      ticketId: "t1",
      revision: 3,
      status: "DELETED",
    });
    expect(response.status).toBe(400);
    expect(last("changeTicket")).toBeUndefined();
  });

  it("passes a stale revision back as a conflict", async () => {
    answer.changeTicket = {
      ok: false,
      error: { code: "CONFLICT", message: "ほかの操作で更新されています" },
    };
    const response = await op("inquiry.changeTicket", {
      ticketId: "t1",
      revision: 1,
      status: "ACKNOWLEDGED",
    });
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe("API_CONFLICT");
  });

  it("takes a new ticket on before replying, then moves it where it was asked", async () => {
    const response = await op("inquiry.reply", {
      ticketId: "t1",
      body: "お返事です",
      idempotencyKey: "reply-key-1",
      subject: null,
      afterStatus: "WAITING_CUSTOMER",
    });
    expect(await response.json()).toEqual({
      ok: true,
      status: "WAITING_CUSTOMER",
    });
    expect(calledWith("changeTicket").map((call) => call.args[2])).toEqual([
      { revision: 3, status: "ACKNOWLEDGED" },
      { revision: 4, status: "IN_PROGRESS" },
      { revision: 9, status: "WAITING_CUSTOMER" },
    ]);
    // Recipient and sender are the platform's; nothing else goes up.
    expect(last("reply")?.args).toEqual([
      "tomokichi-diary",
      "t1",
      {
        body: "お返事です\n\n以上、よろしくお願いいたします。",
        idempotencyKey: "reply-key-1",
        reopenIfResolved: false,
      },
      { id: "admin-token" },
    ]);
  });

  it("leaves the closing off when asked, and never adds it twice", async () => {
    await op("inquiry.reply", {
      ticketId: "t1",
      body: "お返事です",
      idempotencyKey: "reply-key-5",
      closing: false,
    });
    expect((last("reply")!.args[2] as { body: string }).body).toBe("お返事です");
    await op("inquiry.reply", {
      ticketId: "t1",
      body: "お返事です\n\n以上、よろしくお願いいたします。\n",
      idempotencyKey: "reply-key-6",
    });
    expect((last("reply")!.args[2] as { body: string }).body).toBe(
      "お返事です\n\n以上、よろしくお願いいたします。",
    );
  });

  it("resolves with a result when asked to, and reopens a resolved ticket to reply", async () => {
    answer.getTicket = {
      ok: true,
      value: ticket({ status: "RESOLVED", allowedStatuses: ["IN_PROGRESS", "CLOSED"] }),
    };
    await op("inquiry.reply", {
      ticketId: "t1",
      body: "追記です",
      idempotencyKey: "reply-key-2",
      afterStatus: "RESOLVED",
    });
    expect((last("reply")!.args[2] as { reopenIfResolved: boolean }).reopenIfResolved).toBe(true);
    expect(last("changeTicket")?.args[2]).toEqual({
      revision: 9,
      status: "RESOLVED",
      resolution: "RESOLVED",
    });
  });

  it("sends a first reply under the subject typed in, through the subject carrier", async () => {
    await op("inquiry.reply", {
      ticketId: "t1",
      body: "お返事です",
      idempotencyKey: "reply-key-3",
      subject: " 【{{appName}}】写真のご利用について ",
    });
    expect(last("updateTemplate")?.args.slice(1, 3)).toEqual([
      "tpl-carrier",
      { subject: "【ともきちの旅行日記】写真のご利用について" },
    ]);
    expect(last("reply")?.args[2]).toMatchObject({ templateId: "tpl-carrier" });
  });

  it("leaves the subject alone once the conversation has one", async () => {
    answer.applyTemplate = {
      ok: true,
      value: { body: "", unresolved: [], subject: "Re: 写真の件" },
    };
    await op("inquiry.reply", {
      ticketId: "t1",
      body: "続きです",
      idempotencyKey: "reply-key-4",
      subject: "別の件名",
    });
    expect(last("updateTemplate")).toBeUndefined();
    expect(last("reply")?.args[2]).not.toHaveProperty("templateId");
  });

  it("lays out a reply: greeting, subject, closing and signature", async () => {
    const body = await (await op("inquiry.compose", { ticketId: "t1" })).json();
    expect(body).toEqual({
      to: ["reader@example.com"],
      cc: ["friend@example.com"],
      from: "ともきちの旅行日記 <contact@tomokichidiary.com>",
      subject: "【ともきちの旅行日記】記事についてのお問い合わせ",
      subjectSetsThread: true,
      overridesAllowed: true,
      opening: expect.stringContaining("ともきち 様"),
      openings: {
        takagi: expect.stringContaining("ともきちの旅行日記を運営しております、髙木です。"),
        tomokichi: expect.stringContaining("ともきちの旅行日記を運営しております、ともきちです。"),
      },
      closing: "以上、よろしくお願いいたします。",
      signature: "",
    });
    // A site still signing as the deployment gets its own signature.
    expect(last("setSignature")?.args[1]).toContain("ともきちの旅行日記");

    answer.applyTemplate = {
      ok: true,
      value: { body: "", unresolved: [], subject: "Re: 写真の件" },
    };
    const later = await (await op("inquiry.compose", { ticketId: "t1" })).json();
    expect(later).toMatchObject({ subject: "Re: 写真の件", subjectSetsThread: false });
  });

  it("sends a chosen To, Cc and later subject as this mail's, and rejects what is not an address", async () => {
    answer.applyTemplate = {
      ok: true,
      value: { body: "", unresolved: [], subject: "Re: 写真の件" },
    };
    await op("inquiry.reply", {
      ticketId: "t1",
      body: "お返事です",
      idempotencyKey: "reply-key-override",
      subject: "写真の件（追記）",
      afterStatus: null,
      to: ["reader@example.com", "colleague@example.com"],
      cc: [],
    });
    expect(last("reply")?.args[2]).toMatchObject({
      to: ["reader@example.com", "colleague@example.com"],
      cc: [],
      subject: "写真の件（追記）",
    });
    expect(last("reply")?.args[2]).not.toHaveProperty("templateId");

    const refused = await op("inquiry.reply", {
      ticketId: "t1",
      body: "お返事です",
      idempotencyKey: "reply-key-bad",
      subject: null,
      afterStatus: null,
      cc: ["名前 <evil@example.com>"],
    });
    expect(refused.status).toBe(400);
  });

  it("starts the subject from the topic the reader picked, or else the lane", async () => {
    expect(await subjectFor("お仕事・取材の相談")).toBe(
      "【ともきちの旅行日記】お仕事のご相談について",
    );
    expect(await subjectFor("旅先・記事のリクエスト")).toBe(
      "【ともきちの旅行日記】いただいたリクエストについて",
    );
    expect(await subjectFor("メールでの件名")).toBe(
      "【ともきちの旅行日記】お問い合わせいただいた件について",
    );
  });

  it("creates the default templates and the subject carrier when they are missing", async () => {
    templates = [];
    answer.listTemplates = () => {
      const listed = { ok: true, value: templates };
      templates = seeded();
      return listed;
    };
    await op("inquiry.templates");
    const created = calledWith("createTemplate").map(
      (call) => (call.args[1] as { key: string }).key,
    );
    expect(created).toEqual([...DEFAULT_TEMPLATES.map((entry) => entry.key), SUBJECT_KEY]);
  });

  it("reserves the project receipt for automatic intake and keeps its ticket number", async () => {
    const { items } = await (await op("inquiry.templates")).json();
    expect(items.find((item: { role: string }) => item.role === "receipt")).toMatchObject({
      id: "tpl-inquiry_receipt_tomokichi_diary",
      subject: null,
      isActive: true,
      body: expect.stringContaining("受付番号: {{ticketNumber}}"),
    });
    const response = await op("inquiry.applyTemplate", {
      ticketId: "t1",
      templateId: `tpl-${RECEIPT_KEY}`,
    });
    expect(response.status).toBe(404);
  });

  it("moves an untouched first default to the current one, and keeps an edited one", async () => {
    const opening = DEFAULT_TEMPLATES.find((entry) => entry.key === OPENING_KEY)!;
    const thanks = DEFAULT_TEMPLATES.find((entry) => entry.key === "diary_thanks_feedback")!;
    templates = seeded().map((entry) =>
      entry.key === OPENING_KEY
        ? {
            ...entry,
            body: "{{userName}} 様\n\n旅行ブログ「ともきちの旅行日記」を運営しております、ともきちです。",
          }
        : entry.key === thanks.key
          ? { ...entry, body: "自分で書き直したお礼" }
          : entry,
    );
    await op("inquiry.templates");
    const updated = calledWith("updateTemplate").map((call) => call.args.slice(1, 3));
    expect(updated).toEqual([
      [`tpl-${OPENING_KEY}`, { name: opening.name, subject: opening.subject, body: opening.body }],
    ]);
  });

  it("refuses a reply that still has a placeholder, naming it", async () => {
    const response = await op("inquiry.reply", {
      ticketId: "t1",
      body: "{{userName}} 様 {{ 日付 }}",
      idempotencyKey: "reply-key-3",
    });
    expect(response.status).toBe(400);
    expect((await response.json()).error.message).toContain("{{日付}}");
    expect(last("reply")).toBeUndefined();
  });

  it("fills the site's own placeholders, and refuses one left in the subject", async () => {
    const refused = await op("inquiry.reply", {
      ticketId: "t1",
      body: "{{appName}}の記事です: {{siteUrl}}",
      idempotencyKey: "reply-key-7",
      subject: "{{articleTitle}}について",
    });
    expect(refused.status).toBe(400);
    expect((await refused.json()).error.message).toContain("{{articleTitle}}");

    await op("inquiry.reply", {
      ticketId: "t1",
      body: "{{appName}}の記事です: {{siteUrl}}",
      idempotencyKey: "reply-key-8",
      closing: false,
    });
    expect((last("reply")!.args[2] as { body: string }).body).toBe(
      "ともきちの旅行日記の記事です: https://tomokichidiary.com",
    );
  });

  it("says plainly when the platform could not mail the reply", async () => {
    answer.reply = { ok: false, error: { code: "MAIL_ERROR", message: "resend 500" } };
    const response = await op("inquiry.reply", {
      ticketId: "t1",
      body: "お返事です",
      idempotencyKey: "reply-key-4",
    });
    expect(response.status).toBe(502);
    const body = await response.json();
    expect(body.error.code).toBe("INQUIRY_MAIL_FAILED");
    expect(JSON.stringify(body)).not.toContain("resend 500");
  });

  it("reads and sets the reply signature", async () => {
    expect(await (await op("inquiry.signature")).json()).toEqual({
      signature: "",
      usesDefault: true,
      fromName: "",
    });
    await op("inquiry.saveSignature", { signature: "  ともきちの旅行日記\n  " });
    expect(last("setSignature")?.args).toEqual([
      "tomokichi-diary",
      "ともきちの旅行日記",
      { id: "admin-token" },
    ]);
  });

  it("saves the sender display name together with the signature", async () => {
    const saved = await op("inquiry.saveSignature", {
      signature: "髙木 友喜",
      fromName: "  ともきちの旅行日記  ",
    });
    expect(await saved.json()).toMatchObject({
      fromName: "ともきちの旅行日記",
      signature: "髙木 友喜",
    });
    expect(last("setSender")?.args).toEqual([
      "tomokichi-diary",
      { fromName: "ともきちの旅行日記", signature: "髙木 友喜" },
      { id: "admin-token" },
    ]);
  });

  it("lists this site's templates, retired ones too, without the subject carrier", async () => {
    const body = await (await op("inquiry.templates")).json();
    expect(last("listTemplates")?.args).toEqual(["tomokichi-diary", { includeInactive: true }]);
    const ids = body.items.map((item: { id: string }) => item.id);
    expect(ids).not.toContain("tpl-carrier");
    expect(ids).toHaveLength(DEFAULT_TEMPLATES.length);
    expect(body.items[0]).toMatchObject({ id: `tpl-${OPENING_KEY}`, role: "opening" });
    expect(body.items).toContainEqual(expect.objectContaining({ role: "reply" }));
    expect(body.items[0]).not.toHaveProperty("key");
  });

  it("never edits the API's own subject carrier, which is never listed", async () => {
    const response = await op("inquiry.updateTemplate", {
      templateId: "tpl-carrier",
      name: "x",
      subject: "書き換え",
      body: "x",
    });
    expect(response.status).toBe(404);
    expect(last("updateTemplate")).toBeUndefined();
  });

  it("creates and edits a template, choosing the platform's key itself", async () => {
    answer.createTemplate = { ok: true, value: template() };
    answer.updateTemplate = { ok: true, value: template() };
    const input = { name: " お礼 ", subject: " ", body: "本文", isActive: true, sortOrder: 10 };

    expect((await op("inquiry.createTemplate", { ...input })).status).toBe(200);
    const [, created] = last("createTemplate")!.args as [string, Record<string, unknown>];
    expect(created).toMatchObject({ name: "お礼", subject: null, body: "本文", sortOrder: 10 });
    expect(created.key).toMatch(/^diary_[0-9a-f]{12}$/);

    await op("inquiry.updateTemplate", { templateId: "tpl1", ...input });
    expect(last("updateTemplate")?.args.slice(1, 3)).toEqual([
      "tpl1",
      { name: "お礼", subject: null, body: "本文", isActive: true, sortOrder: 10 },
    ]);
  });

  it("fills a template for a ticket with its subject, and lists what is left to fill", async () => {
    templates.push(
      template({
        id: "tpl-x",
        key: "diary_x",
        subject: "【件名】",
        body: "{{userName}} 様 {{日付}}",
      }),
    );
    const body = await (
      await op("inquiry.applyTemplate", { ticketId: "t1", templateId: "tpl-x" })
    ).json();
    expect(last("applyTemplate")?.args).toEqual(["tomokichi-diary", "t1", "tpl-x"]);
    expect(body).toEqual({
      body: "ともきち 様 {{日付}}",
      subject: "【件名】",
      unresolved: ["日付"],
    });
  });

  it("will not apply the subject carrier or the opening as a template", async () => {
    for (const id of ["tpl-carrier", `tpl-${OPENING_KEY}`]) {
      const response = await op("inquiry.applyTemplate", { ticketId: "t1", templateId: id });
      expect(response.status).toBe(404);
    }
  });

  it("adds an internal note with its idempotency key", async () => {
    await op("inquiry.addNote", { ticketId: "t1", body: "調査中", idempotencyKey: "note-key-1" });
    expect(last("addNote")?.args.slice(1, 3)).toEqual([
      "t1",
      { body: "調査中", idempotencyKey: "note-key-1" },
    ]);
  });

  it("treats a binding that is not granted this project as configuration", async () => {
    answer.listTickets = { ok: false, error: { code: "FORBIDDEN", message: "props" } };
    expect((await op("inquiry.tickets")).status).toBe(503);
  });

  it("turns anything else the platform says into a plain 502", async () => {
    answer.listTickets = { ok: false, error: { code: "INTERNAL_ERROR", message: "secret detail" } };
    const response = await op("inquiry.tickets");
    expect(response.status).toBe(502);
    expect(JSON.stringify(await response.json())).not.toContain("secret detail");
  });

  it("is bound to the platform's ProjectOperator for this project only", () => {
    const config = readFileSync(new URL("../../cloudflare.config.ts", import.meta.url), "utf8");
    const block = config.slice(config.indexOf("INQUIRY_OPERATOR: bindings.worker("));
    const binding = block.slice(0, block.indexOf("}),"));
    expect(binding).toMatch(/exportName: "ProjectOperator"/);
    expect(binding).toContain(`projects: ["${INQUIRY_PROJECT_SLUG}"]`);
    expect(config).not.toContain("INQUIRY_API_ORIGIN");
  });
});

/** The admin's settings table, with the audit log beside it. */
async function settingsDb() {
  const sql = fromNodeSqlite(openInMemoryDatabase());
  for (const file of ["0027_operator_audit_events.sql", "0034_admin_settings.sql"])
    await sql.exec(readFileSync(`migrations/${file}`, "utf8"));
  return sql;
}

/** One operation request, as the admin or the operator entrypoint sends it. */
const opRequest = (name: string, input: unknown, headers: Record<string, string> = auth) =>
  new Request(`https://api/v1/admin/ops/${name}`, {
    method: "POST",
    headers,
    body: JSON.stringify(input),
  });

describe("reading the inbox from the Operator MCP", () => {
  const operatorContext: AuditContext = {
    source: "remote-mcp",
    actorType: "remote-operator",
    actorSubject: "owner",
    clientTrust: "unknown",
    operatorWrite: true,
  } as AuditContext;

  function apps(db: SqlDatabase) {
    const base = {
      contextFactory: () => ctx,
      inquiryOperator: () => createProjectOperatorClient(platform, INQUIRY_PROJECT_SLUG),
      auditDb: db,
    };
    return {
      admin: (name: string, input: unknown = {}) =>
        createApp(base).fetch(opRequest(name, input), env, {} as ExecutionContext),
      mcp: (name: string, input: unknown = {}) =>
        createApp({
          ...base,
          operatorActor: "operator",
          operatorAuditContext: operatorContext,
        }).fetch(
          opRequest(name, input, { "content-type": "application/json" }),
          env,
          {} as ExecutionContext,
        ),
    };
  }

  it("is refused until the owner allows it, and stops again when they stop it", async () => {
    const db = await settingsDb();
    const { admin, mcp } = apps(db);
    expect((await mcp("inquiry.tickets")).status).toBe(403);
    expect((await mcp("inquiry.ticket", { ticketId: "TK-000001" })).status).toBe(403);
    expect(calledWith("listTickets")).toHaveLength(0);
    expect(calledWith("getTicket")).toHaveLength(0);
    expect(await (await admin("inquiry.mcpAccess")).json()).toEqual({
      allowed: false,
      changedAt: null,
    });

    const allowed = (await (await admin("inquiry.setMcpAccess", { allowed: true })).json()) as {
      allowed: boolean;
      changedAt: string | null;
    };
    expect(allowed.allowed).toBe(true);
    expect(allowed.changedAt).not.toBeNull();

    const page = (await (await mcp("inquiry.tickets")).json()) as {
      items: { requesterEmail: string }[];
    };
    expect(page.items[0]?.requesterEmail).toBe("reader@example.com");
    const detail = (await (await mcp("inquiry.ticket", { ticketId: "TK-000001" })).json()) as {
      timeline: { body?: string }[];
    };
    expect(detail.timeline[0]?.body).toBe("バスの時刻を教えてください");

    await admin("inquiry.setMcpAccess", { allowed: false });
    expect((await mcp("inquiry.tickets")).status).toBe(403);
  });

  it("never lets an MCP caller grant itself access, send, or change a ticket", async () => {
    const db = await settingsDb();
    const { mcp, admin } = apps(db);
    await admin("inquiry.setMcpAccess", { allowed: true });
    for (const [name, input] of [
      ["inquiry.setMcpAccess", { allowed: true }],
      ["inquiry.mcpAccess", {}],
      [
        "inquiry.reply",
        { ticketId: "t1", body: "x", idempotencyKey: "12345678", subject: null, afterStatus: null },
      ],
      ["inquiry.changeTicket", { ticketId: "t1", revision: 3, status: "RESOLVED" }],
      ["inquiry.addNote", { ticketId: "t1", body: "x", idempotencyKey: "12345678" }],
      ["inquiry.compose", { ticketId: "t1" }],
    ] as const)
      expect((await mcp(name, input)).status, name).toBe(403);
    expect(calledWith("reply")).toHaveLength(0);
    expect(calledWith("changeTicket")).toHaveLength(0);
    expect(calledWith("addNote")).toHaveLength(0);
  });

  it("lets it read what was shared by code without the general permission, and share nothing", async () => {
    const { mcp, admin } = apps(await settingsDb());
    const messages = [{ speaker: "customer" as const, text: "バスの時刻を教えてください" }];
    answer.createShare = { ok: true, value: { token: "a".repeat(64), expiresAt: "2026-12-27" } };
    answer.takeShare = { ok: true, value: { messages } };
    const input = { ticketId: "t1", reviewed: true, messages };
    expect((await mcp("inquiry.createShare", input)).status).toBe(403);
    expect((await mcp("inquiry.shareSource", { ticketId: "t1" })).status).toBe(403);
    expect((await admin("inquiry.createShare", { ...input, reviewed: false })).status).toBe(400);
    expect(calledWith("createShare")).toHaveLength(0);
    expect((await admin("inquiry.createShare", input)).status).toBe(200);
    expect(last("createShare")?.args).toEqual([
      "tomokichi-diary",
      "t1",
      { reviewed: true, messages },
      { id: "admin-token" },
    ]);
    const read = await mcp("inquiry.readShared", { shareCode: "a".repeat(64) });
    expect(await read.json()).toEqual({ messages });
    expect((await mcp("inquiry.readShared", { shareCode: "short" })).status).toBe(400);
  });

  it("records each MCP read of the inbox in the operation log", async () => {
    const db = await settingsDb();
    const { mcp, admin } = apps(db);
    await admin("inquiry.setMcpAccess", { allowed: true });
    await mcp("inquiry.ticket", { ticketId: "TK-000001" });
    const rows = await db
      .prepare("SELECT action, result FROM operator_audit_events ORDER BY occurred_at")
      .all<{ action: string; result: string }>();
    expect(rows).toEqual(
      expect.arrayContaining([
        { action: "inquiry.setMcpAccess", result: "succeeded" },
        { action: "inquiry.ticket", result: "succeeded" },
      ]),
    );
  });
});

describe("the default reply templates", () => {
  it("each have a unique key, a category, and only placeholders the operator fills", () => {
    const keys = DEFAULT_TEMPLATES.map((entry) => entry.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const entry of DEFAULT_TEMPLATES) {
      if (entry.key === RECEIPT_KEY) continue;
      expect(entry.name, entry.key).toMatch(/^[^：]+：.+/);
      expect(entry.key, entry.key).toMatch(/^diary_[a-z_]+$/);
    }
    expect(keys).toEqual(
      expect.arrayContaining([
        "diary_removal_done",
        "diary_correction_kept",
        "diary_question_unknown",
        "diary_work_terms",
        "diary_work_published",
        "diary_taking_time",
        "diary_late_apology",
        "diary_follow_up",
        "diary_reply_thanks",
        "diary_thanks_mention",
      ]),
    );
  });
});
