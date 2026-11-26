import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import type { Bookmark } from "@/types/bookmarks";
import { addBookmark, listBookmarks, removeBookmark } from "./bookmarks";

const invokeMock = vi.mocked(invoke);

const bookmark: Bookmark = { id: "1", name: "home", kind: "local", path: "/home" };

beforeEach(() => {
  invokeMock.mockReset();
});

describe("listBookmarks", () => {
  it("возвращает валидные закладки", async () => {
    invokeMock.mockResolvedValueOnce([bookmark]);
    await expect(listBookmarks()).resolves.toEqual([bookmark]);
    expect(invokeMock).toHaveBeenCalledWith("bookmarks_list");
  });

  it("бросает при неожиданном формате (не массив)", async () => {
    invokeMock.mockResolvedValueOnce("oops");
    await expect(listBookmarks()).rejects.toThrow("неожиданного формата");
  });

  it("бросает при невалидном элементе", async () => {
    invokeMock.mockResolvedValueOnce([{ id: 1 }]);
    await expect(listBookmarks()).rejects.toThrow("неожиданного формата");
  });
});

describe("addBookmark", () => {
  it("передаёт цель и имя, возвращает id", async () => {
    invokeMock.mockResolvedValueOnce("bm-1");
    await expect(
      addBookmark({ kind: "local", path: "/home" }, "Домашняя"),
    ).resolves.toBe("bm-1");
    expect(invokeMock).toHaveBeenCalledWith("bookmarks_add", {
      target: { kind: "local", path: "/home" },
      name: "Домашняя",
      entryKind: "directory",
    });
  });

  it("передаёт name=null, если имя не задано", async () => {
    invokeMock.mockResolvedValueOnce("bm-2");
    await addBookmark({ kind: "remote", alias: "web", path: "/srv" });
    expect(invokeMock).toHaveBeenCalledWith("bookmarks_add", {
      target: { kind: "remote", alias: "web", path: "/srv" },
      name: null,
      entryKind: "directory",
    });
  });

  it("бросает при неожиданном формате результата", async () => {
    invokeMock.mockResolvedValueOnce(42);
    await expect(addBookmark({ kind: "local", path: "/x" })).rejects.toThrow(
      "неожиданного формата",
    );
  });

  it("передаёт тип файла для избранного на файл", async () => {
    invokeMock.mockResolvedValueOnce("bm-3");
    await addBookmark({ kind: "local", path: "/home/notes.txt" }, undefined, "file");
    expect(invokeMock).toHaveBeenCalledWith("bookmarks_add", {
      target: { kind: "local", path: "/home/notes.txt" },
      name: null,
      entryKind: "file",
    });
  });
});

describe("removeBookmark", () => {
  it("передаёт id и возвращает true", async () => {
    invokeMock.mockResolvedValueOnce(true);
    await expect(removeBookmark("bm-1")).resolves.toBe(true);
    expect(invokeMock).toHaveBeenCalledWith("bookmarks_remove", { id: "bm-1" });
  });

  it("возвращает false, если backend вернул не-true", async () => {
    invokeMock.mockResolvedValueOnce(false);
    await expect(removeBookmark("ghost")).resolves.toBe(false);
    invokeMock.mockResolvedValueOnce(undefined);
    await expect(removeBookmark("ghost")).resolves.toBe(false);
  });
});
