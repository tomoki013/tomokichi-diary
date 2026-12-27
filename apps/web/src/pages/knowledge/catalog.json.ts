import { buildKnowledgeCatalog } from "@tomokichi/application";
import { snapshot } from "../../lib/content";

/** The read model of `export/knowledge/catalog.json`, for the WebMCP tools of every page. */
export const prerender = true;

export function GET() {
  return new Response(JSON.stringify(buildKnowledgeCatalog(snapshot)), {
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}
