// @ts-check
import { fileURLToPath } from "node:url";
import { defineConfig } from "astro/config";
import { SITE_URL } from "../site.ts";

// Static pages with their CSS inlined. The only scripts are small enhancements
// (copy buttons, the docs section marker, clips); every
// page reads fine without them.
export default defineConfig({
  site: SITE_URL,
  output: "static",
  trailingSlash: "always",
  build: { format: "directory", inlineStylesheets: "always", assets: "_astro" },
  // Posts that moved. Each old address becomes a page that sends the reader on.
  redirects: {
    "/blog/": "/docs/design/app/",
    "/blog/how-stephen-is-built/": "/docs/design/app/",
    "/blog/how-pivot-is-built/": "/docs/design/app/",
  },
  prefetch: false,
  devToolbar: { enabled: false },
  compressHTML: true,
  // assetsInlineLimit 0: the content security policy allows script files, not inline scripts.
  vite: {
    build: { assetsInlineLimit: 0 },
    server: {
      fs: {
        allow: [".", "../video/web"].map((dir) => fileURLToPath(new URL(dir, import.meta.url))),
      },
    },
    plugins: [{
      name: "docs-media-dev",
      configureServer(server) {
        // Astro applies the page slash rule to [file].ts in dev. Keep the
        // public URLs identical to the static files emitted by the build.
        server.middlewares.use((req, _res, next) => {
          if (req.url) {
            req.url = req.url.replace(/^(\/docs\/images\/[^/?]+\.(?:webp|svg|mp4))(?=\?|$)/, "$1/");
          }
          next();
        });
      },
    }],
  },
});
