import { bindings, defineConfig } from "cf/config";

// A separate Worker from the travel blog (tomokichi-diary-*). It shares no
// binding with them: its own D1 database and R2 bucket. The entrypoint is the
// Astro adapter's, which it fills in itself.
export default defineConfig({
  worker: {
    name: "chagee-guide",
    compatibilityDate: "2026-08-01",
    compatibilityFlags: ["nodejs_compat"],
    workersDev: false,
    observability: { enabled: true },
    domains: ["chagee.tomokichidiary.com"],
    env: {
      ASSETS: bindings.assets(),
      PUBLIC_SITE_URL: bindings.text("https://chagee.tomokichidiary.com"),
      // The travel blog the column list links to. Links only — nothing is fetched.
      BLOG_URL: bindings.text("https://tomokichidiary.com"),
      TURNSTILE_SITE_KEY: bindings.text(""),
      TURNSTILE_EXPECTED_HOSTNAME: bindings.text("chagee.tomokichidiary.com"),
      // Migrations live in `migrations/`; `db:migrate` passes that directory.
      DB: bindings.d1({ name: "chagee-guide", id: "7701e919-d2a6-4a58-9fd3-281dc7f789d9" }),
      MEDIA: bindings.r2({ name: "chagee-guide-media" }),
    },
  },
});
