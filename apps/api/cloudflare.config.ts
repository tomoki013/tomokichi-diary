import { bindings, defineConfig, exports } from "cf/config";

export default defineConfig({
  worker: {
    name: "tomokichi-diary-api",
    compatibilityDate: "2026-08-01",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "src/index.ts",
    // No workers.dev URL: it would sit outside Cloudflare Access and outside the
    // custom domain, which is exactly the door this is meant to close.
    workersDev: false,
    observability: { enabled: true },
    // The public face of the API. Admin traffic arrives instead through the admin
    // Worker's service binding, behind Cloudflare Access.
    domains: ["api.tomokichidiary.com"],
    // Audit retention runs in GitHub Actions to stay within the account's
    // Workers Free cron trigger limit.
    // ADMIN_TOKEN is a secret: `cf workers secrets update ADMIN_TOKEN --worker tomokichi-diary-api --type secret_text`.
    // It is never committed, and a missing value closes the admin API.
    // An alarm, not a cron trigger: it runs only while a contact is waiting.
    exports: { ContactRetry: exports.durableObject({ storage: "sqlite" }) },
    env: {
      // Where the contact form redirects back to after a submission.
      PUBLIC_SITE_URL: bindings.text("https://tomokichidiary.com"),
      // The Access application in front of admin.tomokichidiary.com. Neither value
      // is secret — both appear in the login redirect — but both must match
      // exactly or every identity token is rejected.
      ACCESS_TEAM_DOMAIN: bindings.text("tomoki-ttttt.cloudflareaccess.com"),
      ACCESS_AUD: bindings.text("edce2137d11aa91a88cb2ee68c87365a53ee0a8026b5694fccce977e02b8e02e"),
      MCP_CONSENT_ACCESS_AUD: bindings.text(process.env.MCP_CONSENT_ACCESS_AUD ?? ""),
      // Tomokichi Analytics (BigQuery) as the analytics backend. Empty keeps the D1
      // implementation; the Access service token is the pair of secrets
      // ANALYTICS_ACCESS_CLIENT_ID / ANALYTICS_ACCESS_CLIENT_SECRET.
      ANALYTICS_BACKEND_URL: bindings.text(process.env.ANALYTICS_BACKEND_URL ?? ""),
      PUBLIC_MEDIA_URL: bindings.text("https://media.tomokichidiary.com"),
      PUBLIC_IMAGE_URL: bindings.text("https://api.tomokichidiary.com/v1/images"),
      MEDIA_UPLOADS_PAUSED: bindings.text(process.env.MEDIA_UPLOADS_PAUSED ?? "0"),
      TURNSTILE_EXPECTED_HOSTNAME: bindings.text("tomokichidiary.com,www.tomokichidiary.com"),
      // Admin calls are same-origin through the admin Worker, so CORS is only for
      // local development against a deployed API.
      ALLOWED_ORIGINS: bindings.text(
        "https://tomokichidiary.com,https://www.tomokichidiary.com,https://tomokichi-diary-web.tomoki-ttttt.workers.dev,http://localhost:4321,http://127.0.0.1:4321,http://localhost:5173",
      ),
      // Migrations live in the repository's `migrations/`; `pnpm db:migrate`
      // passes that directory to `cf d1 migrations apply`.
      DB: bindings.d1({ name: "tomokichi-diary", id: "b799453b-ada9-454e-81dc-26999c2c29db" }),
      MCP_CONNECTIONS: bindings.worker({
        worker: "tomokichi-diary-mcp",
        exportName: "OperatorConnections",
        props: { caller: "tomokichi-diary-api" },
      }),
      MEDIA: bindings.r2({ name: "tomokichi-diary-media" }),
      // Notices to the owner go through the shared notification hub, which
      // records and delivers them (service `tomokichi-diary-api`).
      NOTIFICATION_HUB: bindings.worker({
        worker: "tomokichi-notification",
        exportName: "EventPublisher",
        props: { publisher: "tomokichi-diary-api" },
      }),
      CONTACT_RETRY: bindings.durableObject({
        worker: "tomokichi-diary-api",
        exportName: "ContactRetry",
      }),
      // Every message is filed on the shared inquiry platform
      // (github.com/tomoki013/inquiry-platform, SDK pinned in package.json)
      // through its `Intake` entrypoint: submit only, no reads. `props` is what
      // the platform checks — this Worker may file for `tomokichi-diary` and
      // nothing else, and the slug must match INQUIRY_PROJECT_SLUG in
      // src/inquiry.ts. The project must be registered on the platform, or every
      // submission is refused.
      INQUIRY: bindings.worker({
        worker: "tomokichi-admin-core",
        exportName: "Intake",
        props: {
          caller: "tomokichi-diary-api",
          projects: ["tomokichi-diary"],
          allowUnassigned: false,
        },
      }),
      // The admin's お問い合わせ screen works this site's tickets through the
      // platform's `ProjectOperator` entrypoint: the same props rule, so this
      // Worker operates `tomokichi-diary` and sees nothing of any other project.
      // Nothing is set up on the platform's API gateway (admin.tmkch.io) or its
      // Access app; who may use the screen is this site's own admin gate.
      INQUIRY_OPERATOR: bindings.worker({
        worker: "tomokichi-admin-core",
        exportName: "ProjectOperator",
        // allowReplyOverrides: the admin may choose a reply's To, Cc and subject
        // (inquiry-platform v0.14.0+). Every inquiry operation is admin-only.
        props: {
          caller: "tomokichi-diary-api",
          projects: ["tomokichi-diary"],
          allowReplyOverrides: true,
        },
      }),
      // One submission per sender (salted IP hash) per minute. Turnstile already
      // keeps bots out; this is what stops one person pressing send in a loop.
      // The namespace is account-wide: tomokichi-studio uses the 2000s.
      CONTACT_RATE_LIMITER: bindings.rateLimit({
        namespace: "3001",
        simple: { limit: 1, period: 60 },
      }),
      // Likes take a visitor id the browser makes up, so a script can mint a new
      // one per request. This caps one sender (salted IP hash) at 30 presses a
      // minute across articles and photos: far more than a reader, far less
      // than a loop.
      LIKE_RATE_LIMITER: bindings.rateLimit({
        namespace: "3002",
        simple: { limit: 30, period: 60 },
      }),
      // Keep the probe separate from the existing likes limiter.
      STATUS_PROBE_RATE_LIMITER: bindings.rateLimit({
        namespace: "3003",
        simple: { limit: 6, period: 60 },
      }),
      ANALYTICS_RATE_LIMITER: bindings.rateLimit({
        namespace: "3004",
        simple: { limit: 30, period: 60 },
      }),
    },
  },
});
