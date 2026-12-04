import { defineConfig } from "vite";
import { fileURLToPath, URL } from "node:url";
import { resolve } from "node:path";

const pages = ["index", "tasks", "strict", "api"];

export default defineConfig(({ mode }) => {
  const isProduction = mode === "production";

  return {
    resolve: {
      alias: {
        "@": fileURLToPath(new URL("./src", import.meta.url)),
      },
    },
    server: {
      port: 3000,
      proxy: {
        "/api": {
          target: "https://jsonplaceholder.typicode.com",
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api/, ""),
        },
      },
    },
    preview: {
      port: 4173,
    },
    build: {
      outDir: "dist",
      emptyOutDir: true,
      sourcemap: !isProduction,
      minify: isProduction ? "esbuild" : false,
      rollupOptions: {
        input: Object.fromEntries(
          pages.map((name) => [name, resolve(import.meta.dirname, `${name}.html`)]),
        ),
        output: {
          entryFileNames: isProduction ? "assets/[name]-[hash].js" : "assets/[name].js",
          chunkFileNames: isProduction ? "assets/[name]-[hash].js" : "assets/[name].js",
          assetFileNames: isProduction ? "assets/[name]-[hash][extname]" : "assets/[name][extname]",
        },
      },
    },
  };
});
