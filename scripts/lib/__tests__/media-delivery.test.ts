import { describe, expect, it } from "vitest";
import {
  auditDocument,
  classifyImageUrl,
  extractImageRefs,
  unoptimizedOriginals,
} from "../media-delivery.js";

const origins = {
  site: "https://tomokichidiary.com",
  media: "https://media.tomokichidiary.com",
  api: "https://api.tomokichidiary.com",
};
const M = "https://media.tomokichidiary.com";
const audit = (
  html: string,
  allowlist = [] as { match: string; reason: string }[],
  kind?: "feed",
) =>
  auditDocument("/p", html, { origins, allowlist, exists: () => true, kind }).findings.map(
    (finding) => finding.code,
  );

describe("classifyImageUrl", () => {
  it.each([
    [`${M}/_img/0123456789abcdef-704.avif`, "media-derivative"],
    [`${M}/originals/ab/x.jpg`, "media-original"],
    [`${M}/images/Thai/x.jpg`, "media-original"],
    ["https://api.tomokichidiary.com/v1/images/tower.jpg", "api"],
    ["https://api.tomokichidiary.com/anything.png", "api"],
    ["http://localhost:8787/v1/images/tower.jpg", "api"],
    ["/images/Thai/x.jpg", "site-library-path"],
    ["https://tomokichidiary.com/originals/ab/x.jpg", "site-library-path"],
    ["/apple-touch-icon.png", "site-asset"],
    ["https://i.ytimg.com/vi/x/hq.jpg", "external"],
  ])("%s → %s", (url, kind) => expect(classifyImageUrl(url, origins)).toBe(kind));
});

describe("extractImageRefs", () => {
  it("finds images in every place a page can name one", () => {
    const html = `
      <meta property="og:image" content="${M}/images/a.jpg"><meta property="og:image:width" content="1200">
      <meta name="twitter:image" content="${M}/images/b.jpg">
      <link rel="apple-touch-icon" href="/apple-touch-icon.png">
      <script type="application/ld+json">{"image":["${M}/images/c.jpg"],"url":"https://tomokichidiary.com/"}</script>
      <picture><source type="image/avif" srcset="${M}/_img/a-340.avif 340w, ${M}/_img/a-704.avif 704w"><img src="${M}/images/a.jpg" alt=""></picture>
      <div style="background-image:url('${M}/_img/b-340.webp')"></div>
      <a href="${M}/images/a.jpg">原寸</a>`;
    expect(extractImageRefs(html).map((ref) => ref.context)).toEqual([
      "img",
      "source-srcset",
      "source-srcset",
      "meta",
      "meta",
      "link",
      "jsonld",
      "css",
      "a-href",
    ]);
  });

  it("reads absolute image URLs out of feeds and JSON", () => {
    expect(
      extractImageRefs(
        `<enclosure url="${M}/_img/a-704.webp"/>{"u":"https://api.tomokichidiary.com/v1/images/x.jpg"}`,
        "feed",
      ).map((ref) => ref.url),
    ).toEqual([`${M}/_img/a-704.webp`, "https://api.tomokichidiary.com/v1/images/x.jpg"]);
  });
});

describe("auditDocument", () => {
  it("passes a page served entirely from the media domain", () => {
    expect(
      audit(
        `<meta property="og:image" content="${M}/images/a.jpg"><picture><source type="image/avif" srcset="${M}/_img/a-340.avif 340w"><img src="${M}/images/a.jpg"></picture>`,
      ),
    ).toEqual([]);
  });

  it("fails any image fetched through the API, wherever it appears", () => {
    expect(audit('<img src="https://api.tomokichidiary.com/v1/images/tower.jpg">')).toContain(
      "MEDIA_VIA_API",
    );
    expect(
      audit('<meta property="og:image" content="https://api.tomokichidiary.com/v1/images/t.jpg">'),
    ).toEqual(["MEDIA_VIA_API"]);
    expect(audit('{"image":"https://api.tomokichidiary.com/v1/images/t.jpg"}', [], "feed")).toEqual(
      ["MEDIA_VIA_API"],
    );
  });

  it("fails library paths left on the site host", () => {
    expect(audit('<img src="/images/Thai/x.jpg" srcset="/images/Thai/x.jpg 1x">')).toContain(
      "MEDIA_LIBRARY_PATH_ON_SITE",
    );
  });

  it("fails an unapproved external host and accepts one allowlisted with a reason", () => {
    const html = '<img src="https://i.ytimg.com/vi/x/hq.jpg" loading="lazy">';
    expect(audit(html)).toEqual(["MEDIA_FOREIGN_HOST"]);
    expect(audit(html, [{ match: "i.ytimg.com", reason: "YouTube thumbnail" }])).toEqual([]);
  });

  it("fails a stored original shown without responsive sources", () => {
    expect(audit(`<img src="${M}/originals/ab/x.jpg" alt="">`)).toEqual(["MEDIA_UNOPTIMIZED"]);
    expect(
      unoptimizedOriginals(`<picture><img src="${M}/images/a.jpg"></picture>`, origins),
    ).toEqual([`${M}/images/a.jpg`]);
    // svg and gif have no derivatives; a srcset is a deliberate choice.
    expect(audit(`<img src="${M}/images/logo.svg">`)).toEqual([]);
    expect(audit(`<img src="${M}/images/a.jpg" srcset="${M}/_img/a-340.webp 340w">`)).toEqual([]);
  });

  it("fails a media key the build did not generate or pull", () => {
    const { findings } = auditDocument(
      "/p",
      `<meta property="og:image" content="${M}/images/gone.jpg">`,
      { origins, allowlist: [], exists: () => false },
    );
    expect(findings.map((finding) => finding.code)).toEqual(["MEDIA_MISSING"]);
  });
});
