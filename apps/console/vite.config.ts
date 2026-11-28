import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/** `pnpm dev`: the console on 4310, passing `/api`, the door (`/mcp`) and the unsubscribe links (`/u`) to the api on 4311. */
export default defineConfig({
  plugins: [tanstackRouter({ target: "react", autoCodeSplitting: true }), react(), tailwindcss()],
  server: {
    port: 4310,
    strictPort: true,
    host: "127.0.0.1",
    proxy: {
      "/api": "http://127.0.0.1:4311",
      "/mcp": "http://127.0.0.1:4311",
      "^/u/": "http://127.0.0.1:4311",
    },
  },
});
