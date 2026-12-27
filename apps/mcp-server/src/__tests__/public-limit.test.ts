import { expect, it, vi } from "vitest";
import { publicRequest } from "../public-limit";

const post = (body: BodyInit, headers: Record<string, string> = {}) =>
  new Request("https://mcp.tomokichidiary.com/mcp", {
    method: "POST",
    body,
    headers: { "content-type": "application/json", "cf-connecting-ip": "192.0.2.1", ...headers },
    duplex: "half",
  } as RequestInit);
const limiter = (success: boolean) => ({ limit: vi.fn(async () => ({ success })) });

it("passes an ordinary request on unchanged, counted by address", async () => {
  const limit = limiter(true);
  const admitted = await publicRequest(post('{"id":1}'), limit);
  expect(admitted).toBeInstanceOf(Request);
  expect(await (admitted as Request).text()).toBe('{"id":1}');
  expect((admitted as Request).headers.get("content-type")).toBe("application/json");
  expect(limit.limit).toHaveBeenCalledWith({ key: "192.0.2.1" });
});

it("refuses above the rate", async () => {
  const refused = (await publicRequest(post("{}"), limiter(false))) as Response;
  expect(refused.status).toBe(429);
  expect(refused.headers.get("retry-after")).toBe("60");
});

it("refuses a large body, whether or not its length is declared", async () => {
  const large = "a".repeat(16_385);
  expect(((await publicRequest(post(large), undefined)) as Response).status).toBe(413);
  const declared = post("{}", { "content-length": "20000" });
  expect(((await publicRequest(declared, undefined)) as Response).status).toBe(413);
});

it("keeps serving public reads when the limiter is missing or fails", async () => {
  const broken = { limit: () => Promise.reject(new Error("down")) };
  expect(await publicRequest(post("{}"), undefined)).toBeInstanceOf(Request);
  expect(await publicRequest(post("{}"), broken)).toBeInstanceOf(Request);
});
