// @ts-check
import { defineConfig } from "astro/config";
import cloudflare from "@astrojs/cloudflare";

// The CHAGEE guide is a separate site from the travel blog: its own Worker
// and no imports from @tomokichi/* packages. Pages are rendered on request
// because the lists filter by query; the data is `content/*.json`.
export default defineConfig({
  site: process.env.PUBLIC_SITE_URL ?? "https://chagee.tomokichidiary.com",
  output: "server",
  trailingSlash: "never",
  adapter: cloudflare({
    // No Cloudflare Images binding: photos are pre-sized WebP in public/media.
    imageService: "passthrough",
  }),
  // Nothing on the site needs a server-side session.
  session: false,
  devToolbar: { enabled: false },
  security: { checkOrigin: true },
});
