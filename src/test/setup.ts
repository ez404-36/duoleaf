import "@testing-library/jest-dom/vitest";
import { afterEach, vi } from "vitest";
import { cleanup } from "@testing-library/react";

// Глобальный мок Tauri IPC: в jsdom нативного backend нет. По умолчанию
// команды возвращают безопасные пустые значения; тесты переопределяют по месту.
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn((cmd: string) =>
    Promise.resolve(
      cmd === "ssh_list_hosts" || cmd === "bookmarks_list" || cmd === "history_list"
        ? []
        : undefined,
    ),
  ),
}));

// Событийный API Tauri: по умолчанию listen возвращает no-op unlisten.
// Тесты сервиса поиска переопределяют мок для эмуляции событий.
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(() => Promise.resolve(() => {})),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

// Плагины автообновления не должны обращаться к Tauri IPC в jsdom. Тесты
// фичи переопределяют эти модули локально; UI-тесты получают безопасные no-op.
vi.mock(import("@tauri-apps/plugin-updater"), async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    check: vi.fn(() => Promise.resolve(null)),
  };
});
vi.mock("@tauri-apps/plugin-process", () => ({
  relaunch: vi.fn(() => Promise.resolve()),
}));
vi.mock("@tauri-apps/api/app", () => ({
  getVersion: vi.fn(() => Promise.resolve("0.1.0")),
}));
