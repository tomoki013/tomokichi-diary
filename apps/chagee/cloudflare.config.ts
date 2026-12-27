import { bindings, defineConfig } from "cf/config";

// A separate Worker from the travel blog (tomokichi-diary-*). It shares no
// binding with them and stores nothing: content and photos ship with the build.
// The entrypoint is the Astro adapter's, which it fills in itself.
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
    },
  },
});
