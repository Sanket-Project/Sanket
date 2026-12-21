import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  base: process.env.VITE_BASE_PATH || "/",
  envPrefix: process.env.ADMIN_WALK ? "__SANKET_WALK_NO_ENV__" : "VITE_",
  plugins: [react()],
  resolve: {
    alias: { "@": path.resolve(__dirname, "./src") },
  },
  server: {
    port: 5173,
    proxy: {
      "/ws": {
        target: process.env.VITE_PROXY_TARGET || "http://127.0.0.1:8000",
        ws: true,
      },
      "/api": {
        target: process.env.VITE_PROXY_TARGET || "http://127.0.0.1:8000",
        changeOrigin: true,
      },
    },
  },
  preview: {
    proxy: {
      "/ws": {
        target: process.env.VITE_PROXY_TARGET || "http://127.0.0.1:8000",
        ws: true,
      },
      "/api": {
        target: process.env.VITE_PROXY_TARGET || "http://127.0.0.1:8000",
        changeOrigin: true,
      },
    },
  },
  build: {
    // Never expose source maps in production — they reveal full TypeScript source to end users
    sourcemap: false,
    outDir: "dist",
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (/node_modules[\\/](?:@firebase|firebase)[\\/]/.test(id)) return "firebase";
          if (/node_modules[\\/](?:react|react-dom|scheduler|react-router)[\\/]/.test(id)) return "react";
          if (/node_modules[\\/]@tanstack[\\/]/.test(id)) return "queries";
        },
        chunkFileNames: "assets/[name]-[hash].js",
        entryFileNames: "assets/[name]-[hash].js",
        assetFileNames: "assets/[name]-[hash].[ext]",
      },
    },
  },
});
