import { describe, expect, it } from "vitest";
import { groupByMonth, noteDate, noteExcerpt } from "../lib/notes";

describe("diary note helpers", () => {
  it("dates a note by the day it was in Japan", () => {
    // 20:30 UTC on the 8th is already the morning of the 9th in Tokyo.
    expect(noteDate("2026-12-08T20:30:00.000Z")).toMatchObject({
      iso: "2026-12-09",
      weekday: "水",
      long: "2026年12月9日（水）",
    });
  });

  it("cuts a run-together summary at a sentence and drops links", () => {
    const body =
      "この前テレビを見ていると、サントリーニ島が映っていましたね。白い壁の建物とイアの夕陽ですね。こういうのを見ると、ここはあそこやなとか思ってしまいます。https://music.apple.com/jp/album/x";
    const excerpt = noteExcerpt(body, 60);
    expect(excerpt).toBe(
      "この前テレビを見ていると、サントリーニ島が映っていましたね。白い壁の建物とイアの夕陽ですね。",
    );
    expect(noteExcerpt("短い一言。 https://example.com")).toBe("短い一言。");
  });

  it("groups newest-first notes by month", () => {
    const notes = ["2026-12-09T01:00:00Z", "2026-12-01T01:00:00Z", "2026-11-20T01:00:00Z"];
    expect(groupByMonth(notes, noteDate).map((group) => [group.label, group.items.length])).toEqual(
      [
        ["2026年12月", 2],
        ["2026年11月", 1],
      ],
    );
  });
});
