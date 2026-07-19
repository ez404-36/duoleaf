import { describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { FileEntry } from "@/types/sftp";
import type { PanelSource } from "@/types/panel";
import type { LoadChildren } from "./useFileTree";
import { useFileTree } from "./useFileTree";

const local: PanelSource = { kind: "local" };

function file(name: string, kind: FileEntry["kind"] = "file"): FileEntry {
  return {
    name,
    kind,
    size: 0,
    uid: null,
    gid: null,
    permissions: null,
    atime: null,
    mtime: null,
    birthtime: null,
  };
}

function makeLoader(map: Readonly<Record<string, readonly FileEntry[]>>): LoadChildren {
  return vi.fn((path: string) => Promise.resolve([...(map[path] ?? [])]));
}

describe("useFileTree", () => {
  it("узлы изначально свёрнуты", () => {
    const { result } = renderHook(() => useFileTree(local, "/home", makeLoader({})));
    expect(result.current.isExpanded("/home/dir")).toBe(false);
    expect(result.current.nodeState("/home/dir")).toBeUndefined();
  });

  it("разворачивание грузит детей лениво", async () => {
    const load = makeLoader({ "/home/dir": [file("child.txt")] });
    const { result } = renderHook(() => useFileTree(local, "/home", load));
    act(() => result.current.toggle("/home/dir"));
    expect(result.current.isExpanded("/home/dir")).toBe(true);
    await waitFor(() =>
      expect(result.current.nodeState("/home/dir")?.children).toHaveLength(1),
    );
    expect(load).toHaveBeenCalledWith("/home/dir");
  });

  it("повторное разворачивание не перезагружает детей", async () => {
    const load = makeLoader({ "/home/dir": [file("child.txt")] });
    const { result } = renderHook(() => useFileTree(local, "/home", load));
    act(() => result.current.toggle("/home/dir"));
    await waitFor(() =>
      expect(result.current.nodeState("/home/dir")?.children).toHaveLength(1),
    );
    act(() => result.current.toggle("/home/dir")); // свернуть
    act(() => result.current.toggle("/home/dir")); // снова развернуть
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("ошибка загрузки сохраняется в состоянии узла", async () => {
    const load: LoadChildren = vi.fn(() => Promise.reject(new Error("denied")));
    const { result } = renderHook(() => useFileTree(local, "/home", load));
    act(() => result.current.toggle("/home/dir"));
    await waitFor(() => expect(result.current.nodeState("/home/dir")?.error).toBe("denied"));
    expect(result.current.nodeState("/home/dir")?.loading).toBe(false);
  });

  it("сброс состояния при смене корня", async () => {
    const load = makeLoader({ "/home/dir": [file("child.txt")] });
    const { result, rerender } = renderHook(
      ({ root }: { root: string }) => useFileTree(local, root, load),
      { initialProps: { root: "/home" } },
    );
    act(() => result.current.toggle("/home/dir"));
    await waitFor(() =>
      expect(result.current.nodeState("/home/dir")?.children).toHaveLength(1),
    );
    rerender({ root: "/other" });
    expect(result.current.isExpanded("/home/dir")).toBe(false);
    expect(result.current.nodeState("/home/dir")).toBeUndefined();
  });
});
