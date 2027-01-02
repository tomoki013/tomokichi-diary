import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  buildKnowledgeCatalog,
  loadContentSnapshot,
  silentLogger,
  systemClock,
  uuidV7Generator,
} from "@tomokichi/application";
import { buildExportFiles } from "@tomokichi/data";
import { createRepositories } from "@tomokichi/infra-d1";
import { createMediaUrlResolver, createMemoryStorage } from "@tomokichi/infra-r2";
import { readOnlyProductionDatabase } from "./lib/cf-db.js";

/**
 * Copies what production publishes into `.data/published-export`, to look at
 * the site locally with today's articles. It only reads: unlike
 * `content-release.ts pull` it records no publication build. The copy stays
 * out of Git, and `export/` is left as it is.
 */
const outDir = join(process.cwd(), ".data", "published-export");
const nextDir = `${outDir}.next`;

const snapshot = await loadContentSnapshot({
  repos: createRepositories(readOnlyProductionDatabase()),
  clock: systemClock,
  ids: uuidV7Generator,
  logger: silentLogger,
  storage: createMemoryStorage(),
  mediaUrls: createMediaUrlResolver("https://media.tomokichidiary.com"),
});
const files = [
  ...buildExportFiles(snapshot),
  {
    path: "knowledge/catalog.json",
    contents: JSON.stringify(buildKnowledgeCatalog(snapshot)),
  },
];
// Written beside the last copy and swapped in, so a failure leaves that one.
rmSync(nextDir, { recursive: true, force: true });
for (const file of files) {
  const path = join(nextDir, file.path);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, file.contents);
}
rmSync(outDir, { recursive: true, force: true });
renameSync(nextDir, outDir);

process.stdout.write(`✓ ${snapshot.articles.length} articles → ${outDir}\n`);
