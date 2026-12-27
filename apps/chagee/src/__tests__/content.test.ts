import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ContentError, toNews } from "../lib/content";
import { content } from "../lib/repo";

const item = {
  slug: "a",
  title: "t",
  summary: "s",
  body: "b",
  category: "japan",
  verificationStatus: "unverified",
  publishedAt: "2026-10-13",
  updatedAt: "2026-10-13",
};

describe("content", () => {
  it("accepts every committed entry", () => {
    expect(content.menus().length).toBeGreaterThan(0);
    expect(content.stores().length).toBeGreaterThan(0);
    expect(content.news().length).toBeGreaterThan(0);
    expect(content.columns().length).toBeGreaterThan(0);
  });

  it("names only photos that ship with the site", () => {
    const keys = [
      ...content.menus().map((m) => m.imageKey),
      ...content.stores().flatMap((s) => s.imageKeys),
      ...content.news().map((n) => n.coverKey),
    ].filter((key) => key !== null);
    for (const key of keys)
      expect(existsSync(new URL(`../../public/media/${key}`, import.meta.url)), key).toBe(true);
  });

  it("puts the newest news first", () => {
    const dates = content.news().map((n) => n.publishedAt);
    expect(dates).toEqual(dates.toSorted().toReversed());
  });

  it("refuses a bad entry and leaves a draft out", () => {
    expect(() => toNews([{ ...item, verificationStatus: "official" }])).toThrow(ContentError);
    expect(() => toNews([item, item])).toThrow("duplicate news slug");
    expect(toNews([{ ...item, status: "draft" }])).toEqual([]);
  });
});
