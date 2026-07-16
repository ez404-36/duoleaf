import { describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { FileEntry } from "@/types/sftp";
import type { PanelSource } from "@/types/panel";
import type { LoadDir } from "./usePanel";
import { usePanel } from "./usePanel";

const local: PanelSource = { kind: "local" };

function file(name: string, kind: FileEntry["kind"] = "file"): FileEntry {
  return { name, kind, size: 0, uid: null, gid: null, permissions: null, atime: null, mtime: null };
}

function makeLoader(map: Readonly<Record<string, readonly FileEntry[]>>): LoadDir {
  return vi.fn((_source: PanelSource, path: string) => {
    const entries: readonly FileEntry[] = map[path] ?? [];
    return Promise.resolve([...entries]);
  });
}

describe("usePanel", () => {
  it("загружает начальную директорию", async () => {
    const load = makeLoader({ "/home": [file("a"), file("dir", "directory")] });
    const { result } = renderHook(() => usePanel(local, "/home", load));
    await waitFor(() => expect(result.current.entries).toHaveLength(2));
    expect(result.current.path).toBe("/home");
  });

  it("сортирует директории выше файлов", async () => {
    const load = makeLoader({ "/home": [file("z.txt"), file("a-dir", "directory")] });
    const { result } = renderHook(() => usePanel(local, "/home", load));
    await waitFor(() => expect(result.current.sortedEntries).toHaveLength(2));
    expect(result.current.sortedEntries[0]!.name).toBe("a-dir");
  });

  it("навигация внутрь директории", async () => {
    const load = makeLoader({
      "/home": [file("sub", "directory")],
      "/home/sub": [file("inner")],
    });
    const { result } = renderHook(() => usePanel(local, "/home", load));
    await waitFor(() => expect(result.current.entries).toHaveLength(1));
    await act(async () => {
      await result.current.navigateInto(file("sub", "directory"));
    });
    expect(result.current.path).toBe("/home/sub");
    expect(result.current.entries[0]!.name).toBe("inner");
  });

  it("навигация внутрь файла игнорируется", async () => {
    const load = makeLoader({ "/home": [file("a")] });
    const { result } = renderHook(() => usePanel(local, "/home", load));
    await waitFor(() => expect(result.current.entries).toHaveLength(1));
    await act(async () => {
      await result.current.navigateInto(file("a"));
    });
    expect(result.current.path).toBe("/home");
  });

  it("навигация вверх", async () => {
    const load = makeLoader({
      "/home/user": [file("a")],
      "/home": [file("user", "directory")],
    });
    const { result } = renderHook(() => usePanel(local, "/home/user", load));
    await waitFor(() => expect(result.current.path).toBe("/home/user"));
    await act(async () => {
      await result.current.navigateUp();
    });
    expect(result.current.path).toBe("/home");
  });

  it("навигация по произвольному пути (navigateTo)", async () => {
    const load = makeLoader({
      "/home": [file("a")],
      "/var/log": [file("syslog")],
    });
    const { result } = renderHook(() => usePanel(local, "/home", load));
    await waitFor(() => expect(result.current.path).toBe("/home"));
    await act(async () => {
      await result.current.navigateTo("/var/log");
    });
    expect(result.current.path).toBe("/var/log");
    expect(result.current.entries.map((e) => e.name)).toEqual(["syslog"]);
  });

  it("навигация вверх из корня — no-op", async () => {
    const load = makeLoader({ "/": [file("etc", "directory")] });
    const { result } = renderHook(() => usePanel(local, "/", load));
    await waitFor(() => expect(result.current.path).toBe("/"));
    await act(async () => {
      await result.current.navigateUp();
    });
    expect(result.current.path).toBe("/");
  });

  it("обрабатывает ошибку загрузки", async () => {
    const load: LoadDir = vi.fn(() => Promise.reject(new Error("нет доступа")));
    const { result } = renderHook(() => usePanel(local, "/home", load));
    await waitFor(() => expect(result.current.error).toBe("нет доступа"));
    expect(result.current.entries).toEqual([]);
  });

  it("ошибка не-Error приводится к строке", async () => {
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
    const load: LoadDir = vi.fn(() => Promise.reject("строковый сбой"));
    const { result } = renderHook(() => usePanel(local, "/home", load));
    await waitFor(() => expect(result.current.error).toBe("строковый сбой"));
  });

  it("сортировка переключается", async () => {
    const load = makeLoader({ "/home": [file("a"), file("b")] });
    const { result } = renderHook(() => usePanel(local, "/home", load));
    await waitFor(() => expect(result.current.entries).toHaveLength(2));
    act(() => result.current.setSort("size"));
    expect(result.current.sort).toEqual({ key: "size", dir: "asc" });
    act(() => result.current.setSort("size"));
    expect(result.current.sort).toEqual({ key: "size", dir: "desc" });
  });

  it("выделение переключается и очищается", async () => {
    const load = makeLoader({ "/home": [file("a"), file("b")] });
    const { result } = renderHook(() => usePanel(local, "/home", load));
    await waitFor(() => expect(result.current.entries).toHaveLength(2));
    act(() => result.current.toggleSelected("a"));
    expect(result.current.selected.has("a")).toBe(true);
    expect(result.current.selectedEntries().map((e) => e.name)).toEqual(["a"]);
    act(() => result.current.toggleSelected("a"));
    expect(result.current.selected.has("a")).toBe(false);
    act(() => result.current.toggleSelected("b"));
    act(() => result.current.clearSelection());
    expect(result.current.selected.size).toBe(0);
  });

  it("курсор устанавливается", async () => {
    const load = makeLoader({ "/home": [file("a")] });
    const { result } = renderHook(() => usePanel(local, "/home", load));
    await waitFor(() => expect(result.current.entries).toHaveLength(1));
    act(() => result.current.setCursor("a"));
    expect(result.current.cursor).toBe("a");
  });

  it("reload перезагружает текущий путь", async () => {
    const load = makeLoader({ "/home": [file("a")] });
    const { result } = renderHook(() => usePanel(local, "/home", load));
    await waitFor(() => expect(result.current.entries).toHaveLength(1));
    await act(async () => {
      await result.current.reload();
    });
    expect(load).toHaveBeenCalledTimes(2);
  });
});
