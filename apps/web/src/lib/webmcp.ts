import {
  getArticleKnowledgeFromCatalog,
  searchKnowledgeCatalog,
  type KnowledgeCatalogEntry,
} from "@tomokichi/application";
import { matchScore, searchTerms } from "./archive-search";

interface WebMcpResult {
  content: { type: "text"; text: string }[];
  structuredContent?: unknown;
  isError?: boolean;
}
interface WebMcpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: { readOnlyHint: boolean; untrustedContentHint: boolean; consequentialHint: boolean };
  execute(input: Record<string, unknown>): Promise<WebMcpResult>;
}
interface ModelContext {
  registerTool(tool: WebMcpTool, options: { signal: AbortSignal }): void | Promise<void>;
}

declare global {
  interface Document {
    modelContext?: ModelContext;
  }
  interface Navigator {
    modelContext?: ModelContext;
  }
}

/** One row of /search-index.json, the public list the header search reads. */
interface ArticleRecord {
  title: string;
  summary: string;
  url: string;
  publishedAt: string;
  categories: string[];
  locations: string[];
  heading: string;
  text: string;
}

const PROVENANCES = ["firsthand", "official", "researched", "derived"] as const;
const FACT_KINDS = [
  "visit",
  "food_drink",
  "transport",
  "cost",
  "duration",
  "procedure",
  "observation",
  "recommendation",
  "warning",
  "current_fact",
] as const;
const MAX_ARTICLES = 20;

const result = (value: unknown): WebMcpResult => ({
  content: [{ type: "text", text: JSON.stringify(value, null, 2) }],
  structuredContent: value,
});
const failure = (text: string): WebMcpResult => ({
  content: [{ type: "text", text }],
  isError: true,
});
const reads = { readOnlyHint: true, untrustedContentHint: false, consequentialHint: false };
/** Moves the reader's page. Nothing is saved or sent, but it is not a read. */
const moves = { ...reads, readOnlyHint: false };

const text = (value: unknown) => (typeof value === "string" ? value : undefined);
const oneOf = <T extends string>(values: readonly T[], value: unknown) =>
  values.find((item) => item === value);

/** Fetched on the first tool call and kept for the page; a failure is tried again. */
function lazyJson<T>(url: string): () => Promise<T> {
  let pending: Promise<T> | undefined;
  return () => {
    pending ??= fetch(url).then((response) => {
      if (!response.ok) throw new Error(`${url} ${response.status}`);
      return response.json() as Promise<T>;
    });
    pending.catch(() => (pending = undefined));
    return pending;
  };
}

/**
 * The tools of one page. Every page can search the diary; an article page also
 * answers for the article itself. They read the same two public files the site
 * and the remote MCP are built from, so there is nothing here to keep in step.
 */
