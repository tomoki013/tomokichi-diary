import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadSnapshot } from "./lib/built-site.js";
import { D1_DATABASE_ID } from "./lib/remote-db.js";
import { articlesNewerThanExport, type ArticleVersion } from "./lib/seed-guard.js";

/**
 * Loads the committed export into D1: production, or with `--local` the
 * database `pnpm --filter @tomokichi/api dev` reads.
 *
 *   pnpm db:seed
 *   pnpm db:seed:local
 *
 * Articles are edited in D1, so the export is usually the older copy. When the
 * database holds newer edits this stops before writing anything; `--overwrite`
 * goes ahead, for restoring an old state on purpose.
 *
 * This goes through wrangler because it imports a file as one all-or-nothing
 * step. cf only takes SQL as a command-line argument (`@file` is not expanded),
 * and the seed is over a megabyte, more than an argument can hold. wrangler
 * does not read cloudflare.config.ts here, so the one binding it needs is
 * written out for it.
 */
const args = process.argv.slice(2);
if (args.some((arg) => arg !== "--local" && arg !== "--overwrite")) {
  process.stderr.write("usage: pnpm db:seed [--overwrite] | pnpm db:seed:local [--overwrite]\n");
  process.exit(2);
}
const local = args.includes("--local");

const root = process.cwd();
const artifacts = join(root, ".artifacts");
const config = join(artifacts, "seed.wrangler.json");

mkdirSync(artifacts, { recursive: true });
writeFileSync(
  config,
  JSON.stringify({
    name: "tomokichi-diary-seed",
    compatibility_date: "2026-08-01",
    d1_databases: [
      { binding: "DB", database_name: "tomokichi-diary", database_id: D1_DATABASE_ID },
    ],
  }),
);

const execute = [
  "--filter",
  "@tomokichi/api",
  "exec",
  "wrangler",
  "d1",
  "execute",
  "DB",
  `--config=${config}`,
  ...(local
    ? ["--local", `--persist-to=${join(root, "apps/api/.cloudflare/state")}`]
    : ["--remote"]),
];

if (!args.includes("--overwrite")) {
  const output = execFileSync(
    "pnpm",
    [...execute, "--json", "--command=SELECT id, updated_at AS updatedAt FROM articles"],
    { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 },
  );
  const current = (JSON.parse(output) as { results: ArticleVersion[] }[])[0]!.results;
  const newer = articlesNewerThanExport(loadSnapshot().articles, current);
  if (newer.length > 0) {
    process.stderr.write(
      `SEED_WOULD_REVERT: ${newer.length} articles are newer in ${local ? "the local" : "the production"} database than in export/. ` +
        "Nothing was written. Refresh the export first, or pass --overwrite to put the exported versions back.\n",
    );
    process.exit(1);
  }
}

execFileSync("pnpm", ["exec", "tsx", "scripts/seed-d1.ts"], { stdio: "inherit" });
execFileSync("pnpm", [...execute, `--file=${join(artifacts, "seed.sql")}`, "--yes"], {
  stdio: "inherit",
});
