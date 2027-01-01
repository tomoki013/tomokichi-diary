import { describe, expect, it } from "vitest";
import { missingSecurityHeaders } from "../security-headers.js";

const both =
  "  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n";

describe("missingSecurityHeaders", () => {
  it("accepts headers set on every path", () => {
    expect(missingSecurityHeaders(`/_astro/*\n  Cache-Control: public\n/*\n${both}`)).toEqual([]);
  });

  it("does not accept them on part of the site, weakened, or absent", () => {
    expect(missingSecurityHeaders(`/_astro/*\n${both}`)).toHaveLength(2);
    expect(
      missingSecurityHeaders(
        `/*\n${both.replace("strict-origin-when-cross-origin", "unsafe-url")}`,
      ),
    ).toEqual(["Referrer-Policy"]);
    expect(missingSecurityHeaders("")).toHaveLength(2);
  });
});
