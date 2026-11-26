import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import type { RecentFileEntry } from "@/types/recentFiles";
import { listRecentFiles, pushRecentFile } from "./recentFiles";

const invokeMock = vi.mocked(invoke);

const entry: RecentFileEntry = { kind: "local", path: "/home/x.txt", action: "opened", accessedAt: 1 };

beforeEach(() => {
  invokeMock.mockReset();
});

describe("listRecentFiles", () => {
  it("возвращает валидные записи", async () => {
    invokeMock.mockResolvedValueOnce([entry]);
    await expect(listRecentFiles()).resolves.toEqual([entry]);
    expect(invokeMock).toHaveBeenCalledWith("recent_files_list");
  });

  it("бросает при неожиданном формате (не массив)", async () => {
    invokeMock.mockResolvedValueOnce("oops");
    await expect(listRecentFiles()).rejects.toThrow("неожиданного формата");
  });

  it("принимает действия deleted и moved", async () => {
    invokeMock.mockResolvedValueOnce([
      { kind: "local", path: "/gone", action: "deleted", accessedAt: 1 },
      { kind: "remote", alias: "web", path: "/moved", action: "moved", accessedAt: 2 },
    ]);
    await expect(listRecentFiles()).resolves.toHaveLength(2);
  });

  it("бросает при невалидном действии", async () => {
    invokeMock.mockResolvedValueOnce([{ kind: "local", path: "/x", action: "renamed", accessedAt: 1 }]);
    await expect(listRecentFiles()).rejects.toThrow("неожиданного формата");
  });

  it("бросает при невалидном элементе", async () => {
    invokeMock.mockResolvedValueOnce([{ kind: "local" }]);
    await expect(listRecentFiles()).rejects.toThrow("неожиданного формата");
  });
});

describe("pushRecentFile", () => {
  it("передаёт local-цель с действием opened", async () => {
    invokeMock.mockResolvedValueOnce(undefined);
    await pushRecentFile({ kind: "local", path: "/home/x.txt" }, "opened");
    expect(invokeMock).toHaveBeenCalledWith("recent_files_push", {
      target: { kind: "local", path: "/home/x.txt" },
      action: "opened",
    });
  });

  it("передаёт remote-цель с действием edited", async () => {
    invokeMock.mockResolvedValueOnce(undefined);
    await pushRecentFile({ kind: "remote", alias: "web", path: "/srv/cfg" }, "edited");
    expect(invokeMock).toHaveBeenCalledWith("recent_files_push", {
      target: { kind: "remote", alias: "web", path: "/srv/cfg" },
      action: "edited",
    });
  });

  it("передаёт действия deleted и moved", async () => {
    invokeMock.mockResolvedValue(undefined);
    await pushRecentFile({ kind: "local", path: "/gone" }, "deleted");
    await pushRecentFile({ kind: "remote", alias: "web", path: "/new/path" }, "moved");
    expect(invokeMock).toHaveBeenNthCalledWith(1, "recent_files_push", {
      target: { kind: "local", path: "/gone" },
      action: "deleted",
    });
    expect(invokeMock).toHaveBeenNthCalledWith(2, "recent_files_push", {
      target: { kind: "remote", alias: "web", path: "/new/path" },
      action: "moved",
    });
  });
});
