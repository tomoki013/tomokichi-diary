import { describe, expect, it, vi } from "vitest";
import { AFFILIATE_MAX_FILE_BYTES } from "@tomokichi/contracts";
vi.mock("cloudflare:workers", () => ({
  WorkerEntrypoint: class {
    fetch() {}
  },
}));
import { operatorConsent, type OperatorEnv } from "../operator-auth";

const uploadId = `up_20261224t060000z_${"a".repeat(32)}`;
const origin = "https://mcp.tomokichidiary.com";
const url = `${origin}/operator-connect?upload=${uploadId}`;
const report = {
  uploadId,
  provider: "tripcom",
  reportType: "booking",
  periodStart: "2026-12-14",
  periodEnd: "2026-12-20",
  status: "awaiting_upload",
};

function fixture(subject = "owner", answer: () => Response = () => Response.json(report)) {
  const calls: ReturnType<Request["clone"]>[] = [];
  const env = {
    OPERATOR_OWNER_SUBJECT: "owner",
    CONSENT_IDENTITY: { fetch: vi.fn(async () => Response.json({ subject })) },
    OPERATOR_API: {
      fetch: vi.fn(async (request: Request) => {
        calls.push(request.clone());
        return answer();
      }),
    },
  } as unknown as OperatorEnv;
  return { env, calls };
}
const signed = { "cf-access-jwt-assertion": "signed" };
async function post(bytes: Uint8Array<ArrayBuffer>, headers: Record<string, string> = {}) {
  const form = new FormData();
  form.set("file", new File([bytes], "report.xlsx"));
  const encoded = new Response(form);
  const body = await encoded.arrayBuffer();
  return new Request(url, {
    method: "POST",
    headers: {
      ...signed,
      origin,
      "content-type": encoded.headers.get("content-type")!,
      "content-length": String(body.byteLength),
      ...headers,
    },
    body,
  });
}

describe("report upload page", () => {
  it("is the owner's alone and never reaches the API for anyone else", async () => {
    const other = fixture("someone");
    expect((await operatorConsent(new Request(url, { headers: signed }), other.env)).status).toBe(
      403,
    );
    const owner = fixture();
    expect((await operatorConsent(new Request(url), owner.env)).status).toBe(403);
    const foreign = await post(new Uint8Array([1]), { origin: "https://evil.example" });
    expect((await operatorConsent(foreign, owner.env)).status).toBe(403);
    expect([...other.calls, ...owner.calls]).toHaveLength(0);
  });

  it("sends the chosen file byte for byte, with the ingest grant only", async () => {
    const { env, calls } = fixture("owner", () =>
      Response.json({ ...report, status: "uploaded", receivedSize: 70000, sha256: "ab" }),
    );
    const bytes = new Uint8Array(70000).map((_, i) => (i * 31) % 256);
    const response = await operatorConsent(await post(bytes), env);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("finalize_affiliate_report_upload");
    expect(new URL(calls[0]!.url).pathname).toBe("/v1/admin/ops/affiliateReport.upload");
    const sent = (await calls[0]!.json()) as { uploadId: string; contentBase64: string };
    expect(sent.uploadId).toBe(uploadId);
    expect(Buffer.from(sent.contentBase64, "base64").equals(Buffer.from(bytes))).toBe(true);
    const context = JSON.parse(calls[0]!.headers.get("x-operator-audit-context")!);
    expect(context).toMatchObject({ operatorWrite: false, operatorIngest: true });
    expect(context.mcpToolName).toBeUndefined();
  });

  it("refuses large files, closed announcements and shows the API's refusal as text", async () => {
    const { env, calls } = fixture();
    const large = await post(new Uint8Array(1), {
      "content-length": String(AFFILIATE_MAX_FILE_BYTES + 100_000),
    });
    expect((await operatorConsent(large, env)).status).toBe(413);
    expect(calls).toHaveLength(0);
    const closed = fixture("owner", () => Response.json({ ...report, status: "expired" }));
    const page = await operatorConsent(new Request(url, { headers: signed }), closed.env);
    expect(page.status).toBe(409);
    expect(await page.text()).not.toContain("<form");
    const refused = fixture("owner", () =>
      Response.json({ error: { code: "X", message: "<b>no</b>" } }, { status: 400 }),
    );
    const answer = await operatorConsent(await post(new Uint8Array([1])), refused.env);
    expect(answer.status).toBe(400);
    expect(await answer.text()).toContain("&lt;b&gt;no");
  });
});
