import { describe, expect, it } from "vitest";
import { sampleMediaUrls, verifyMediaDelivery } from "../publication-verify.js";

const M = "https://media.tomokichidiary.com";

describe("sampleMediaUrls", () => {
  it("takes derivatives and one original from the page, never other hosts", () => {
    const html = `<meta property="og:image" content="${M}/images/a.jpg">
      <source srcset="${M}/_img/a-340.avif 340w, ${M}/_img/a-704.avif 704w">
      <img src="https://api.tomokichidiary.com/v1/images/x.jpg"><img src="${M}/_img/a-340.avif">`;
    expect(sampleMediaUrls(html, M)).toEqual([
      `${M}/_img/a-340.avif`,
      `${M}/_img/a-704.avif`,
      `${M}/images/a.jpg`,
    ]);
  });
});

const respond = (status: number, type: string, body = "x") =>
  (async () => new Response(body, { status, headers: { "content-type": type } })) as typeof fetch;

describe("verifyMediaDelivery", () => {
  it("accepts images served with their type", async () => {
    await expect(
      verifyMediaDelivery([`${M}/_img/a-340.avif`], respond(200, "image/avif")),
    ).resolves.toEqual({ checked: 1 });
    // An original's key extension need not match its bytes (a PNG under .jpg).
    await expect(
      verifyMediaDelivery([`${M}/images/a.jpg`], respond(200, "image/png")),
    ).resolves.toEqual({ checked: 1 });
  });

  it("fails on a missing object, a wrong type or an empty body", async () => {
    await expect(
      verifyMediaDelivery([`${M}/_img/a-340.avif`], respond(404, "text/plain")),
    ).rejects.toThrow("HTTP 404");
    await expect(
      verifyMediaDelivery([`${M}/_img/a-340.avif`], respond(200, "text/html")),
    ).rejects.toThrow("Media delivery check failed");
    await expect(
      verifyMediaDelivery([`${M}/_img/a-340.webp`], respond(200, "image/webp", "")),
    ).rejects.toThrow("0B");
  });
});
