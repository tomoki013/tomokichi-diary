import { describe, expect, it, vi } from "vitest";

vi.mock("../lib/content", () => ({
  snapshot: {
    media: [
      {
        id: "m1",
        storageKey: "originals/ab/abcd.jpg",
        mimeType: "image/jpeg",
        width: 1600,
        height: 1200,
        sha256: "0123456789abcdef".repeat(4),
      },
      {
        id: "m2",
        storageKey: "images/Thai/small.jpg",
        mimeType: "image/jpeg",
        width: 509,
        height: 400,
        sha256: "fedcba9876543210".repeat(4),
      },
    ],
  },
}));

const { enhanceBodyImages, widthsFor, cardImageUrl, largeImageUrl, imageSources } =
  await import("../lib/images");

describe("body photos", () => {
  it("serves a library path through AVIF/WebP sources on the media domain", () => {
    const html = enhanceBodyImages('<p><img src="/originals/ab/abcd.jpg" alt="塔"></p>');
    expect(html).toContain("<picture>");
    expect(html).toContain(
      'type="image/avif" srcset="https://media.tomokichidiary.com/_img/0123456789abcdef-340.avif 340w, https://media.tomokichidiary.com/_img/0123456789abcdef-704.avif 704w, https://media.tomokichidiary.com/_img/0123456789abcdef-1408.avif 1408w"',
    );
    expect(html).toContain('type="image/webp"');
    expect(html).toContain('sizes="(max-width: 46rem) 92vw, 44rem"');
    expect(html).toContain('src="https://media.tomokichidiary.com/originals/ab/abcd.jpg"');
    expect(html).toContain('width="1600" height="1200"');
    expect(html).not.toContain("api.tomokichidiary.com");
  });

  it("treats an absolute media-domain URL like its library path", () => {
    const html = enhanceBodyImages(
      '<img src="https://media.tomokichidiary.com/images/Thai/small.jpg" alt="">',
    );
    expect(html).toContain("_img/fedcba9876543210-340.avif 340w");
    // Never upscaled past the 509px original.
    expect(html).toContain("_img/fedcba9876543210-509.avif 509w");
    expect(html).not.toContain("-704.avif");
  });

  it("leaves external photos as they are, only lazy", () => {
    expect(enhanceBodyImages('<img src="https://example.com/a.jpg" alt="x">')).toBe(
      '<img decoding="async" loading="lazy" src="https://example.com/a.jpg" alt="x">',
    );
  });
});

describe("derivative choice", () => {
  it("never upscales", () => {
    expect(widthsFor(2000)).toEqual([340, 704, 1408]);
    expect(widthsFor(704)).toEqual([340, 704]);
    expect(widthsFor(200)).toEqual([200]);
    expect(widthsFor(null)).toEqual([340, 704, 1408]);
  });

  it("uses derivatives, not the camera original, for cards and the full-screen view", () => {
    expect(cardImageUrl("originals/ab/abcd.jpg")).toBe(
      "https://media.tomokichidiary.com/_img/0123456789abcdef-704.webp",
    );
    expect(largeImageUrl("originals/ab/abcd.jpg")).toBe(
      "https://media.tomokichidiary.com/_img/0123456789abcdef-1408.webp",
    );
    // Unknown to the snapshot: the original on the media domain, never the API.
    expect(imageSources("originals/zz/unknown.jpg")).toEqual({
      src: "https://media.tomokichidiary.com/originals/zz/unknown.jpg",
      width: null,
      height: null,
      sources: [],
    });
  });
});
