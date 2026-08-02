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
