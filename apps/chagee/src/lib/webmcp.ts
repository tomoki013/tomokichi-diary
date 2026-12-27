interface ToolResult {
  content: { type: "text"; text: string }[];
  structuredContent?: unknown;
  isError?: boolean;
}
interface Tool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: { readOnlyHint: boolean; untrustedContentHint: boolean; consequentialHint: boolean };
  execute(input: Record<string, unknown>): Promise<ToolResult>;
}
export interface ModelContext {
  registerTool(tool: Tool, options: { signal: AbortSignal }): void | Promise<void>;
}

const result = (value: unknown): ToolResult => ({
  content: [{ type: "text", text: JSON.stringify(value) }],
  structuredContent: value,
});
const failure = (text: string): ToolResult => ({
  content: [{ type: "text", text }],
  isError: true,
});
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const reads = { readOnlyHint: true, untrustedContentHint: false, consequentialHint: false };

const TOOLS: readonly Tool[] = [
  {
    name: "search_chagee_guide",
    description:
      "非公式のCHAGEE日本語ガイドから、メニュー・店舗・最新情報・体験レポートを検索します。空白で区切った語はすべて含むものに絞ります。最新情報の verification は official（公式発表）/ reported（報道）/ unverified（未確認）です。",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          minLength: 1,
          maxLength: 50,
          description: "メニュー名、茶葉、都市名など。日本語・中国語・英語",
        },
      },
      required: ["query"],
      additionalProperties: false,
    },
    annotations: reads,
    execute: async (input) => {
      const query = text(input.query);
      if (query === "") return failure("query を指定してください。");
      const response = await fetch(`/search.json?q=${encodeURIComponent(query)}`, {
        credentials: "omit",
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) return failure("ガイドを検索できませんでした。");
      return result(await response.json());
    },
  },
  {
    name: "open_chagee_guide_page",
    description:
      "search_chagee_guide などで得た、このガイドのページを今のタブで開きます。他のサイトは開けません。",
    inputSchema: {
      type: "object",
      properties: { url: { type: "string", minLength: 1, maxLength: 500 } },
      required: ["url"],
      additionalProperties: false,
    },
    annotations: { ...reads, readOnlyHint: false },
    execute: async (input) => {
      const url = text(input.url);
      const target = url === "" ? null : URL.parse(url, location.origin);
      if (!target || target.origin !== location.origin)
        return failure("このサイトのURLを指定してください。");
      location.assign(target);
      return result({ opened: target.href });
    },
  },
];

/** Offers the guide's public search to an AI agent in the reader's browser. */
export function registerWebMcpTools(context: ModelContext): void {
  const lifecycle = new AbortController();
  for (const tool of TOOLS) {
    const guarded: Tool = {
      ...tool,
      execute: (input) =>
        tool.execute(input ?? {}).catch(() => failure("ガイドの情報を取得できませんでした。")),
    };
    // One rejected tool must not take the page or the other tool with it.
    try {
      void Promise.resolve(context.registerTool(guarded, { signal: lifecycle.signal })).catch(
        () => undefined,
      );
    } catch {
      continue;
    }
  }
  // A page kept in the back/forward cache comes back with its tools.
  addEventListener("pagehide", (event) => {
    if (!event.persisted) lifecycle.abort();
  });
}
