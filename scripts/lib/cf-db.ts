import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { SqlDatabase } from "@tomokichi/infra-d1";
import { D1_DATABASE_ID, databaseOver, rowsOf, type D1Answer, type Query } from "./remote-db.js";

/** Refuses anything that is not one plain SELECT. */
export function assertReadOnly({ sql }: Query): void {
  if (!/^\s*SELECT\b/i.test(sql) || /;\s*\S/.test(sql))
    throw new Error(`Only a single SELECT may be sent: ${sql.trim().slice(0, 60)}`);
}

const run = promisify(execFile);

/**
 * The production database for reading only, through the sign-in `cf` already
 * has: no token is read or passed on.
 */
export function readOnlyProductionDatabase(): SqlDatabase {
  return databaseOver(async (input) => {
    const batch = Array.isArray(input) ? (input as readonly Query[]) : [input as Query];
    for (const query of batch) assertReadOnly(query);
    const { stdout } = await run(
      "pnpm",
      `--silent --filter @tomokichi/api exec cf d1 query ${D1_DATABASE_ID} --quiet --body`
        .split(" ")
        .concat(JSON.stringify({ batch })),
      { maxBuffer: 256 * 1024 * 1024, timeout: 60_000 },
    );
    const answers = JSON.parse(stdout) as D1Answer[];
    if (
      !Array.isArray(answers) ||
      answers.length !== batch.length ||
      answers.some((a) => !a.success)
    )
      throw new Error("Unexpected answer from cf d1 query");
    return rowsOf(answers);
  });
}
