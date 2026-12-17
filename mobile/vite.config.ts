// Packs the game's screens (site/src) with the app's own files into dist/, which Capacitor copies into the iPhone app.
// The screens are the site's, unchanged: the three Next.js modules they import are answered by the app's stand-ins, and
// React comes from here alone, so there is one copy of it.
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { THEME_SCRIPT } from "../site/src/game/theme";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  plugins: [
    react(),
    // the player's light or dark choice, on the page before it is first drawn, as the site's layout does it
    { name: "theme-script", transformIndexHtml: (html) => html.replace("<!-- theme-script -->", `<script>${THEME_SCRIPT}</script>`) },
  ],
  resolve: {
    alias: {
      "@": here("../site/src"),
      "next/link": here("./src/stand-ins/link.tsx"),
      "next/navigation": here("./src/stand-ins/navigation.ts"),
    },
    dedupe: ["react", "react-dom"],
  },
  build: { target: "safari16" },
  test: { include: ["test/**/*.test.ts"], environment: "node" },
});
