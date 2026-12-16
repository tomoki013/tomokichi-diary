import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { md5, type RemoteMediaObject } from "../media-remote.js";
import { ORIGIN_PROBE_KEY, cacheControlFor, requiresUpload, syncMedia } from "../../media-sync.js";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const file = (body: string) => {
  const dir = mkdtempSync(join(tmpdir(), "media-sync-"));
  dirs.push(dir);
  const path = join(dir, "f");
  writeFileSync(path, body);
  return path;
};
const remote = (key: string, body: string): RemoteMediaObject => ({
  key,
  size: Buffer.byteLength(body),
  etag: md5(Buffer.from(body)),
  http_metadata: { cacheControl: cacheControlFor(key) },
});

describe("cache policy", () => {
  it("is immutable only for content-addressed derivatives", () => {
    expect(cacheControlFor("_img/0123456789abcdef-704.avif")).toBe(
      "public, max-age=31536000, immutable",
    );
    expect(cacheControlFor("images/Thai/x.jpg")).toBe("public, max-age=604800");
    expect(cacheControlFor("originals/ab/x.jpg")).toBe("public, max-age=604800");
    // The origin probe must never be answered by the edge.
    expect(cacheControlFor(ORIGIN_PROBE_KEY)).toBe("no-store");
  });

  it("re-uploads an object whose cache policy drifted even if the bytes match", () => {
    const body = Buffer.from("x");
    const object = { ...remote("_img/a-340.avif", "x"), http_metadata: { cacheControl: "public" } };
    expect(requiresUpload(body, "_img/a-340.avif", object)).toBe(true);
    expect(requiresUpload(body, "_img/a-340.avif", remote("_img/a-340.avif", "x"))).toBe(false);
  });
});

const manifestPath = () => join(mkdtempSync(join(tmpdir(), "manifest-")), "m.json");

describe("syncMedia", () => {
  it("uploads only what differs and verifies every object afterwards", async () => {
    const same = { key: "_img/a-340.avif", file: file("same") };
    const changed = { key: "_img/b-340.avif", file: file("new") };
    const bucket = new Map([[same.key, remote(same.key, "same")]]);
    const uploaded: string[] = [];
    const metrics = await syncMedia([same, changed], {
      manifestPath: manifestPath(),
      inventory: async () => new Map(bucket),
      upload: async (item) => {
        uploaded.push(item.key);
        bucket.set(item.key, remote(item.key, "new"));
      },
    });
    expect(uploaded).toEqual([changed.key]);
    expect(metrics).toEqual({ total: 2, uploaded: 1, unchanged: 1 });
  });

  it("stops the publication when an upload fails", async () => {
    await expect(
      syncMedia([{ key: "_img/c-340.avif", file: file("c") }], {
        manifestPath: manifestPath(),
        inventory: async () => new Map(),
        upload: async () => {
          throw new Error("R2 upload failed: _img/c-340.avif");
        },
      }),
    ).rejects.toThrow("R2 upload failed");
  });

  it("stops the publication when the bucket does not hold what was uploaded", async () => {
    await expect(
      syncMedia([{ key: "_img/d-340.avif", file: file("d") }], {
        manifestPath: manifestPath(),
        inventory: async () => new Map(),
        upload: async () => {},
      }),
    ).rejects.toThrow("R2 verification failed: _img/d-340.avif");
  });
});
