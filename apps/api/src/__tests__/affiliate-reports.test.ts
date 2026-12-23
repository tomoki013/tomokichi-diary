import { afterEach, describe, expect, it, vi } from "vitest";
import { operations, validate } from "@tomokichi/contracts";
import { createTestContext } from "@tomokichi/infra-d1/testing-context";
import { createApp } from "../app.js";
import type { AuditContext } from "../audit.js";
import type { Env } from "../env.js";
import { OPERATOR_ACTOR, OPERATOR_CALLER, operatorFetch } from "../operator.js";

const uploadId = `up_20261224t060000z_${"a".repeat(32)}`;
const env = {
  ANALYTICS_BACKEND_URL: "https://analytics.example",
  ANALYTICS_ACCESS_CLIENT_ID: "id",
  ANALYTICS_ACCESS_CLIENT_SECRET: "secret",
} as Env;
const announced = {
  provider: "tripcom",
  reportType: "booking",
  periodStart: "2026-12-14",
  periodEnd: "2026-12-20",
  scope: "account",
  acquisitionMethod: "muse",
  fileName: "booking.xlsx",
};
afterEach(() => vi.unstubAllGlobals());

function backend(answer: () => Response = () => Response.json({ uploadId })) {
  const sent: { url: string; method: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: URL, init: RequestInit) => {
      sent.push({
        url: String(url),
        method: init.method!,
        body: init.body ? JSON.parse(init.body as string) : undefined,
      });
      return answer();
    }),
  );
  return sent;
}

async function run(name: string, input: unknown, grant: Record<string, unknown> = {}) {
  const data = await createTestContext();
  return operatorFetch(
    new Request(`https://api/v1/admin/ops/${name}`, {
      method: "POST",
      headers: {
        "x-operator-audit-context": JSON.stringify({
          actorType: "remote-operator",
          actorSubject: "owner",
          clientTrust: "unknown",
          ...grant,
        }),
      },
      body: JSON.stringify(input),
    }),
    env,
    {} as ExecutionContext,
    OPERATOR_CALLER,
    (operatorAuditContext: AuditContext) =>
      createApp({
        contextFactory: () => data,
        operatorActor: OPERATOR_ACTOR,
        operatorAuditContext,
      }),
  );
}
const ingest = { operatorIngest: true };

describe("affiliate report files", () => {
  it("opens the three ingest writes to the ingest grant, and no other write", async () => {
    const sent = backend();
    expect((await run("affiliateReport.create", announced)).status).toBe(403);
    expect((await run("tag.create", { slug: "x", name: "x" }, ingest)).status).toBe(403);
    expect(
      (await run("affiliateReport.commit", { uploadId, sha256: "a".repeat(64) }, ingest)).status,
    ).toBe(403);
    expect((await run("affiliateReport.preview", { uploadId }, ingest)).status).toBe(403);
    // An analytics connection cannot claim it.
    expect(
      (
        await run("affiliateReport.create", announced, {
          ...ingest,
          actorType: "remote-analytics",
        })
      ).status,
    ).toBe(403);
    expect(sent).toHaveLength(0);
    expect((await run("affiliateReport.create", announced, ingest)).status).toBe(200);
    expect((await run("affiliateReport.create", announced, { operatorWrite: true })).status).toBe(
      200,
    );
  });

  it("answers an announcement with where the file may go", async () => {
    const sent = backend();
    const response = await run("affiliateReport.create", announced, ingest);
    expect(((await response.json()) as { transfer: unknown }).transfer).toMatchObject({
      tool: "upload_affiliate_report_file",
      uploadUrl: `https://mcp.tomokichidiary.com/operator-connect?upload=${uploadId}`,
    });
    expect(sent[0]).toEqual({
      url: "https://analytics.example/v1/properties/tomokichi-diary/affiliate/ingestions",
      method: "POST",
      body: announced,
    });
  });

  it("forwards the file untouched and says which way it came", async () => {
    const sent = backend();
    const file = { uploadId, contentBase64: "UEsDBA==" };
    await run("affiliateReport.upload", file, {
      ...ingest,
      mcpToolName: "upload_affiliate_report_file",
    });
    await run("affiliateReport.upload", file, ingest);
    expect(sent.map((s) => s.body)).toEqual([
      { contentBase64: "UEsDBA==", transferMethod: "mcp" },
      { contentBase64: "UEsDBA==", transferMethod: "browser" },
    ]);
    // Refused before anything is sent: an id this service cannot have issued.
    expect(
      (await run("affiliateReport.upload", { ...file, uploadId: "../imports" }, ingest)).status,
    ).toBe(400);
    expect(sent).toHaveLength(2);
  });

  it("says when the platform does not receive files yet", async () => {
    backend(() =>
      Response.json({ error: { code: "INGESTION_UNAVAILABLE", message: "x" } }, { status: 503 }),
    );
    const response = await run("affiliateReport.finalize", { uploadId }, ingest);
    expect(response.status).toBe(503);
    expect(await response.text()).toContain("ANALYTICS_UNCONFIGURED");
  });
});

const accepts = (input: unknown) => validate(operations["affiliateReport.create"].input, input).ok;

describe("announcing a report", () => {
  const base = {
    periodStart: "2026-12-14",
    periodEnd: "2026-12-20",
    scope: "account",
    acquisitionMethod: "muse",
    fileName: "report.xlsx",
  };
  it("is one operation for every provider", () => {
    for (const [provider, reportType] of [
      ["tripcom", "commission"],
      ["agoda", "departure"],
      ["klook", "ticket"],
    ])
      expect(accepts({ ...base, provider, reportType })).toBe(true);
    expect(accepts({ ...base, provider: "omio", reportType: "booking" })).toBe(false);
    expect(accepts({ ...base, provider: "agoda", reportType: "invoice" })).toBe(false);
  });
});
