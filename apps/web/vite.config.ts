import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  // Teaches Vite to understand JSX/TSX and enables fast refresh while editing.
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      // Any request starting with /api is forwarded to our Express server.
      "/api": {
        target: "http://localhost:4000",
        changeOrigin: true,
        // "/api/health" becomes "/health" before reaching Express,
        // because our API routes don't have the /api prefix.
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
    },
  },
});