export function createWebMcpTools(articleId?: string): readonly WebMcpTool[] {
  const catalog = lazyJson<readonly KnowledgeCatalogEntry[]>("/knowledge/catalog.json");
  const articles = lazyJson<readonly ArticleRecord[]>("/search-index.json");

  const everywhere: WebMcpTool[] = [
    {
      name: "search_articles",
      description:
        "ともきちの旅行日記の全記事を、地名やテーマで検索します。タイトル、要約、URL、公開日を返します。",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", minLength: 1, maxLength: 200, description: "地名、テーマなど" },
          limit: { type: "integer", minimum: 1, maximum: MAX_ARTICLES, default: 10 },
        },
        required: ["query"],
        additionalProperties: false,
      },
      annotations: reads,
      execute: async (input) => {
        const terms = searchTerms(text(input.query) ?? "");
        if (terms.length === 0) return failure("query を指定してください。");
        const limit = Math.min(Math.max(Math.trunc(Number(input.limit)) || 10, 1), MAX_ARTICLES);
        const found = (await articles())
          .map((record) => ({ record, score: matchScore(record.heading, record.text, terms) }))
          .filter(({ score }) => score > 0)
          .toSorted((a, b) => b.score - a.score);
        return result({
          total: found.length,
          articles: found.slice(0, limit).map(({ record }) => ({
            title: record.title,
            summary: record.summary,
            url: new URL(record.url, location.origin).toString(),
            publishedAt: record.publishedAt,
            locations: record.locations,
          })),
        });
      },
    },
    {
      name: "search_travel_content",
      description:
        "検証済みの旅行事実（交通、費用、飲食など）を、出典の種類と確認日つきで検索します。",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", minLength: 1, maxLength: 200, description: "検索語" },
          provenance: { type: "string", enum: PROVENANCES },
        },
        required: ["query"],
        additionalProperties: false,
      },
      annotations: reads,
      execute: async (input) =>
        result(
          searchKnowledgeCatalog(await catalog(), {
            query: text(input.query),
            provenance: oneOf(PROVENANCES, input.provenance),
          }),
        ),
    },
    {
      name: "get_firsthand_experiences",
      description: "筆者が実際に体験し、本人確認済みの旅行情報だけを取得します。",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", maxLength: 200, description: "任意の絞り込み語" },
          kind: { type: "string", enum: FACT_KINDS },
        },
        additionalProperties: false,
      },
      annotations: reads,
      execute: async (input) =>
        result(
          searchKnowledgeCatalog(await catalog(), {
            query: text(input.query),
            kind: oneOf(FACT_KINDS, input.kind),
            provenance: "firsthand",
          }),
        ),
    },
    {
      name: "open_diary_page",
      description:
        "search_articles などで得た、ともきちの旅行日記のページを今のタブで開きます。他のサイトは開けません。",
      inputSchema: {
        type: "object",
        properties: { url: { type: "string", maxLength: 500 } },
        required: ["url"],
        additionalProperties: false,
      },
      annotations: moves,
      execute: async (input) => {
        const target = URL.parse(text(input.url) ?? "", location.origin);
        if (!target || target.origin !== location.origin)
          return failure("このサイトのURLを指定してください。");
        location.assign(target);
        return result({ opened: target.toString() });
      },
    },
  ];
  if (articleId === undefined) return everywhere;

  return [
    ...everywhere,
    {
      name: "get_current_page_context",
      description: "現在表示中の旅行記事の要点と、検証済みの構造化事実を取得します。",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      annotations: reads,
      execute: async () =>
        result({
          title: document.title,
          url: location.origin + location.pathname,
          knowledge: getArticleKnowledgeFromCatalog(await catalog(), articleId),
        }),
    },
    {
      name: "show_article_section",
      description: "現在の記事内にある見出しを探し、その場所へ移動します。",
      inputSchema: {
        type: "object",
        properties: { heading: { type: "string", minLength: 1, description: "表示したい見出し" } },
        required: ["heading"],
        additionalProperties: false,
      },
      annotations: moves,
      execute: async (input) => {
        const heading = (text(input.heading) ?? "").trim().toLocaleLowerCase("ja");
        if (heading === "") return failure("heading を指定してください。");
        const node = [...document.querySelectorAll<HTMLElement>("h2, h3")].find((item) =>
          (item.textContent ?? "").toLocaleLowerCase("ja").includes(heading),
        );
        node?.scrollIntoView({ behavior: "smooth", block: "start" });
        return result({ found: Boolean(node), heading: node?.textContent ?? null });
      },
    },
  ];
}

/** Registers the page's tools where the browser supports WebMCP. */
export function registerWebMcpTools(articleId?: string): void {
  const context = document.modelContext ?? navigator.modelContext;
  if (!context?.registerTool) return;
  const controller = new AbortController();
  for (const tool of createWebMcpTools(articleId)) {
    const guarded: WebMcpTool = {
      ...tool,
      execute: (input) =>
        tool.execute(input ?? {}).catch(() => failure("旅行日記の情報を取得できませんでした。")),
    };
    // One rejected tool must not take the page or the other tools with it.
    try {
      void Promise.resolve(context.registerTool(guarded, { signal: controller.signal })).catch(
        () => undefined,
      );
    } catch {
      continue;
    }
  }
  // A page kept in the back/forward cache comes back with its tools.
  globalThis.addEventListener("pagehide", (event) => {
    if (!event.persisted) controller.abort();
  });
}
