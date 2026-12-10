import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: `http://127.0.0.1:${process.env.VITE_API_PORT ?? "3023"}`,
        changeOrigin: true,
      },
      "/uploads": {
        target: `http://127.0.0.1:${process.env.VITE_API_PORT ?? "3023"}`,
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: "dist",
  },
});
