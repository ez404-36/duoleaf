import { describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { FileEntry } from "@/types/sftp";
import type { PanelSource } from "@/types/panel";
import type { LoadChildren } from "./useFileTree";
import { FsError } from "@/types/fsError";
import { useFileTree } from "./useFileTree";

const local: PanelSource = { kind: "local" };
/**
 * Стабильная пустая ссылка на массив записей текущей директории — как
 * `panel.entries` в реальном приложении (`useState`-хранимый массив, не
 * пересоздаётся на каждый рендер). Инлайновый литерал `[]` в теле колбэка
 * `renderHook` пересоздавался бы на КАЖДЫЙ внутренний ре-рендер (эффекты хука
 * триггерят setState → ре-рендер → колбэк вызывается заново), что зациклило
 * бы эффект авторазворачивания (зависит от ссылки `currentEntries`).
 */
const NO_ENTRIES: readonly FileEntry[] = [];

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

function makeLoader(map: Readonly<Record<string, readonly FileEntry[]>>) {
  return vi.fn((path: string) => Promise.resolve([...(map[path] ?? [])])) satisfies LoadChildren;
}

describe("useFileTree", () => {
  it("rootPath — корень ФС, вычисленный от currentPath", async () => {
    const load = makeLoader({});
    const { result } = renderHook(() => useFileTree(local, "/home/egor", load, NO_ENTRIES, true));
    expect(result.current.rootPath).toBe("/");
    // Хук на монтировании асинхронно догружает корень (эффект авторазворачивания
    // цепочки предков) — дожидаемся оседания микрозадачи, иначе setState
    // сработал бы вне act() уже после завершения теста.
    await act(() => Promise.resolve());
  });

  it("enabled=false не выполняет сетевые загрузки (панель не в режиме tree)", async () => {
    const load = makeLoader({ "/": [file("home", "directory")] });
    const { result } = renderHook(() => useFileTree(local, "/home/egor", load, NO_ENTRIES, false));
    expect(result.current.isExpanded("/home")).toBe(false);
    expect(result.current.nodeState("/")).toBeUndefined();
    await act(() => Promise.resolve());
    expect(load).not.toHaveBeenCalled();
  });

  it("при монтировании авторазворачивает цепочку предков currentPath", async () => {
    const load = makeLoader({ "/": [file("home", "directory")] });
    const entries = [file("dir", "directory")];
    const { result } = renderHook(() => useFileTree(local, "/home/egor", load, entries, true));
    expect(result.current.isExpanded("/home")).toBe(true);
    expect(result.current.isExpanded("/home/egor")).toBe(true);
    await waitFor(() => expect(result.current.nodeState("/")?.children).toHaveLength(1));
    expect(load).toHaveBeenCalledWith("/");
  });

  it("узел текущей директории подсевается из currentEntries без loadChildren", async () => {
    const load = makeLoader({});
    const entries = [file("dir", "directory"), file("a.txt")];
    const { result } = renderHook(() => useFileTree(local, "/home", load, entries, true));
    expect(result.current.nodeState("/home")?.children).toEqual(entries);
    expect(load).not.toHaveBeenCalledWith("/home");
    await act(() => Promise.resolve()); // корень "/" догружается асинхронно
  });

  it("сторонние узлы изначально свёрнуты", async () => {
    const load = makeLoader({});
    const { result } = renderHook(() => useFileTree(local, "/home", load, NO_ENTRIES, true));
    expect(result.current.isExpanded("/home/dir")).toBe(false);
    expect(result.current.nodeState("/home/dir")).toBeUndefined();
    await act(() => Promise.resolve()); // корень "/" догружается асинхронно
  });

  it("разворачивание грузит детей лениво", async () => {
    const load = makeLoader({ "/home/dir": [file("child.txt")] });
    const { result } = renderHook(() => useFileTree(local, "/home", load, NO_ENTRIES, true));
    act(() => result.current.toggle("/home/dir"));
    expect(result.current.isExpanded("/home/dir")).toBe(true);
    await waitFor(() =>
      expect(result.current.nodeState("/home/dir")?.children).toHaveLength(1),
    );
    expect(load).toHaveBeenCalledWith("/home/dir");
  });

  it("повторное разворачивание не перезагружает детей", async () => {
    const load = makeLoader({ "/home/dir": [file("child.txt")] });
    const { result } = renderHook(() => useFileTree(local, "/home", load, NO_ENTRIES, true));
    act(() => result.current.toggle("/home/dir"));
    await waitFor(() =>
      expect(result.current.nodeState("/home/dir")?.children).toHaveLength(1),
    );
    act(() => result.current.toggle("/home/dir")); // свернуть
    act(() => result.current.toggle("/home/dir")); // снова развернуть
    // Помимо явного toggle("/home/dir") хук на монтировании также один раз
    // догружает корень ФС (эффект авторазворачивания цепочки предков —
    // "/home" не корень, поэтому "/" догружается лениво). Значимая проверка
    // здесь — что "/home/dir" запрашивался РОВНО один раз (не 3, как было бы
    // при перезагрузке на каждом toggle).
    expect(load.mock.calls.filter(([p]) => p === "/home/dir")).toHaveLength(1);
  });

  it("ошибка загрузки сохраняется в состоянии узла", async () => {
    const load: LoadChildren = vi.fn(() => Promise.reject(new Error("denied")));
    const { result } = renderHook(() => useFileTree(local, "/home", load, NO_ENTRIES, true));
    act(() => result.current.toggle("/home/dir"));
    await waitFor(() =>
      expect(result.current.nodeState("/home/dir")?.error?.message).toBe("denied"),
    );
    expect(result.current.nodeState("/home/dir")?.loading).toBe(false);
    // Обычная Error не несёт кода ФС — категория `other`.
    expect(result.current.nodeState("/home/dir")?.error?.code).toBe("other");
  });

  it("код ошибки ФС сохраняется в состоянии узла (для перевода в UI)", async () => {
    // Регрессия бага: разворачивание /root показывало «ошибка ввода-вывода:
    // Отказано в доступе (os error 13)» вместо переводимого «Нет доступа».
    const load: LoadChildren = vi.fn(() =>
      Promise.reject(new FsError("permissionDenied", "ошибка ввода-вывода: … (os error 13)")),
    );
    const { result } = renderHook(() => useFileTree(local, "/home", load, NO_ENTRIES, true));
    act(() => result.current.toggle("/home/root"));
    await waitFor(() =>
      expect(result.current.nodeState("/home/root")?.error?.code).toBe("permissionDenied"),
    );
    // Технические детали не теряются.
    expect(result.current.nodeState("/home/root")?.error?.message).toContain("os error 13");
  });

  it("навигация внутри того же корня НЕ схлопывает уже развёрнутые ветви", async () => {
    const load = makeLoader({ "/other": [file("child.txt")] });
    const { result, rerender } = renderHook<
      ReturnType<typeof useFileTree>,
      { path: string; entries: readonly FileEntry[] }
    >(({ path, entries }) => useFileTree(local, path, load, entries, true), {
      initialProps: { path: "/home", entries: NO_ENTRIES },
    });
    act(() => result.current.toggle("/other"));
    await waitFor(() => expect(result.current.nodeState("/other")?.children).toHaveLength(1));
    rerender({ path: "/home/dir", entries: NO_ENTRIES });
    expect(result.current.isExpanded("/other")).toBe(true);
    expect(result.current.nodeState("/other")?.children).toHaveLength(1);
  });

  it("сброс состояния при смене корня ФС (другой диск/хост)", async () => {
    const load = makeLoader({ "/home/dir": [file("child.txt")] });
    const { result, rerender } = renderHook<ReturnType<typeof useFileTree>, { path: string }>(
      ({ path }) => useFileTree(local, path, load, NO_ENTRIES, true),
      { initialProps: { path: "/home" } },
    );
    act(() => result.current.toggle("/home/dir"));
    await waitFor(() =>
      expect(result.current.nodeState("/home/dir")?.children).toHaveLength(1),
    );
    rerender({ path: "D:\\Data" });
    expect(result.current.rootPath).toBe("D:\\");
    expect(result.current.isExpanded("/home/dir")).toBe(false);
    expect(result.current.nodeState("/home/dir")).toBeUndefined();
    await act(() => Promise.resolve()); // новый корень "D:\" догружается асинхронно
  });

  it("сброс состояния при смене источника панели (local → remote)", async () => {
    const load = makeLoader({ "/home/dir": [file("child.txt")] });
    const remote: PanelSource = { kind: "remote", alias: "web" };
    const { result, rerender } = renderHook<
      ReturnType<typeof useFileTree>,
      { source: PanelSource }
    >(({ source }) => useFileTree(source, "/home", load, NO_ENTRIES, true), {
      initialProps: { source: local },
    });
    act(() => result.current.toggle("/home/dir"));
    await waitFor(() =>
      expect(result.current.nodeState("/home/dir")?.children).toHaveLength(1),
    );
    rerender({ source: remote });
    expect(result.current.isExpanded("/home/dir")).toBe(false);
    expect(result.current.nodeState("/home/dir")).toBeUndefined();
    await act(() => Promise.resolve()); // новый корень для remote-источника догружается асинхронно
  });
});

describe("useFileTree — Windows drive-letter пути", () => {
  it("rootPath — корень диска (D:\\), цепочка предков от D:\\ до текущей директории", async () => {
    const load = makeLoader({ "D:\\": [file("Data", "directory")] });
    const entries = [file("Projects", "directory")];
    const { result } = renderHook(() =>
      useFileTree(local, "D:\\Data\\Projects", load, entries, true),
    );
    expect(result.current.rootPath).toBe("D:\\");
    expect(result.current.isExpanded("D:\\Data")).toBe(true);
    expect(result.current.isExpanded("D:\\Data\\Projects")).toBe(true);
    await waitFor(() => expect(result.current.nodeState("D:\\")?.children).toHaveLength(1));
    expect(load).toHaveBeenCalledWith("D:\\");
    // Узел текущей директории подсеян напрямую, без похода через loadChildren.
    expect(result.current.nodeState("D:\\Data\\Projects")?.children).toEqual(entries);
    expect(load).not.toHaveBeenCalledWith("D:\\Data\\Projects");
  });

  it("узлы дальше по дереву грузятся лениво по абсолютному Windows-пути", async () => {
    // currentPath === "C:\Users" (не сам корень) — корень "C:\" догружается
    // через loadChildren (ancestorChain непустой), а "C:\Users" (сама текущая
    // директория) подсевается напрямую из currentEntries. Дальнейшее
    // разворачивание её ребёнка ("egor") грузит следующий уровень лениво.
    const load = makeLoader({
      "C:\\": [file("Users", "directory")],
      "C:\\Users\\egor": [file("Documents", "directory")],
    });
    const currentEntries = [file("egor", "directory")];
    const { result } = renderHook(() =>
      useFileTree(local, "C:\\Users", load, currentEntries, true),
    );
    await waitFor(() => expect(result.current.nodeState("C:\\")?.children).toHaveLength(1));
    expect(load).toHaveBeenCalledWith("C:\\");
    act(() => result.current.toggle("C:\\Users\\egor"));
    await waitFor(() =>
      expect(result.current.nodeState("C:\\Users\\egor")?.children).toHaveLength(1),
    );
    expect(load).toHaveBeenCalledWith("C:\\Users\\egor");
  });

  it("нормализует НЕканоническую форму currentPath ('C:' без хвостового \\) к каноническому rootPath", async () => {
    const load = makeLoader({});
    const { result } = renderHook(() => useFileTree(local, "C:", load, NO_ENTRIES, true));
    // rootPath должен быть в канонической форме "C:\", а не сыром "C:" —
    // иначе панель на "C:" и панель на "C:\Users" считались бы разными
    // деревьями (см. регрессионный тест pathRoot в fsPath.test.ts).
    expect(result.current.rootPath).toBe("C:\\");
    await act(() => Promise.resolve());
  });
});

describe("useFileTree — Windows UNC (сетевые) пути", () => {
  it("rootPath — корень шары (\\\\server\\share), цепочка предков от шары до текущей директории", async () => {
    const load = makeLoader({ "\\\\server\\share": [file("dir", "directory")] });
    const entries = [file("file.txt")];
    const { result } = renderHook(() =>
      useFileTree(local, "\\\\server\\share\\dir", load, entries, true),
    );
    expect(result.current.rootPath).toBe("\\\\server\\share");
    expect(result.current.isExpanded("\\\\server\\share\\dir")).toBe(true);
    await waitFor(() =>
      expect(result.current.nodeState("\\\\server\\share")?.children).toHaveLength(1),
    );
    expect(load).toHaveBeenCalledWith("\\\\server\\share");
    expect(result.current.nodeState("\\\\server\\share\\dir")?.children).toEqual(entries);
  });

  it("разворачивание вложенного узла на сетевом пути грузит детей лениво", async () => {
    // currentPath — не сам корень шары, а поддиректория внутри неё: корень
    // догружается через loadChildren, а "2024" (текущая директория) подсевается
    // из currentEntries. Разворачивание её ребёнка ("archive") грузит следующий
    // уровень лениво.
    const load = makeLoader({
      "\\\\nas.local\\backup": [file("2024", "directory")],
      "\\\\nas.local\\backup\\2024\\archive": [file("file1.zip")],
    });
    const currentEntries = [file("archive", "directory")];
    const { result } = renderHook(() =>
      useFileTree(local, "\\\\nas.local\\backup\\2024", load, currentEntries, true),
    );
    await waitFor(() =>
      expect(result.current.nodeState("\\\\nas.local\\backup")?.children).toHaveLength(1),
    );
    expect(load).toHaveBeenCalledWith("\\\\nas.local\\backup");
    act(() => result.current.toggle("\\\\nas.local\\backup\\2024\\archive"));
    await waitFor(() =>
      expect(
        result.current.nodeState("\\\\nas.local\\backup\\2024\\archive")?.children,
      ).toHaveLength(1),
    );
    expect(load).toHaveBeenCalledWith("\\\\nas.local\\backup\\2024\\archive");
  });

  it("нормализует UNC root с хвостовым разделителем к каноническому rootPath", async () => {
    const load = makeLoader({});
    const { result } = renderHook(() =>
      useFileTree(local, "\\\\server\\share\\", load, NO_ENTRIES, true),
    );
    expect(result.current.rootPath).toBe("\\\\server\\share");
    await act(() => Promise.resolve());
  });

  it("смена сетевого диска (другая шара) сбрасывает состояние дерева", async () => {
    const load = makeLoader({
      "\\\\server\\share\\dir": [file("child.txt")],
    });
    const { result, rerender } = renderHook<ReturnType<typeof useFileTree>, { path: string }>(
      ({ path }) => useFileTree(local, path, load, NO_ENTRIES, true),
      { initialProps: { path: "\\\\server\\share" } },
    );
    act(() => result.current.toggle("\\\\server\\share\\dir"));
    await waitFor(() =>
      expect(result.current.nodeState("\\\\server\\share\\dir")?.children).toHaveLength(1),
    );
    rerender({ path: "\\\\other-server\\public" });
    expect(result.current.rootPath).toBe("\\\\other-server\\public");
    expect(result.current.isExpanded("\\\\server\\share\\dir")).toBe(false);
    expect(result.current.nodeState("\\\\server\\share\\dir")).toBeUndefined();
    await act(() => Promise.resolve());
  });
});
