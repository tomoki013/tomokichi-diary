import { beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { createTestContext } from "@tomokichi/infra-d1/testing-context";
import { inspectImage, uploadMediaWithResult, type AppContext } from "@tomokichi/application";

const XMP = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:exif="http://ns.adobe.com/exif/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/" exif:GPSLatitude="31,14.5N" dc:source="kept"><exif:GPSLongitude>121,29.5E</exif:GPSLongitude></rdf:Description></rdf:RDF></x:xmpmeta>`;
const GPS = {
  GPSLatitudeRef: "N",
  GPSLatitude: "31/1 14/1 30/1",
  GPSLongitudeRef: "E",
  GPSLongitude: "121/1 29/1 30/1",
};

const photo = async (format: "jpeg" | "png" | "webp" | "avif", located: boolean) => {
  const image = sharp({ create: { width: 40, height: 30, channels: 3, background: "teal" } })
    .withExif({ IFD0: { Make: "Camera", Orientation: "6" }, ...(located ? { IFD3: GPS } : {}) })
    .toFormat(format);
  return Uint8Array.from(await (located ? image.withXmp(XMP) : image).toBuffer()).buffer;
};
const text = (body: ArrayBuffer) => Buffer.from(body).toString("latin1");
/** 121 degrees, 29 minutes as TIFF rationals, in either byte order. */
const hasCoordinates = (body: ArrayBuffer) =>
  ["79000000010000001d000000", "00000079000000010000001d"].some((hex) =>
    Buffer.from(body).includes(Buffer.from(hex, "hex")),
  );

let ctx: AppContext;
let stored: ArrayBuffer[];
beforeEach(async () => {
  ctx = await createTestContext();
  stored = [];
  const put = ctx.storage.put.bind(ctx.storage);
  vi.spyOn(ctx.storage, "put").mockImplementation(async (key, body, type) => {
    stored.push(body as ArrayBuffer);
    return put(key, body, type);
  });
});
const upload = async (body: ArrayBuffer, mimeType: string) => {
  const result = await uploadMediaWithResult(ctx, { body, originalName: "photo", mimeType });
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
};

describe("photo location", () => {
  it.each(["jpeg", "png", "webp", "avif"] as const)(
    "is removed from a %s before it is stored, and nothing else is",
    async (format) => {
      const body = await photo(format, true);
      expect(hasCoordinates(body)).toBe(true);
      // sharp deflates the XMP of a PNG, which is then dropped whole.
      const packed = format === "png";
      if (!packed) expect(text(body)).toContain("121,29.5E");

      await upload(body, `image/${format}`);
      const saved = stored[0]!;
      expect(hasCoordinates(saved)).toBe(false);
      expect(text(saved)).not.toMatch(/GPSL|31,14\.5N|121,29\.5E/);
      if (packed) expect((await sharp(saved).metadata()).xmp).toBeUndefined();
      else expect(text(saved)).toContain('dc:source="kept"');
      expect(text(saved)).toContain("Camera");
      if (!packed) expect(saved.byteLength).toBe(body.byteLength);
      expect(inspectImage(saved)).toEqual(inspectImage(body));

      const [before, after] = await Promise.all(
        [body, saved].map(async (b) => ({
          pixels: await sharp(b).raw().toBuffer(),
          orientation: (await sharp(b).metadata()).orientation,
        })),
      );
      expect(after).toEqual(before);
    },
  );

  it("leaves a photo without a location byte for byte as it was", async () => {
    const body = await photo("jpeg", false);
    await upload(body, "image/jpeg");
    expect(Buffer.from(stored[0]!).equals(Buffer.from(body))).toBe(true);
  });

  it("still recognises the same photo when it is uploaded again", async () => {
    const first = await upload(await photo("jpeg", true), "image/jpeg");
    const again = await upload(await photo("jpeg", true), "image/jpeg");
    expect(again).toMatchObject({ duplicate: true, asset: { id: first.asset.id } });
    expect(stored).toHaveLength(1);
  });
});
