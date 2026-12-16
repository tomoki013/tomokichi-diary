import type { PublicationBuild } from "./publication-build.js";

export async function verifyPublication(
  release: PublicationBuild & { snapshotHash: string },
  origin: string,
  dispatch = fetch,
  pause: () => Promise<void> = () => new Promise((resolve) => setTimeout(resolve, 5000)),
) {
  for (let attempt = 0; attempt < 12; attempt++) {
    try {
      const response = await dispatch(new URL(`/__publication/${release.buildId}.json`, origin), {
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      });
      if (response.ok) {
        const body = (await response.json()) as {
          requestId?: string;
          buildId?: string;
          snapshotHash?: string;
        };
        if (
          body.requestId === release.requestId &&
          body.buildId === release.buildId &&
          body.snapshotHash === release.snapshotHash
        )
          return;
      }
    } catch {
      /* A temporarily stale edge is retried; it never certifies success. */
    }
    if (attempt < 11) await pause();
  }
  throw new Error("Deployed publication marker did not match this build");
}

const EXPECTED_TYPE: Record<string, string> = {
  avif: "image/avif",
  webp: "image/webp",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  svg: "image/svg+xml",
};

/**
 * The photos a page of this build shows, fetched from the media domain the way
 * a reader's browser fetches them, after the deploy. A handful is enough: the
 * sync step already verified every object at the origin; this proves the
 * public path (custom domain, cache rule, content types) serves them.
 */
export function sampleMediaUrls(html: string, mediaOrigin: string, limit = 8): string[] {
  const prefix = `${mediaOrigin.replace(/\/+$/, "")}/`;
  const urls = [...html.matchAll(/(?:src|srcset|content)="([^"]+)"/g)]
    .flatMap((match) => match[1]!.split(","))
    .map((candidate) => candidate.trim().split(/\s+/)[0]!.replaceAll("&amp;", "&"))
    .filter((url) => url.startsWith(prefix));
  const unique = [...new Set(urls)];
  // Both kinds: derivatives are what readers get, originals are the OGP image.
  const derivatives = unique.filter((url) => url.includes("/_img/"));
  const originals = unique.filter((url) => !url.includes("/_img/"));
  return [...derivatives.slice(0, limit - 1), ...originals.slice(0, 1)].slice(0, limit);
}

export async function verifyMediaDelivery(
  urls: readonly string[],
  dispatch = fetch,
): Promise<{ checked: number }> {
  const failures: string[] = [];
  for (const url of urls) {
    const extension = /\.([a-z0-9]+)$/i.exec(new URL(url).pathname)?.[1]?.toLowerCase() ?? "";
    try {
      const response = await dispatch(url, { signal: AbortSignal.timeout(15000) });
      const type = response.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
      const bytes = (await response.arrayBuffer()).byteLength;
      // A stored original may be a PNG behind a .jpg key; any image type is
      // fine for it. A derivative's type is fixed by its own encoder.
      const typeOk = url.includes("/_img/")
        ? type === EXPECTED_TYPE[extension]
        : type.startsWith("image/");
      if (response.status !== 200 || !typeOk || bytes === 0)
        failures.push(`${url}: HTTP ${response.status} ${type || "(no type)"} ${bytes}B`);
    } catch (error) {
      failures.push(`${url}: ${String(error)}`);
    }
  }
  if (failures.length) throw new Error(`Media delivery check failed\n${failures.join("\n")}`);
  return { checked: urls.length };
}
