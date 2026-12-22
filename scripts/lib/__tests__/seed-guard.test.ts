import { describe, expect, it } from "vitest";
import { articlesNewerThanExport } from "../seed-guard.js";

const exported = [
  { id: "a", updatedAt: "2026-09-23T00:00:00.000Z" },
  { id: "b", updatedAt: "2026-09-23T00:00:00.000Z" },
];

describe("articlesNewerThanExport", () => {
  it("names the articles edited after the export", () => {
    const current = [
      { id: "a", updatedAt: "2026-12-17T10:19:10.907Z" },
      { id: "b", updatedAt: "2026-09-23T00:00:00Z" },
    ];
    expect(articlesNewerThanExport(exported, current)).toEqual(["a"]);
  });

  it("allows an export that is ahead, an empty database, and articles it does not carry", () => {
    expect(articlesNewerThanExport(exported, [{ id: "a", updatedAt: "2026-08-01" }])).toEqual([]);
    expect(articlesNewerThanExport(exported, [])).toEqual([]);
    expect(articlesNewerThanExport(exported, [{ id: "new", updatedAt: "2026-12-17" }])).toEqual([]);
  });

  it("refuses when a date cannot be read", () => {
    expect(articlesNewerThanExport(exported, [{ id: "a", updatedAt: "" }])).toEqual(["a"]);
  });
});
