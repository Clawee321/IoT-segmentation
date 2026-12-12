/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

// Budowanie do jednego pliku app/index.html: skrypt i style trafiają do HTML, więc aplikacja działa
// po otwarciu pliku z dysku, bez serwera.
function singleFile(): Plugin {
  return {
    name: "single-file",
    enforce: "post",
    generateBundle(_, bundle) {
      const html = Object.values(bundle).find((f) => f.type === "asset" && f.fileName.endsWith(".html"));
      if (!html || html.type !== "asset") return;
      let source = String(html.source);
      for (const [name, file] of Object.entries(bundle)) {
        if (file.type === "chunk") {
          const code = file.code.replaceAll("</script", "<\\/script");
          source = source.replace(new RegExp(`<script[^>]*src="[^"]*${name}"[^>]*></script>`), () => `<script type="module">${code}</script>`);
          delete bundle[name];
        } else if (name.endsWith(".css")) {
          source = source.replace(new RegExp(`<link[^>]*href="[^"]*${name}"[^>]*>`), () => `<style>${String(file.source)}</style>`);
          delete bundle[name];
        }
      }
      html.source = source;
    },
  };
}

export default defineConfig({
  plugins: [react(), singleFile()],
  base: "./",
  build: { outDir: "app", emptyOutDir: true, cssCodeSplit: false, modulePreload: false, assetsInlineLimit: Infinity },
  server: { host: "127.0.0.1" },
  test: { environment: "node", include: ["tests/**/*.test.ts"] },
});
