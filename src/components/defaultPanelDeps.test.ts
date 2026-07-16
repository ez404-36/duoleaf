import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import type { FileEntry } from "@/types/sftp";
import type { PanelSource } from "@/types/panel";
import { makeDefaultPanelDeps } from "./defaultPanelDeps";

const invokeMock = vi.mocked(invoke);
const local: PanelSource = { kind: "local" };

function file(name: string, kind: FileEntry["kind"] = "file"): FileEntry {
  return { name, kind, size: 1, uid: null, gid: null, permissions: null, atime: null, mtime: null };
}

beforeEach(() => {
  invokeMock.mockReset();
});

describe("makeDefaultPanelDeps", () => {
  it("loadDir делегирует в fs_local_list", async () => {
    invokeMock.mockResolvedValueOnce([file("a")]);
    const deps = makeDefaultPanelDeps();
    await expect(deps.loadDir(local, "/home")).resolves.toHaveLength(1);
    expect(invokeMock).toHaveBeenCalledWith("fs_local_list", { path: "/home" });
  });

  it("viewFile для local вызывает fs_local_view", async () => {
    invokeMock.mockResolvedValueOnce({ kind: "text", text: "x" });
    const deps = makeDefaultPanelDeps();
    await expect(deps.viewFile(local, "/f")).resolves.toEqual({ kind: "text", text: "x" });
  });

  it("viewFile для remote отклоняется", async () => {
    const deps = makeDefaultPanelDeps();
    await expect(deps.viewFile({ kind: "remote", alias: "web" }, "/f")).rejects.toThrow(
      "подключается позже",
    );
  });

  it("makeDir делегирует", async () => {
    invokeMock.mockResolvedValueOnce(undefined);
    const deps = makeDefaultPanelDeps();
    await deps.makeDir(local, "/d");
    expect(invokeMock).toHaveBeenCalledWith("fs_local_mkdir", { path: "/d" });
  });

  it("deletePath делегирует", async () => {
    invokeMock.mockResolvedValueOnce(undefined);
    const deps = makeDefaultPanelDeps();
    await deps.deletePath(local, "/f", false);
    expect(invokeMock).toHaveBeenCalledWith("fs_local_delete", { path: "/f" });
  });

  it("copyEntries файла вызывает fs_copy_entry", async () => {
    invokeMock.mockResolvedValueOnce(undefined);
    const deps = makeDefaultPanelDeps();
    await deps.copyEntries(local, local, "/from", "/to", [file("a.txt")], false);
    expect(invokeMock).toHaveBeenCalledWith("fs_copy_entry", {
      from: { kind: "local", path: "/from/a.txt" },
      to: { kind: "local", path: "/to/a.txt" },
      moveEntry: false,
    });
  });

  it("copyEntries директории создаёт приёмник и копирует файлы верхнего уровня", async () => {
    // mkdir приёмника → list содержимого → copy каждого файла
    invokeMock
      .mockResolvedValueOnce(undefined) // fs_local_mkdir
      .mockResolvedValueOnce([file("inner.txt"), file("subdir", "directory")]) // fs_local_list
      .mockResolvedValueOnce(undefined); // fs_copy_entry для inner.txt
    const deps = makeDefaultPanelDeps();
    await deps.copyEntries(local, local, "/from", "/to", [file("d", "directory")], false);

    expect(invokeMock).toHaveBeenCalledWith("fs_local_mkdir", { path: "/to/d" });
    expect(invokeMock).toHaveBeenCalledWith("fs_local_list", { path: "/from/d" });
    // Копируется только файл верхнего уровня (не поддиректория).
    expect(invokeMock).toHaveBeenCalledWith("fs_copy_entry", {
      from: { kind: "local", path: "/from/d/inner.txt" },
      to: { kind: "local", path: "/to/d/inner.txt" },
      moveEntry: false,
    });
  });

  it("promptName и confirm используют globalThis", async () => {
    const deps = makeDefaultPanelDeps();
    vi.stubGlobal("prompt", vi.fn(() => "имя"));
    vi.stubGlobal("confirm", vi.fn(() => true));
    await expect(deps.promptName("title")).resolves.toBe("имя");
    await expect(deps.confirm("msg")).resolves.toBe(true);
    vi.unstubAllGlobals();
  });

  it("setAttrs делегирует", async () => {
    invokeMock.mockResolvedValueOnce(undefined);
    const deps = makeDefaultPanelDeps();
    await deps.setAttrs(local, "/f", { mode: 0o644 });
    expect(invokeMock).toHaveBeenCalledWith("fs_local_set_attrs", {
      path: "/f",
      change: { mode: 0o644 },
    });
  });

  it("readLink делегирует", async () => {
    invokeMock.mockResolvedValueOnce("/target");
    const deps = makeDefaultPanelDeps();
    await expect(deps.readLink(local, "/link")).resolves.toBe("/target");
    expect(invokeMock).toHaveBeenCalledWith("fs_local_read_link", { path: "/link" });
  });

  it("promptName=null и confirm=false при отсутствии диалогов", async () => {
    const deps = makeDefaultPanelDeps();
    vi.stubGlobal("prompt", undefined);
    vi.stubGlobal("confirm", undefined);
    await expect(deps.promptName("title")).resolves.toBeNull();
    await expect(deps.confirm("msg")).resolves.toBe(false);
    vi.unstubAllGlobals();
  });
});
