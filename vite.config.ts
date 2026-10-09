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
  // WebKitGTK кэширует dev-ответы Vite с `no-cache`; на повторном запуске он
  // проходит по сотням записей дискового кэша по ~250 мс, из-за чего окно
  // остаётся белым 30–60 с. `no-store` сохраняет локальный HTTP-кэш пустым:
  // Vite на localhost отвечает за миллисекунды, поэтому кэш тут не нужен.
  headers: {
    "Cache-Control": "no-store",
  },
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
  // Корневая причина «белого экрана 20–60 с» — холодный парсинг ~1.2 МБ
  // не-минифицированного ESM в WebKitGTK на Linux. Vite-сервер тут ни при
  // чём (`curl http://localhost:1540/...` → 200 мс); узкое место — сам
  // парсинг. Поэтому главный рычаг — минификация dev-prebundle: без неё
  // `react-dom/client` отдаётся как ~1 МБ development-кода, с ней — примерно
  // в 6–8 раз меньше. `include` дополнительно гарантирует, что тяжёлые
  // зависимости обработаны до первого запроса webview.
  optimizeDeps: {
    include: [
      "react",
      "react-dom",
      "react-dom/client",
      "@tauri-apps/api/core",
      "@tauri-apps/api/event",
      "@tauri-apps/plugin-clipboard-manager",
    ],
    esbuildOptions: {
      minify: true,
      keepNames: true,
      sourcemap: true,
    },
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
