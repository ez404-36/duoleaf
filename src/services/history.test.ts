import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import type { HistoryEntry } from "@/types/history";
import { listHistory, pushHistory } from "./history";

const invokeMock = vi.mocked(invoke);

const entry: HistoryEntry = { kind: "local", path: "/home", visitedAt: 1 };

beforeEach(() => {
  invokeMock.mockReset();
});

describe("listHistory", () => {
  it("возвращает валидные записи", async () => {
    invokeMock.mockResolvedValueOnce([entry]);
    await expect(listHistory()).resolves.toEqual([entry]);
    expect(invokeMock).toHaveBeenCalledWith("history_list");
  });

  it("бросает при неожиданном формате (не массив)", async () => {
    invokeMock.mockResolvedValueOnce("oops");
    await expect(listHistory()).rejects.toThrow("неожиданного формата");
  });

  it("бросает при невалидном элементе", async () => {
    invokeMock.mockResolvedValueOnce([{ kind: "local" }]);
    await expect(listHistory()).rejects.toThrow("неожиданного формата");
  });
});

describe("pushHistory", () => {
  it("передаёт local-цель", async () => {
    invokeMock.mockResolvedValueOnce(undefined);
    await pushHistory({ kind: "local", path: "/home" });
    expect(invokeMock).toHaveBeenCalledWith("history_push", {
      target: { kind: "local", path: "/home" },
    });
  });

  it("передаёт remote-цель с alias", async () => {
    invokeMock.mockResolvedValueOnce(undefined);
    await pushHistory({ kind: "remote", alias: "web", path: "/srv" });
    expect(invokeMock).toHaveBeenCalledWith("history_push", {
      target: { kind: "remote", alias: "web", path: "/srv" },
    });
  });
});
