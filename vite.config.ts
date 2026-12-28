import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import { VitePWA } from "vite-plugin-pwa";
import path from "path";
import { componentTagger } from "lovable-tagger";
import { NAVIGATION_FALLBACK_DENYLIST } from "./src/lib/navigation-fallback";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: "::",
    port: 8080,
    hmr: {
      overlay: false,
    },
  },
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["favicon.svg", "apple-touch-icon.png", "pwa-192x192.png", "pwa-512x512.png"],
      manifest: {
        name: "PNCL — Empowering People, Securing Futures",
        short_name: "PNCL",
        description:
          "PNCL empowers insurance agents with top carriers, free training, cutting-edge tools, and a people-first culture.",
        theme_color: "#161616",
        background_color: "#161616",
        display: "standalone",
        orientation: "portrait",
        scope: "/",
        start_url: "/",
        icons: [
          {
            src: "pwa-192x192.png",
            sizes: "192x192",
            type: "image/png",
          },
          {
            src: "pwa-512x512.png",
            sizes: "512x512",
            type: "image/png",
          },
          {
            src: "pwa-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [...NAVIGATION_FALLBACK_DENYLIST],
        // Main bundle includes pdf.js and admin UI; default 2 MiB precache limit is too small.
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        // The zipcodes-us dataset (~6 MB, lazy-loaded) is fetched on demand, not precached.
        globIgnores: ["**/zip-county-data-*.js", "ffmpeg/**"],
        globPatterns: [
          "**/*.{js,mjs,css,html,ico,svg,woff2}",
          "pwa-*.png",
          "apple-touch-icon.png",
          "favicon-32x32.png",
        ],
      },
    }),
    mode === "development" && componentTagger(),
  ].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
    dedupe: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime", "@tanstack/react-query", "@tanstack/query-core"],
  },
  optimizeDeps: {
    include: [
      "pdfjs-dist/legacy/build/pdf.mjs",
      "pdfjs-dist/legacy/web/pdf_viewer.mjs",
    ],
  },
  build: {
    rollupOptions: {
      input: { index: path.resolve(__dirname, "index.html"), guest: path.resolve(__dirname, "guest.html") },
      output: {
        manualChunks(id: string) {
          if (id.includes("zipcodes-us")) {
            return "zip-county-data";
          }
        },
      },
    },
  },
}));
