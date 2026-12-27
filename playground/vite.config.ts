import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { handler } from "./server/handler.ts";

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));

export default defineConfig({
  root: path("."),
  // The handler writes every document; Vite must not answer with a page of
  // its own.
  appType: "custom",
  // There is no HTML for Vite to start from. Without this it meets Turbo only
  // when the first page asks, and may reload that page.
  optimizeDeps: { entries: ["client/*.ts"] },
  server: {
    host: "127.0.0.1",
    port: 4610,
    // The browser test expects this port, so fail rather than move.
    strictPort: true,
    fs: { allow: [".."] },
  },
  // The client imports the package by name, as an application would, and gets
  // the source: a change in src shows without a build.
  resolve: { alias: { "turbo-virtual": path("../src/index.ts") } },
  plugins: [
    {
      name: "playground-server",
      configureServer(server) {
        server.middlewares.use(handler);
      },
    },
  ],
});
