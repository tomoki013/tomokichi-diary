import { describe, expect, it } from "vitest";
import type { MediaAsset, MediaId } from "@tomokichi/domain";
import { canonicalImageLinks, linkBodyImages } from "../media-links.js";

const asset = (over: Partial<MediaAsset> & { id: string; storageKey: string }): MediaAsset => ({
  mimeType: "image/jpeg",
  width: 1600,
  height: 1200,
  size: 1,
  sha256: "a".repeat(64),
  createdAt: "2026-01-01T00:00:00.000Z",
  ...over,
  id: over.id as MediaId,
});

const tower = asset({ id: "m1", storageKey: "originals/ab/abcd.jpg", slug: "eiffel-tower" });
const legacy = asset({ id: "m2", storageKey: "images/France/louvre.jpg", slug: null });
const png = asset({
  id: "m3",
  storageKey: "originals/cd/cdef.png",
  mimeType: "image/png",
  slug: "map",
});

describe("canonicalImageLinks (export time: slug alias → media library key)", () => {
  it("resolves a slug alias to the stored key, whatever API host it was written with", () => {
    const body = [
      "![塔](https://api.tomokichidiary.com/v1/images/eiffel-tower.jpg)",
      "![塔](http://localhost:8787/v1/images/eiffel-tower.jpg)",
    ].join("\n");
    expect(canonicalImageLinks(body, [tower])).toBe(
      ["![塔](/originals/ab/abcd.jpg)", "![塔](/originals/ab/abcd.jpg)"].join("\n"),
    );
  });

  it("resolves an old slug through the alias table, and a current slug wins over an alias", () => {
    const aliases = [
      { slug: "old-tower", mediaId: "m1" },
      { slug: "map", mediaId: "m1" },
    ];
    expect(
      canonicalImageLinks(
        "![](https://api.x/v1/images/old-tower.jpg) ![](https://api.x/v1/images/map.png)",
        [tower, png],
        aliases,
      ),
    ).toBe("![](/originals/ab/abcd.jpg) ![](/originals/cd/cdef.png)");
  });

  it("leaves an unknown slug or a wrong extension as written, for the build checks to report", () => {
    const body =
      "![](https://api.x/v1/images/nope.jpg) ![](https://api.x/v1/images/eiffel-tower.png)";
    expect(canonicalImageLinks(body, [tower])).toBe(body);
  });

  it("never touches storage-key paths or external photos", () => {
    const body = "![](/images/France/louvre.jpg) ![](https://example.com/a.jpg)";
    expect(canonicalImageLinks(body, [tower, legacy])).toBe(body);
  });
});

const resolve = (key: string) => `https://media.tomokichidiary.com/${key}`;

describe("linkBodyImages (save time: every library form → the stable slug alias)", () => {
  it("points media-host URLs and library paths of a slugged photo at its alias, keeping others", () => {
    const { markdown, images } = linkBodyImages(
      [
        "![a](https://media.tomokichidiary.com/originals/ab/abcd.jpg)",
        '![b](/originals/ab/abcd.jpg "夜")',
        "![c](/images/France/louvre.jpg)",
        "![d](https://example.com/a.jpg)",
      ].join("\n"),
      [tower, legacy],
      [],
      { resolve },
    );
    expect(markdown).toBe(
      [
        "![a](https://api.tomokichidiary.com/v1/images/eiffel-tower.jpg)",
        '![b](https://api.tomokichidiary.com/v1/images/eiffel-tower.jpg "夜")',
        // No slug: the storage key stays the stable reference.
        "![c](/images/France/louvre.jpg)",
        "![d](https://example.com/a.jpg)",
      ].join("\n"),
    );
    expect(images.map((image) => image.asset.id)).toEqual(["m1", "m2"]);
  });

  it("round-trips: what the editor saves, the export resolves back to the same key", () => {
    const saved = linkBodyImages("![a](/originals/ab/abcd.jpg)", [tower], [], { resolve }).markdown;
    expect(canonicalImageLinks(saved, [tower])).toBe("![a](/originals/ab/abcd.jpg)");
  });
});
