import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
    plugins: [react(), tailwindcss()],

    resolve: {
        alias: {
            // "@/lib/http" means "<this folder>/src/lib/http"
            "@": fileURLToPath(new URL("./src", import.meta.url)),
        },
    },

    server: {
        port: 5173,
        proxy: {
            // Browser calls /api/..., Vite forwards to Express and removes the /api prefix.
            "/api": {
                target: "http://localhost:4000",
                changeOrigin: true,
                ws: true, // also forward WebSocket upgrades (/api/ws -> /ws)
                rewrite: (path) => path.replace(/^\/api/, ""),
            },
        },
    },

    test: {
        environment: "jsdom",
        setupFiles: ["./src/test/setup.ts"],
        css: false,
    },
});
