import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // The MCP Worker imports a page that only its build creates.
    alias: [
      {
        find: /^.*\/ui-dist\/index\.html$/,
        replacement: new URL("./apps/mcp-server/src/__tests__/ui-dist-stub.ts", import.meta.url)
          .pathname,
      },
    ],
    include: ["{packages,apps,infrastructure,scripts}/**/*.test.ts"],
    exclude: ["**/node_modules/**", "**/dist/**"],
    reporters: process.env.CI_JSON ? ["json"] : ["dot"],
    passWithNoTests: true,
    server: { deps: { inline: ["@cloudflare/workers-oauth-provider"] } },
  },
});
