import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  define: {
    "process.env.FENGARICONF": "undefined",
    "process.versions.node": "undefined",
  },
  server: {
    host: "0.0.0.0",
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8787",
        changeOrigin: true,
        headers: { origin: "http://localhost:5173" },
      },
      "/ws": {
        target: "ws://127.0.0.1:8787",
        changeOrigin: true,
        ws: true,
      },
    },
  },
});
