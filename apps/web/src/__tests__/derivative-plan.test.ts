import { describe, expect, it, vi } from "vitest";
import type { ContentSnapshot } from "@tomokichi/data";

const media = [
  {
    storageKey: "originals/ab/abcd.jpg",
    mimeType: "image/jpeg",
    width: 1600,
    sha256: "1".repeat(64),
  },
  {
    storageKey: "images/Thai/small.png",
    mimeType: "image/png",
    width: 509,
    sha256: "2".repeat(64),
  },
  { storageKey: "images/logo.svg", mimeType: "image/svg+xml", width: 100, sha256: "3".repeat(64) },
];
vi.mock("../lib/content", () => ({ snapshot: { media } }));

const web = await import("../lib/images");
const build = await import("../../../../scripts/media-build");

describe("derivatives the pages reference = derivatives the build makes", () => {
  it("plans exactly the keys the site's srcsets point at", () => {
    const planned = new Set(
      build.plannedDerivatives({ media } as unknown as ContentSnapshot).map((job) => job.key),
    );
    const referenced = new Set(
      media
        .filter((asset) => asset.mimeType !== "image/svg+xml")
        .flatMap((asset) =>
          web
            .imageSources(asset.storageKey)
            .sources.flatMap((source) => source.srcset.split(", ").map((c) => c.split(" ")[0]!)),
        )
        .map((url) => new URL(url).pathname.slice(1)),
    );
    expect(referenced).toEqual(planned);
  });

  it("agrees on the width ladder for any original width", () => {
    for (const width of [null, 1, 339, 340, 341, 703, 704, 705, 1407, 1408, 4000])
      expect(build.widthsFor(width)).toEqual(web.widthsFor(width));
  });
});
