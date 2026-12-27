import { bindings, defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "tomokichi-diary-mcp",
    compatibilityDate: "2026-08-01",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "src/index.ts",
    workersDev: false,
    // The operator hosts are behind Cloudflare Access, one application each
    // (src/hosts.ts, docs/OPERATOR_MCP.md). Never add one without its application.
    domains: [
      "mcp.tomokichidiary.com",
      "operator.tomokichidiary.com",
      "operator-reports.tomokichidiary.com",
      "operator-read.tomokichidiary.com",
    ],
    observability: { enabled: true },
    env: {
      // The anonymous /mcp only, per address. Chat services share addresses
      // between their users, so this stops floods, not ordinary use.
      PUBLIC_MCP_LIMITER: bindings.rateLimit({
        namespace: "3005",
        simple: { limit: 120, period: 60 },
      }),
      // Verifies the Access token of an operator host (apps/api/src/index.ts).
      OPERATOR_IDENTITY: bindings.worker({
        worker: "tomokichi-diary-api",
        exportName: "OperatorIdentity",
        props: { caller: "tomokichi-diary-mcp" },
      }),
      // The remote operator's door to /v1/admin/*: a named entrypoint with no
      // public URL, so this Worker never holds the admin token. The API checks
      // `caller` (apps/api/src/operator.ts).
      OPERATOR_API: bindings.worker({
        worker: "tomokichi-diary-api",
        exportName: "AdminOperator",
        props: { caller: "tomokichi-diary-mcp" },
      }),
      SITE_ORIGIN: bindings.text("https://tomokichidiary.com"),
    },
  },
});
