import { beforeEach, describe, expect, it, vi } from "vitest";

const { openPath } = vi.hoisted(() => ({ openPath: vi.fn(() => Promise.resolve()) }));

vi.mock("@tauri-apps/plugin-opener", () => ({ openPath }));

import { openFileWithDefaultApp } from "./opener";

describe("openFileWithDefaultApp", () => {
  beforeEach(() => {
    openPath.mockClear();
  });

  it("передаёт локальный путь плагину opener без указания приложения", async () => {
    await expect(openFileWithDefaultApp("/tmp/report.pdf")).resolves.toBeUndefined();
    expect(openPath).toHaveBeenCalledWith("/tmp/report.pdf");
  });
});
