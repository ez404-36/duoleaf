import { defineConfig } from "vite";
import type { ServerOptions } from "vite";
import react from "@vitejs/plugin-react";
import svgr from "vite-plugin-svgr";
import { fileURLToPath, URL } from "node:url";

const host = process.env.TAURI_DEV_HOST;

const server: ServerOptions = {
  port: 1540,
  strictPort: true,
  host: host ?? false,
  watch: {
    ignored: ["**/src-tauri/**"],
  },
};

if (host) {
  server.hmr = { protocol: "ws", host, port: 1541 };
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), svgr()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  // ── Быстрый старт webview в dev-режиме (см. docs/issues/долгий-старт-…) ──
  // Корневая причина «белого экрана 20–60 с» — холодный парсинг ~1 МБ
  // не-минифицированного ESM в WebKitGTK на Linux. Vite-сервер тут ни при
  // чём (`curl http://localhost:1540/...` → 200 мс); узкое место — сам
  // парсинг. Два рычага помогают:
  //   (1) `optimizeDeps.include` — esbuild-препроцесс для тяжёлых deps
  //       выполняется ДО первого запроса webview; без него части графа
  //       грузятся из node_modules напрямую, и их парсинг ложится на
  //       WebKitGTK в рантайме.
  //   (2) `build.rollupOptions.output.manualChunks` — разбивает единый
  //       1 МБ `react-dom_client` на 2–3 чанка: webview парсит их
  //       параллельно и общий холодный парсинг заметно короче. Применяется
  //       и к dev-серверу (Vite использует rollup для оптимизации deps).
  optimizeDeps: {
    include: [
      "react",
      "react-dom",
      "react-dom/client",
      "@tauri-apps/api/core",
      "@tauri-apps/api/event",
      "@tauri-apps/plugin-clipboard-manager",
    ],
  },
  build: {
    // Sourcemap off в dev не нужен: исходники читаются напрямую по
    // абсолютным путям, sourcemap только раздувает prebundle.
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          react: ["react", "react-dom", "react-dom/client"],
          tauri: ["@tauri-apps/api/core", "@tauri-apps/api/event"],
        },
      },
    },
  },
  // Tauri expects a fixed port, fail if that port is not available
  clearScreen: false,
  server,
});
