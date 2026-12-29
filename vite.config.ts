import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";

// One id per build: baked into the client (__BUILD_ID__) and served at /version.json.
const BUILD_ID = process.env.VITE_BUILD_ID || new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);

function versionJson(): Plugin {
  const body = JSON.stringify({ build_id: BUILD_ID });
  return {
    name: "version-json",
    configureServer(server) {
      server.middlewares.use("/version.json", (_req, res) => {
        res.setHeader("Content-Type", "application/json");
        res.setHeader("Cache-Control", "no-store");
        res.end(body);
      });
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "version.json", source: body });
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  server: {
    host: "::",
    port: 8080,
  },
  define: {
    __BUILD_ID__: JSON.stringify(BUILD_ID),
  },
  plugins: [react(), versionJson(), mode === "development" && componentTagger()].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
    dedupe: ["react", "react-dom", "react/jsx-runtime", "@tanstack/react-query"],
  },
  build: {
    // Split core vendors for long-term caching while keeping heavy on-demand libraries
    // (maps, PDF engines, charts, animation) out of the initial entry payload.
    rollupOptions: {
      output: {
        manualChunks(id) {
          // Keep tiny Rollup/Vite runtime helpers in the core react vendor chunk so
          // entry never pulls in a heavy lazy chunk (like charts or jspdf) just for a helper.
          if (id.includes("commonjsHelpers") || id.includes("vite/preload-helper")) {
            return "vendor-react";
          }
          if (!id.includes("node_modules")) return;
          if (
            id.includes("/node_modules/react/") ||
            id.includes("/node_modules/react-dom/") ||
            id.includes("/node_modules/scheduler/") ||
            id.includes("/node_modules/react-router/") ||
            id.includes("/node_modules/react-router-dom/") ||
            id.includes("/node_modules/@remix-run/router/") ||
            id.includes("/node_modules/clsx/") ||
            id.includes("/node_modules/tailwind-merge/") ||
            id.includes("/node_modules/class-variance-authority/")
          ) {
            return "vendor-react";
          }
          if (id.includes("/node_modules/@supabase/")) return "vendor-supabase";
          if (id.includes("/node_modules/@tanstack/")) return "vendor-query";
          if (id.includes("/node_modules/@radix-ui/")) return "vendor-radix";
          if (id.includes("/node_modules/mapbox-gl/") || id.includes("/node_modules/@mapbox/")) return "vendor-mapbox";
          if (id.includes("/node_modules/@vis.gl/") || id.includes("/node_modules/@googlemaps/")) return "vendor-gmaps";
          if (id.includes("/node_modules/pdfjs-dist/")) return "vendor-pdfjs";
          if (id.includes("/node_modules/pdf-lib/") || id.includes("/node_modules/@pdf-lib/")) return "vendor-pdflib";
          if (
            id.includes("/node_modules/jspdf/") ||
            id.includes("/node_modules/html2canvas/") ||
            id.includes("/node_modules/canvg/")
          ) {
            return "vendor-jspdf";
          }
          if (
            id.includes("/node_modules/recharts/") ||
            id.includes("/node_modules/d3-") ||
            id.includes("/node_modules/victory-vendor/") ||
            id.includes("/node_modules/react-smooth/")
          ) {
            return "vendor-charts";
          }
          if (
            id.includes("/node_modules/framer-motion/") ||
            id.includes("/node_modules/motion-dom/") ||
            id.includes("/node_modules/motion-utils/")
          ) {
            return "vendor-motion";
          }
        },
      },
    },
  },
  optimizeDeps: {
    include: ["react", "react-dom", "@tanstack/react-query"],
  },
}));
