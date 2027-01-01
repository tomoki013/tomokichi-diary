import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ContentIndex } from "@tomokichi/application";
import { RouteTable, instantFrom, normalizeRoutePath, validateRoutes } from "@tomokichi/domain";
import type { Finding } from "./lib/report.js";
import {
  DIST_DIR,
  listBuiltPages,
  loadLegacyBaseline,
  loadSnapshot,
  report,
} from "./lib/built-site.js";
import { missingSecurityHeaders } from "./lib/security-headers.js";

/**
 * The rewrite is only safe if every URL the old site served still answers, and
 * if every publicly renderable route actually produced a page (instruction §37).
 */
const snapshot = loadSnapshot();
const table = new RouteTable(snapshot.routes);
const content = new ContentIndex(
  snapshot,
  instantFrom(process.env.PUBLIC_BUILD_TIME ?? Date.now()),
);
const built = new Set(listBuiltPages().map((page) => page.path));
const findings: Finding[] = [];

for (const error of validateRoutes(snapshot.routes)) {
  findings.push({
    code: error.code,
    target: error.field,
    message: error.message,
    rerun: "pnpm check:routes",
  });
}

const legacy = loadLegacyBaseline<{ path: string }>("legacy-routes.json").map((entry) =>
  normalizeRoutePath(entry.path),
);
for (const path of legacy) {
  const resolved = table.resolve(path);
  if (!resolved.ok) {
    findings.push({
      code: "ROUTE_LEGACY_MISSING",
      target: path,
      message: "a URL the previous site published no longer resolves",
      rerun: "pnpm check:routes",
    });
    continue;
  }
  const destination = resolved.value.destination;
  if (destination !== null && !built.has(destination)) {
    findings.push({
      code: "ROUTE_LEGACY_MISSING",
      target: path,
      message: `resolves to ${destination}, which was not generated`,
      rerun: "pnpm check:routes",
    });
  }
}

for (const route of content.publicRoutes()) {
  if (!built.has(route.path)) {
    findings.push({
      code: "ROUTE_TARGET_MISSING",
      target: route.path,
      message: "route exists but no page was generated",
      rerun: "pnpm build",
    });
  }
}

const headersFile = join(DIST_DIR, "_headers");
for (const header of missingSecurityHeaders(
  existsSync(headersFile) ? readFileSync(headersFile, "utf8") : "",
)) {
  findings.push({
    code: "SECURITY_HEADER_MISSING",
    target: header,
    message: "the built _headers file does not send it on every path",
    rerun: "pnpm build && pnpm check:routes",
  });
}

report(
  findings,
  {
    routes: `${legacy.length - findings.filter((f) => f.code === "ROUTE_LEGACY_MISSING").length}/${legacy.length}`,
  },
  "routes",
);
