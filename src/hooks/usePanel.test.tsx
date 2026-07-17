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

  it("selectOnly заменяет выделение единственной записью", async () => {
    const load = makeLoader({ "/home": [file("a"), file("b"), file("c")] });
    const { result } = renderHook(() => usePanel(local, "/home", load));
    await waitFor(() => expect(result.current.entries).toHaveLength(3));
    act(() => result.current.toggleSelected("a"));
    act(() => result.current.toggleSelected("b"));
    expect(result.current.selected.size).toBe(2);
    act(() => result.current.selectOnly("c"));
    expect([...result.current.selected]).toEqual(["c"]);
  });

  it("selectRange выделяет диапазон от якоря (selectOnly/toggleSelected)", async () => {
    const load = makeLoader({
      "/home": [file("a"), file("b"), file("c"), file("d"), file("e")],
    });
    const { result } = renderHook(() => usePanel(local, "/home", load));
    await waitFor(() => expect(result.current.entries).toHaveLength(5));
    act(() => result.current.selectOnly("b"));
    act(() => result.current.selectRange("d", false));
    expect([...result.current.selected].sort()).toEqual(["b", "c", "d"]);
  });

  it("selectRange работает в обратном порядке (якорь после цели)", async () => {
    const load = makeLoader({
      "/home": [file("a"), file("b"), file("c"), file("d")],
    });
    const { result } = renderHook(() => usePanel(local, "/home", load));
    await waitFor(() => expect(result.current.entries).toHaveLength(4));
    act(() => result.current.selectOnly("d"));
    act(() => result.current.selectRange("b", false));
    expect([...result.current.selected].sort()).toEqual(["b", "c", "d"]);
  });

  it("selectRange без предшествующего якоря вырождается в одну запись", async () => {
    const load = makeLoader({ "/home": [file("a"), file("b"), file("c")] });
    const { result } = renderHook(() => usePanel(local, "/home", load));
    await waitFor(() => expect(result.current.entries).toHaveLength(3));
    act(() => result.current.selectRange("b", false));
    expect([...result.current.selected]).toEqual(["b"]);
  });

  it("selectRange с additive=true объединяет диапазон с текущим выделением", async () => {
    const load = makeLoader({
      "/home": [file("a"), file("b"), file("c"), file("d"), file("e")],
    });
    const { result } = renderHook(() => usePanel(local, "/home", load));
    await waitFor(() => expect(result.current.entries).toHaveLength(5));
    act(() => result.current.toggleSelected("a"));
    act(() => result.current.selectRange("c", true));
    expect([...result.current.selected].sort()).toEqual(["a", "b", "c"]);
    // Повторный selectRange от того же якоря (a) к другой цели заменяет
    // диапазон, но additive сохраняет исходное "a" внутри нового диапазона.
    act(() => result.current.selectRange("e", true));
    expect([...result.current.selected].sort()).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("selectAll выделяет все записи текущей директории", async () => {
    const load = makeLoader({ "/home": [file("z"), file("a", "directory")] });
    const { result } = renderHook(() => usePanel(local, "/home", load));
    await waitFor(() => expect(result.current.entries).toHaveLength(2));
    act(() => result.current.selectAll());
    expect(result.current.selected.size).toBe(2);
    expect(result.current.selected.has("z")).toBe(true);
    expect(result.current.selected.has("a")).toBe(true);
  });

  it("selectAll на пустой директории — no-op (пустой Set)", async () => {
    const load = makeLoader({ "/home": [] });
    const { result } = renderHook(() => usePanel(local, "/home", load));
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => result.current.selectAll());
    expect(result.current.selected.size).toBe(0);
  });

  it("навигация в директорию сбрасывает якорь диапазона", async () => {
    const load = makeLoader({
      "/home": [file("sub", "directory"), file("a")],
      "/home/sub": [file("x"), file("y")],
    });
    const { result } = renderHook(() => usePanel(local, "/home", load));
    await waitFor(() => expect(result.current.entries).toHaveLength(2));
    act(() => result.current.selectOnly("a"));
    await act(async () => {
      await result.current.navigateInto(file("sub", "directory"));
    });
    await waitFor(() => expect(result.current.entries).toHaveLength(2));
    // Якорь сброшен новой директорией — selectRange без предварительного
    // selectOnly/toggleSelected вырождается в одну запись.
    act(() => result.current.selectRange("y", false));
    expect([...result.current.selected]).toEqual(["y"]);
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
