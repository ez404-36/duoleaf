import { describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { FileEntry } from "@/types/sftp";
import type { PanelSource } from "@/types/panel";
import type { LoadDir, PanelController } from "./usePanel";
import { FsError } from "@/types/fsError";
import { usePanel } from "./usePanel";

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
    await waitFor(() => expect(result.current.error?.message).toBe("нет доступа"));
    // Обычная Error не несёт кода ФС — она уже осмысленна, категория `other`.
    expect(result.current.error?.code).toBe("other");
    expect(result.current.entries).toEqual([]);
  });

  it("сохраняет код ошибки ФС для перевода в UI", async () => {
    const load: LoadDir = vi.fn(() =>
      Promise.reject(new FsError("permissionDenied", "ошибка ввода-вывода: … (os error 13)")),
    );
    const { result } = renderHook(() => usePanel(local, "/home", load));
    await waitFor(() => expect(result.current.error?.code).toBe("permissionDenied"));
    // Технические детали не теряются — доступны для диагностики.
    expect(result.current.error?.message).toContain("os error 13");
  });

  it("ошибка не-Error нормализуется с сохранением текста", async () => {
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
    const load: LoadDir = vi.fn(() => Promise.reject("строковый сбой"));
    const { result } = renderHook(() => usePanel(local, "/home", load));
    await waitFor(() => expect(result.current.error?.message).toBe("строковый сбой"));
    expect(result.current.error?.code).toBe("other");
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

  it("applySort прямо устанавливает произвольное состояние (не toggle)", async () => {
    const load = makeLoader({ "/home": [file("a"), file("b")] });
    const { result } = renderHook(() => usePanel(local, "/home", load));
    await waitFor(() => expect(result.current.entries).toHaveLength(2));
    // Прямая установка mtime/desc — без переключения направления.
    act(() => result.current.applySort({ key: "mtime", dir: "desc" }));
    expect(result.current.sort).toEqual({ key: "mtime", dir: "desc" });
    // Повторная applySort того же ключа НЕ инвертирует направление (в отличие
    // от setSort/toggle) — восстанавливает ровно переданное состояние.
    act(() => result.current.applySort({ key: "mtime", dir: "desc" }));
    expect(result.current.sort).toEqual({ key: "mtime", dir: "desc" });
    act(() => result.current.applySort({ key: "name", dir: "asc" }));
    expect(result.current.sort).toEqual({ key: "name", dir: "asc" });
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

  describe("moveCursor (навигация стрелками)", () => {
    it("без курсора: вниз ставит первую запись, вверх — последнюю", async () => {
      const load = makeLoader({ "/home": [file("a"), file("b"), file("c")] });
      const { result } = renderHook(() => usePanel(local, "/home", load));
      await waitFor(() => expect(result.current.entries).toHaveLength(3));
      act(() => result.current.moveCursor("down", false));
      expect(result.current.cursor).toBe("a");
      expect([...result.current.selected]).toEqual(["a"]);

      act(() => result.current.setCursor(null));
      act(() => result.current.clearSelection());
      act(() => result.current.moveCursor("up", false));
      expect(result.current.cursor).toBe("c");
      expect([...result.current.selected]).toEqual(["c"]);
    });

    it("обычные стрелки двигают курсор и заменяют выделение", async () => {
      const load = makeLoader({ "/home": [file("a"), file("b"), file("c")] });
      const { result } = renderHook(() => usePanel(local, "/home", load));
      await waitFor(() => expect(result.current.entries).toHaveLength(3));
      act(() => result.current.setCursor("a"));
      act(() => result.current.selectOnly("a"));
      act(() => result.current.moveCursor("down", false));
      expect(result.current.cursor).toBe("b");
      expect([...result.current.selected]).toEqual(["b"]);
      act(() => result.current.moveCursor("down", false));
      expect(result.current.cursor).toBe("c");
      expect([...result.current.selected]).toEqual(["c"]);
    });

    it("курсор упирается в края без переноса по кругу", async () => {
      const load = makeLoader({ "/home": [file("a"), file("b")] });
      const { result } = renderHook(() => usePanel(local, "/home", load));
      await waitFor(() => expect(result.current.entries).toHaveLength(2));
      act(() => result.current.setCursor("a"));
      act(() => result.current.selectOnly("a"));
      act(() => result.current.moveCursor("up", false));
      expect(result.current.cursor).toBe("a");
      act(() => result.current.setCursor("b"));
      act(() => result.current.moveCursor("down", false));
      expect(result.current.cursor).toBe("b");
    });

    it("Shift+стрелка расширяет выделение диапазоном от якоря", async () => {
      const load = makeLoader({
        "/home": [file("a"), file("b"), file("c"), file("d")],
      });
      const { result } = renderHook(() => usePanel(local, "/home", load));
      await waitFor(() => expect(result.current.entries).toHaveLength(4));
      act(() => result.current.setCursor("a"));
      act(() => result.current.selectOnly("a")); // якорь = a
      act(() => result.current.moveCursor("down", true));
      expect(result.current.cursor).toBe("b");
      expect([...result.current.selected].sort()).toEqual(["a", "b"]);
      act(() => result.current.moveCursor("down", true));
      expect(result.current.cursor).toBe("c");
      expect([...result.current.selected].sort()).toEqual(["a", "b", "c"]);
    });

    it("Shift+стрелка назад сужает выделение (якорь не двигается)", async () => {
      const load = makeLoader({
        "/home": [file("a"), file("b"), file("c")],
      });
      const { result } = renderHook(() => usePanel(local, "/home", load));
      await waitFor(() => expect(result.current.entries).toHaveLength(3));
      act(() => result.current.setCursor("a"));
      act(() => result.current.selectOnly("a")); // якорь = a
      act(() => result.current.moveCursor("down", true));
      act(() => result.current.moveCursor("down", true));
      expect([...result.current.selected].sort()).toEqual(["a", "b", "c"]);
      act(() => result.current.moveCursor("up", true));
      expect(result.current.cursor).toBe("b");
      expect([...result.current.selected].sort()).toEqual(["a", "b"]);
    });

    it("moveCursor на пустой директории — no-op", async () => {
      const load = makeLoader({ "/home": [] });
      const { result } = renderHook(() => usePanel(local, "/home", load));
      await waitFor(() => expect(result.current.loading).toBe(false));
      act(() => result.current.moveCursor("down", false));
      expect(result.current.cursor).toBeNull();
      expect(result.current.selected.size).toBe(0);
    });

    it("left/right двигают курсор на соседнюю запись (режим плиток)", async () => {
      const load = makeLoader({ "/home": [file("a"), file("b"), file("c")] });
      const { result } = renderHook(() => usePanel(local, "/home", load));
      await waitFor(() => expect(result.current.entries).toHaveLength(3));
      act(() => result.current.setCursor("a"));
      act(() => result.current.selectOnly("a"));
      act(() => result.current.moveCursor("right", false));
      expect(result.current.cursor).toBe("b");
      act(() => result.current.moveCursor("right", false));
      expect(result.current.cursor).toBe("c");
      act(() => result.current.moveCursor("left", false));
      expect(result.current.cursor).toBe("b");
    });

    it("left/right упираются в края без переноса по кругу", async () => {
      const load = makeLoader({ "/home": [file("a"), file("b")] });
      const { result } = renderHook(() => usePanel(local, "/home", load));
      await waitFor(() => expect(result.current.entries).toHaveLength(2));
      act(() => result.current.setCursor("a"));
      act(() => result.current.selectOnly("a"));
      act(() => result.current.moveCursor("left", false));
      expect(result.current.cursor).toBe("a");
      act(() => result.current.setCursor("b"));
      act(() => result.current.moveCursor("right", false));
      expect(result.current.cursor).toBe("b");
    });

    it("up/down с columns > 1 двигают курсор на строку сетки (режим плиток)", async () => {
      const load = makeLoader({
        "/home": [file("a"), file("b"), file("c"), file("d"), file("e")],
      });
      const { result } = renderHook(() => usePanel(local, "/home", load));
      await waitFor(() => expect(result.current.entries).toHaveLength(5));
      act(() => result.current.setCursor("a"));
      act(() => result.current.selectOnly("a"));
      // 2 колонки: вниз с "a" (idx 0) должно попасть на "c" (idx 2).
      act(() => result.current.moveCursor("down", false, 2));
      expect(result.current.cursor).toBe("c");
      act(() => result.current.moveCursor("down", false, 2));
      expect(result.current.cursor).toBe("e");
      // Курсор упирается в конец, не переносится по кругу.
      act(() => result.current.moveCursor("down", false, 2));
      expect(result.current.cursor).toBe("e");
      act(() => result.current.moveCursor("up", false, 2));
      expect(result.current.cursor).toBe("c");
    });

    it("columns не задан (по умолчанию 1) — up/down ведут себя как в обычном списке", async () => {
      const load = makeLoader({ "/home": [file("a"), file("b"), file("c")] });
      const { result } = renderHook(() => usePanel(local, "/home", load));
      await waitFor(() => expect(result.current.entries).toHaveLength(3));
      act(() => result.current.setCursor("a"));
      act(() => result.current.selectOnly("a"));
      act(() => result.current.moveCursor("down", false));
      expect(result.current.cursor).toBe("b");
    });

    // Строка «..» (переход вверх) — виртуальный ряд перед записями, который
    // отрисовывается только в режиме списка: includeParentRow=true эмулирует
    // именно этот случай (плитки/дерево её не показывают).
    describe("строка «..» (includeParentRow)", () => {
      it("ArrowUp с первой записи ставит курсор на «..» и снимает выделение", async () => {
        const load = makeLoader({ "/home": [file("a"), file("b")] });
        const { result } = renderHook(() => usePanel(local, "/home", load));
        await waitFor(() => expect(result.current.entries).toHaveLength(2));
        act(() => result.current.setCursor("a"));
        act(() => result.current.selectOnly("a"));
        act(() => result.current.moveCursor("up", false, 1, true));
        expect(result.current.cursor).toBe("..");
        expect(result.current.selected.size).toBe(0);
        // «..» не входит в выделение — операции (F5/F6/F8) по ней невозможны.
        expect(result.current.selectedEntries()).toHaveLength(0);
      });

      it("ArrowDown с «..» ставит курсор на первую запись и выделяет её", async () => {
        const load = makeLoader({ "/home": [file("a"), file("b")] });
        const { result } = renderHook(() => usePanel(local, "/home", load));
        await waitFor(() => expect(result.current.entries).toHaveLength(2));
        act(() => result.current.setCursor(".."));
        act(() => result.current.moveCursor("down", false, 1, true));
        expect(result.current.cursor).toBe("a");
        expect([...result.current.selected]).toEqual(["a"]);
      });

      it("курсор на «..» упирается в верх без переноса по кругу", async () => {
        const load = makeLoader({ "/home": [file("a")] });
        const { result } = renderHook(() => usePanel(local, "/home", load));
        await waitFor(() => expect(result.current.entries).toHaveLength(1));
        act(() => result.current.setCursor(".."));
        act(() => result.current.moveCursor("up", false, 1, true));
        expect(result.current.cursor).toBe("..");
      });

      it("в пустой директории стрелка ставит курсор на «..»", async () => {
        const load = makeLoader({ "/home": [] });
        const { result } = renderHook(() => usePanel(local, "/home", load));
        await waitFor(() => expect(result.current.loading).toBe(false));
        act(() => result.current.moveCursor("down", false, 1, true));
        expect(result.current.cursor).toBe("..");
        act(() => result.current.moveCursor("down", false, 1, true));
        expect(result.current.cursor).toBe("..");
      });

      it("в корне строки «..» нет — вверх от первой записи не двигает курсор", async () => {
        const load = makeLoader({ "/": [file("a")] });
        const { result } = renderHook(() => usePanel(local, "/", load));
        await waitFor(() => expect(result.current.entries).toHaveLength(1));
        act(() => result.current.setCursor("a"));
        act(() => result.current.selectOnly("a"));
        act(() => result.current.moveCursor("up", false, 1, true));
        expect(result.current.cursor).toBe("a");
        expect([...result.current.selected]).toEqual(["a"]);
      });

      it("Shift+ArrowUp на «..» двигает курсор, выделение и якорь не трогает", async () => {
        const load = makeLoader({ "/home": [file("a"), file("b"), file("c")] });
        const { result } = renderHook(() => usePanel(local, "/home", load));
        await waitFor(() => expect(result.current.entries).toHaveLength(3));
        act(() => result.current.setCursor("a"));
        act(() => result.current.selectOnly("a")); // якорь = a
        act(() => result.current.moveCursor("down", true));
        act(() => result.current.moveCursor("up", true));
        act(() => result.current.moveCursor("up", true, 1, true));
        expect(result.current.cursor).toBe("..");
        // Выделение расширения на «..» не происходит — остаётся как было.
        expect([...result.current.selected].sort()).toEqual(["a"]);
        // Возврат Shift+ArrowDown продолжает диапазон от прежнего якоря.
        act(() => result.current.moveCursor("down", true, 1, true));
        expect(result.current.cursor).toBe("a");
        expect([...result.current.selected]).toEqual(["a"]);
      });

      it("без курсора первая стрелка вниз ставит первую запись, а не «..»", async () => {
        const load = makeLoader({ "/home": [file("a"), file("b")] });
        const { result } = renderHook(() => usePanel(local, "/home", load));
        await waitFor(() => expect(result.current.entries).toHaveLength(2));
        act(() => result.current.moveCursor("down", false, 1, true));
        expect(result.current.cursor).toBe("a");
        expect([...result.current.selected]).toEqual(["a"]);
      });
    });
  });

  it("reload перезагружает текущий путь", async () => {
    const load = makeLoader({ "/home": [file("a")] });
    const { result } = renderHook(() => usePanel(local, "/home", load));
    await waitFor(() => expect(result.current.entries).toHaveLength(1));
    expect(result.current.reloadGeneration).toBe(0);
    await act(async () => {
      await result.current.reload();
    });
    expect(load).toHaveBeenCalledTimes(2);
    // Каждый явный «Обновить» растит счётчик даже для той же директории —
    // сигнал сброса производных кэшей (напр. счётчиков объектов useDirCounts).
    expect(result.current.reloadGeneration).toBe(1);
  });

  describe("история навигации (назад/вперёд)", () => {
    it("изначально canGoBack/canGoForward — false", async () => {
      const load = makeLoader({ "/home": [file("a")] });
      const { result } = renderHook(() => usePanel(local, "/home", load));
      await waitFor(() => expect(result.current.path).toBe("/home"));
      expect(result.current.canGoBack).toBe(false);
      expect(result.current.canGoForward).toBe(false);
    });

    it("navigateInto включает canGoBack; navigateBack возвращает и включает canGoForward", async () => {
      const load = makeLoader({
        "/home": [file("sub", "directory")],
        "/home/sub": [file("inner")],
      });
      const { result } = renderHook(() => usePanel(local, "/home", load));
      await waitFor(() => expect(result.current.path).toBe("/home"));

      await act(async () => {
        await result.current.navigateInto(file("sub", "directory"));
      });
      expect(result.current.path).toBe("/home/sub");
      expect(result.current.canGoBack).toBe(true);
      expect(result.current.canGoForward).toBe(false);

      await act(async () => {
        await result.current.navigateBack();
      });
      expect(result.current.path).toBe("/home");
      expect(result.current.canGoBack).toBe(false);
      expect(result.current.canGoForward).toBe(true);
    });

    it("navigateForward возвращает в директорию, из которой ушли назад", async () => {
      const load = makeLoader({
        "/home": [file("sub", "directory")],
        "/home/sub": [file("inner")],
      });
      const { result } = renderHook(() => usePanel(local, "/home", load));
      await waitFor(() => expect(result.current.path).toBe("/home"));

      await act(async () => {
        await result.current.navigateInto(file("sub", "directory"));
      });
      await act(async () => {
        await result.current.navigateBack();
      });
      expect(result.current.path).toBe("/home");

      await act(async () => {
        await result.current.navigateForward();
      });
      expect(result.current.path).toBe("/home/sub");
      expect(result.current.canGoBack).toBe(true);
      expect(result.current.canGoForward).toBe(false);
    });

    it("navigateBack на пустой истории — no-op", async () => {
      const load = makeLoader({ "/home": [file("a")] });
      const { result } = renderHook(() => usePanel(local, "/home", load));
      await waitFor(() => expect(result.current.path).toBe("/home"));
      await act(async () => {
        await result.current.navigateBack();
      });
      expect(result.current.path).toBe("/home");
      expect(load).toHaveBeenCalledTimes(1);
    });

    it("navigateForward на пустой истории — no-op", async () => {
      const load = makeLoader({ "/home": [file("a")] });
      const { result } = renderHook(() => usePanel(local, "/home", load));
      await waitFor(() => expect(result.current.path).toBe("/home"));
      await act(async () => {
        await result.current.navigateForward();
      });
      expect(result.current.path).toBe("/home");
      expect(load).toHaveBeenCalledTimes(1);
    });

    it("новая явная навигация после navigateBack стирает forwardStack", async () => {
      const load = makeLoader({
        "/home": [file("sub", "directory"), file("other", "directory")],
        "/home/sub": [file("inner")],
        "/home/other": [file("thing")],
      });
      const { result } = renderHook(() => usePanel(local, "/home", load));
      await waitFor(() => expect(result.current.path).toBe("/home"));

      await act(async () => {
        await result.current.navigateInto(file("sub", "directory"));
      });
      await act(async () => {
        await result.current.navigateBack();
      });
      expect(result.current.canGoForward).toBe(true);

      // Новый явный переход (не back/forward) должен стереть "вперёд".
      await act(async () => {
        await result.current.navigateInto(file("other", "directory"));
      });
      expect(result.current.path).toBe("/home/other");
      expect(result.current.canGoForward).toBe(false);
      expect(result.current.canGoBack).toBe(true);
    });

    it("navigateUp пушит в backStack и работает вместе с navigateBack", async () => {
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
      expect(result.current.canGoBack).toBe(true);

      await act(async () => {
        await result.current.navigateBack();
      });
      expect(result.current.path).toBe("/home/user");
    });

    it("navigateTo(тот же путь) — no-op, не трогает историю", async () => {
      const load = makeLoader({ "/home": [file("a")] });
      const { result } = renderHook(() => usePanel(local, "/home", load));
      await waitFor(() => expect(result.current.path).toBe("/home"));
      await act(async () => {
        await result.current.navigateTo("/home");
      });
      expect(load).toHaveBeenCalledTimes(1);
      expect(result.current.canGoBack).toBe(false);
    });

    it("смена source сбрасывает историю навигации", async () => {
      const load = makeLoader({
        "/home": [file("sub", "directory")],
        "/home/sub": [file("inner")],
      });
      const remote: PanelSource = { kind: "remote", alias: "web" };
      const { result, rerender } = renderHook<
        PanelController,
        { source: PanelSource }
      >(({ source }) => usePanel(source, "/home", load), { initialProps: { source: local } });
      await waitFor(() => expect(result.current.path).toBe("/home"));
      await act(async () => {
        await result.current.navigateInto(file("sub", "directory"));
      });
      expect(result.current.canGoBack).toBe(true);

      rerender({ source: remote });
      await waitFor(() => expect(result.current.path).toBe("/home"));
      expect(result.current.canGoBack).toBe(false);
      expect(result.current.canGoForward).toBe(false);
    });
  });

  describe("navigateFresh (новый контекст навигации — открытие в новой вкладке)", () => {
    it("грузит листинг целевого пути и обновляет path", async () => {
      const load = makeLoader({ "/home": [file("a")], "/srv": [file("s")] });
      const { result } = renderHook(() => usePanel(local, "/home", load));
      await waitFor(() => expect(result.current.path).toBe("/home"));

      await act(async () => {
        await result.current.navigateFresh("/srv");
      });
      expect(result.current.path).toBe("/srv");
      expect(result.current.entries).toEqual([file("s")]);
    });

    it("НЕ пушит текущий путь в backStack (в отличие от navigateTo)", async () => {
      const load = makeLoader({ "/home": [file("a")], "/srv": [file("s")] });
      const { result } = renderHook(() => usePanel(local, "/home", load));
      await waitFor(() => expect(result.current.path).toBe("/home"));

      await act(async () => {
        await result.current.navigateFresh("/srv");
      });
      expect(result.current.canGoBack).toBe(false);
    });

    it("сбрасывает существующую историю back/forward", async () => {
      const load = makeLoader({
        "/home": [file("sub", "directory")],
        "/home/sub": [file("inner")],
        "/srv": [file("s")],
      });
      const { result } = renderHook(() => usePanel(local, "/home", load));
      await waitFor(() => expect(result.current.path).toBe("/home"));
      await act(async () => {
        await result.current.navigateInto(file("sub", "directory"));
      });
      expect(result.current.canGoBack).toBe(true);

      await act(async () => {
        await result.current.navigateFresh("/srv");
      });
      expect(result.current.canGoBack).toBe(false);
      expect(result.current.canGoForward).toBe(false);
    });

    it("сбрасывает inline-фильтр", async () => {
      const load = makeLoader({ "/home": [file("a")], "/srv": [file("s")] });
      const { result } = renderHook(() => usePanel(local, "/home", load));
      await waitFor(() => expect(result.current.path).toBe("/home"));
      act(() => {
        result.current.setFilter("a");
      });
      expect(result.current.filter).toBe("a");

      await act(async () => {
        await result.current.navigateFresh("/srv");
      });
      expect(result.current.filter).toBe("");
    });
  });

  describe("onNavigate (история посещённых путей, Directory Hotlist)", () => {
    it("вызывается на navigateTo с (source, path)", async () => {
      const load = makeLoader({ "/home": [file("a")], "/srv": [file("s")] });
      const onNavigate = vi.fn();
      const { result } = renderHook(() => usePanel(local, "/home", load, undefined, undefined, onNavigate));
      await waitFor(() => expect(result.current.path).toBe("/home"));

      await act(async () => {
        await result.current.navigateTo("/srv");
      });
      expect(onNavigate).toHaveBeenCalledWith(local, "/srv");
    });

    it("вызывается на navigateInto/navigateUp", async () => {
      const load = makeLoader({
        "/home": [file("sub", "directory")],
        "/home/sub": [file("inner")],
      });
      const onNavigate = vi.fn();
      const { result } = renderHook(() => usePanel(local, "/home", load, undefined, undefined, onNavigate));
      await waitFor(() => expect(result.current.entries).toHaveLength(1));

      await act(async () => {
        await result.current.navigateInto(file("sub", "directory"));
      });
      expect(onNavigate).toHaveBeenLastCalledWith(local, "/home/sub");

      await act(async () => {
        await result.current.navigateUp();
      });
      expect(onNavigate).toHaveBeenLastCalledWith(local, "/home");
    });

    it("вызывается на navigateFresh", async () => {
      const load = makeLoader({ "/home": [file("a")], "/srv": [file("s")] });
      const onNavigate = vi.fn();
      const { result } = renderHook(() => usePanel(local, "/home", load, undefined, undefined, onNavigate));
      await waitFor(() => expect(result.current.path).toBe("/home"));

      await act(async () => {
        await result.current.navigateFresh("/srv");
      });
      expect(onNavigate).toHaveBeenCalledWith(local, "/srv");
    });

    it("вызывается на navigateBack/navigateForward", async () => {
      const load = makeLoader({
        "/home": [file("sub", "directory")],
        "/home/sub": [file("inner")],
      });
      const onNavigate = vi.fn();
      const { result } = renderHook(() => usePanel(local, "/home", load, undefined, undefined, onNavigate));
      await waitFor(() => expect(result.current.entries).toHaveLength(1));
      await act(async () => {
        await result.current.navigateInto(file("sub", "directory"));
      });
      onNavigate.mockClear();

      await act(async () => {
        await result.current.navigateBack();
      });
      expect(onNavigate).toHaveBeenCalledWith(local, "/home");

      await act(async () => {
        await result.current.navigateForward();
      });
      expect(onNavigate).toHaveBeenCalledWith(local, "/home/sub");
    });

    it("НЕ вызывается на начальную загрузку (смену source/маунт)", async () => {
      const load = makeLoader({ "/home": [file("a")] });
      const onNavigate = vi.fn();
      const { result } = renderHook(() => usePanel(local, "/home", load, undefined, undefined, onNavigate));
      await waitFor(() => expect(result.current.entries).toHaveLength(1));
      expect(onNavigate).not.toHaveBeenCalled();
    });

    it("НЕ вызывается при неудачной навигации (ошибка загрузки)", async () => {
      const load: LoadDir = vi.fn((_source: PanelSource, path: string) =>
        path === "/broken"
          ? Promise.reject(new Error("нет доступа"))
          : Promise.resolve([file("a")]),
      );
      const onNavigate = vi.fn();
      const { result } = renderHook(() => usePanel(local, "/home", load, undefined, undefined, onNavigate));
      await waitFor(() => expect(result.current.path).toBe("/home"));

      await act(async () => {
        await result.current.navigateTo("/broken");
      });
      expect(result.current.error?.message).toBe("нет доступа");
      expect(onNavigate).not.toHaveBeenCalled();
    });

    it("navigateTo в тот же путь — no-op, onNavigate не вызывается", async () => {
      const load = makeLoader({ "/home": [file("a")] });
      const onNavigate = vi.fn();
      const { result } = renderHook(() => usePanel(local, "/home", load, undefined, undefined, onNavigate));
      await waitFor(() => expect(result.current.path).toBe("/home"));

      await act(async () => {
        await result.current.navigateTo("/home");
      });
      expect(onNavigate).not.toHaveBeenCalled();
    });
  });

  describe("resolveInitialPath (remote home directory при смене source)", () => {
    it("без resolveInitialPath использует фиксированный initialPath (прежнее поведение)", async () => {
      // Regression: `path` инициализируется синхронно через useState(initialPath),
      // поэтому `waitFor(() => path === initialPath)` истинно уже на первом
      // рендере — ДО того, как асинхронный loadDir() успел разрешиться. Ждать
      // нужно именно завершения загрузки (entries), иначе следующая проверка
      // гоняется с промисом loadPath и тест флакует (падает ~intermittently).
      const load = makeLoader({ "/home/egor": [file("a")] });
      const { result } = renderHook(() => usePanel(local, "/home/egor", load));
      // Ждём именно ЛИСТИНГ, а не `path`: `path` инициализируется значением
      // `initialPath` сразу при монтировании, поэтому `waitFor` на нём
      // проходит на первом же тике — до завершения загрузки. Из-за этого
      // проверка `entries` гонялась с резолвом промиса `loadDir` (флак).
      await waitFor(() => expect(result.current.entries).toHaveLength(1));
      expect(result.current.path).toBe("/home/egor");
    });

    it("с resolveInitialPath грузит путь, который он вернул, а не initialPath", async () => {
      const load = makeLoader({
        "/home/egor": [file("local-file")],
        "/home/e.zenkin": [file("remote-file")],
      });
      const remote: PanelSource = { kind: "remote", alias: "eist_cruiser" };
      const resolveInitialPath = vi.fn(() => Promise.resolve("/home/e.zenkin"));
      const { result } = renderHook(() =>
        usePanel(remote, "/home/egor", load, resolveInitialPath),
      );
      await waitFor(() => expect(result.current.path).toBe("/home/e.zenkin"));
      expect(resolveInitialPath).toHaveBeenCalledWith(remote);
      expect(result.current.entries).toEqual([file("remote-file")]);
      // Локальный initialPath НЕ запрашивался у loadDir — регрессия была бы
      // здесь: панель пыталась бы листить "/home/egor" на remote-хосте.
      expect(load).not.toHaveBeenCalledWith(remote, "/home/egor");
    });

    it("resolveInitialPath вызывается заново при каждой смене source", async () => {
      const load = makeLoader({
        "/home/local": [file("a")],
        "/home/remote-1": [file("b")],
        "/home/remote-2": [file("c")],
      });
      const remote1: PanelSource = { kind: "remote", alias: "host1" };
      const remote2: PanelSource = { kind: "remote", alias: "host2" };
      const resolveInitialPath = vi.fn((source: PanelSource) =>
        Promise.resolve(
          source.kind === "remote" ? `/home/remote-${source.alias === "host1" ? "1" : "2"}` : "/home/local",
        ),
      );
      const { result, rerender } = renderHook<PanelController, { source: PanelSource }>(
        ({ source }) => usePanel(source, "/home/local", load, resolveInitialPath),
        { initialProps: { source: remote1 } },
      );
      await waitFor(() => expect(result.current.path).toBe("/home/remote-1"));

      rerender({ source: remote2 });
      await waitFor(() => expect(result.current.path).toBe("/home/remote-2"));
      expect(resolveInitialPath).toHaveBeenCalledWith(remote1);
      expect(resolveInitialPath).toHaveBeenCalledWith(remote2);
    });

    it("ошибка resolveInitialPath репортится через error, не роняет хук", async () => {
      const load = makeLoader({ "/home/local": [file("a")] });
      const remote: PanelSource = { kind: "remote", alias: "eist_cruiser" };
      const resolveInitialPath = vi.fn(() =>
        Promise.reject(new Error("нет активной сессии для eist_cruiser")),
      );
      const { result } = renderHook(() =>
        usePanel(remote, "/home/local", load, resolveInitialPath),
      );
      await waitFor(() =>
        expect(result.current.error?.message).toBe("нет активной сессии для eist_cruiser"),
      );
      expect(result.current.entries).toEqual([]);
      expect(result.current.loading).toBe(false);
    });

    it("устаревший результат resolveInitialPath после повторной смены source игнорируется", async () => {
      const load = makeLoader({
        "/home/slow-host": [file("stale")],
        "/home/fast-host": [file("fresh")],
      });
      const slowSource: PanelSource = { kind: "remote", alias: "slow" };
      const fastSource: PanelSource = { kind: "remote", alias: "fast" };
      let resolveSlow: (path: string) => void = () => {
        throw new Error("resolveSlow не переопределён");
      };
      const resolveInitialPath = vi.fn((source: PanelSource) => {
        if (source.kind === "remote" && source.alias === "slow") {
          return new Promise<string>((resolve) => {
            resolveSlow = resolve;
          });
        }
        return Promise.resolve("/home/fast-host");
      });
      const { result, rerender } = renderHook<PanelController, { source: PanelSource }>(
        ({ source }) => usePanel(source, "/home/local", load, resolveInitialPath),
        { initialProps: { source: slowSource } },
      );

      // Пока slow-резолвер ещё не ответил, переключаемся на другой source.
      rerender({ source: fastSource });
      await waitFor(() => expect(result.current.path).toBe("/home/fast-host"));

      // Теперь slow-резолвер наконец отвечает — его результат должен быть
      // проигнорирован (source уже сменился), иначе он бы затёр актуальный
      // путь/список устаревшими данными от предыдущего source.
      await act(async () => {
        resolveSlow("/home/slow-host");
        await Promise.resolve();
      });
      expect(result.current.path).toBe("/home/fast-host");
      expect(result.current.entries).toEqual([file("fresh")]);
    });
  });

  describe("inline-фильтр", () => {
    it("setFilter сужает sortedEntries по подстроке имени", async () => {
      const load = makeLoader({
        "/home": [file("readme.md"), file("index.ts"), file("main.rs")],
      });
      const { result } = renderHook(() => usePanel(local, "/home", load));
      await waitFor(() => expect(result.current.entries).toHaveLength(3));

      act(() => {
        result.current.setFilter("ind");
      });
      expect(result.current.filter).toBe("ind");
      expect(result.current.sortedEntries.map((e) => e.name)).toEqual(["index.ts"]);
    });

    it("пустой фильтр / clearFilter возвращают весь список", async () => {
      const load = makeLoader({ "/home": [file("a"), file("b")] });
      const { result } = renderHook(() => usePanel(local, "/home", load));
      await waitFor(() => expect(result.current.entries).toHaveLength(2));

      act(() => {
        result.current.setFilter("a");
      });
      expect(result.current.sortedEntries).toHaveLength(1);
      act(() => {
        result.current.clearFilter();
      });
      expect(result.current.filter).toBe("");
      expect(result.current.sortedEntries).toHaveLength(2);
    });

    it("смена директории (navigateTo) сбрасывает фильтр", async () => {
      const load = makeLoader({
        "/home": [file("apple"), file("banana")],
        "/var": [file("cherry")],
      });
      const { result } = renderHook(() => usePanel(local, "/home", load));
      await waitFor(() => expect(result.current.entries).toHaveLength(2));
      act(() => {
        result.current.setFilter("apple");
      });
      expect(result.current.sortedEntries).toHaveLength(1);

      await act(async () => {
        await result.current.navigateTo("/var");
      });
      expect(result.current.filter).toBe("");
      expect(result.current.sortedEntries.map((e) => e.name)).toEqual(["cherry"]);
    });

    it("navigateInto / navigateUp сбрасывают фильтр", async () => {
      const load = makeLoader({
        "/home": [file("sub", "directory"), file("skip")],
        "/home/sub": [file("inner")],
      });
      const { result } = renderHook(() => usePanel(local, "/home", load));
      await waitFor(() => expect(result.current.entries).toHaveLength(2));
      act(() => {
        result.current.setFilter("sub");
      });
      await act(async () => {
        await result.current.navigateInto(file("sub", "directory"));
      });
      expect(result.current.filter).toBe("");
      await act(async () => {
        await result.current.navigateUp();
      });
      expect(result.current.filter).toBe("");
    });

    it("navigateBack / navigateForward сбрасывают фильтр", async () => {
      const load = makeLoader({
        "/home": [file("a")],
        "/var": [file("b")],
      });
      const { result } = renderHook(() => usePanel(local, "/home", load));
      await waitFor(() => expect(result.current.path).toBe("/home"));
      await act(async () => {
        await result.current.navigateTo("/var");
      });
      act(() => {
        result.current.setFilter("b");
      });
      await act(async () => {
        await result.current.navigateBack();
      });
      expect(result.current.filter).toBe("");
      act(() => {
        result.current.setFilter("x");
      });
      await act(async () => {
        await result.current.navigateForward();
      });
      expect(result.current.filter).toBe("");
    });

    it("reload СОХРАНЯЕТ фильтр (та же директория, не навигация)", async () => {
      const load = makeLoader({ "/home": [file("keep"), file("drop")] });
      const { result } = renderHook(() => usePanel(local, "/home", load));
      await waitFor(() => expect(result.current.entries).toHaveLength(2));
      act(() => {
        result.current.setFilter("keep");
      });
      await act(async () => {
        await result.current.reload();
      });
      // reload — обновление текущей директории, а не переход: фильтр остаётся.
      expect(result.current.filter).toBe("keep");
      expect(result.current.sortedEntries.map((e) => e.name)).toEqual(["keep"]);
    });

    it("selectAll с активным фильтром выделяет только отфильтрованное", async () => {
      const load = makeLoader({
        "/home": [file("alpha"), file("alto"), file("beta")],
      });
      const { result } = renderHook(() => usePanel(local, "/home", load));
      await waitFor(() => expect(result.current.entries).toHaveLength(3));
      act(() => {
        result.current.setFilter("al");
      });
      act(() => {
        result.current.selectAll();
      });
      expect([...result.current.selected].sort()).toEqual(["alpha", "alto"]);
    });

    it("requestFilterFocus увеличивает счётчик-сигнал", async () => {
      const load = makeLoader({ "/home": [file("a")] });
      const { result } = renderHook(() => usePanel(local, "/home", load));
      await waitFor(() => expect(result.current.entries).toHaveLength(1));
      expect(result.current.filterFocusRequest).toBe(0);
      act(() => {
        result.current.requestFilterFocus();
      });
      expect(result.current.filterFocusRequest).toBe(1);
      act(() => {
        result.current.requestFilterFocus();
      });
      expect(result.current.filterFocusRequest).toBe(2);
    });
  });

  describe("snapshot/restore (F2)", () => {
    it("snapshot возвращает полное состояние панели", async () => {
      const load = makeLoader({ "/home": [file("a"), file("b"), file("c")] });
      const { result } = renderHook(() => usePanel(local, "/home", load));
      await waitFor(() => expect(result.current.entries).toHaveLength(3));
      act(() => {
        result.current.setSort("size");
      });
      act(() => {
        result.current.selectOnly("a");
      });
      act(() => {
        result.current.setCursor("b");
      });
      act(() => {
        result.current.setFilter("x");
      });

      const snap = result.current.snapshot();
      expect(snap.source).toEqual(local);
      expect(snap.path).toBe("/home");
      expect(snap.entries.map((e) => e.name)).toEqual(["a", "b", "c"]);
      expect(snap.sort).toEqual({ key: "size", dir: "asc" });
      expect([...snap.selected]).toEqual(["a"]);
      expect(snap.cursor).toBe("b");
      expect(snap.filter).toBe("x");
      expect(snap.anchor).toBe("a"); // selectOnly ставит якорь
    });

    it("snapshot.selected — копия, а не разделяемая ссылка", async () => {
      const load = makeLoader({ "/home": [file("a"), file("b")] });
      const { result } = renderHook(() => usePanel(local, "/home", load));
      await waitFor(() => expect(result.current.entries).toHaveLength(2));
      act(() => {
        result.current.selectOnly("a");
      });
      const snap = result.current.snapshot();
      // Меняем выделение живой панели — снимок не должен измениться.
      act(() => {
        result.current.selectOnly("b");
      });
      expect([...snap.selected]).toEqual(["a"]);
      expect(snap.selected).not.toBe(result.current.selected);
    });

    it("snapshot сохраняет историю навигации", async () => {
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
      const snap = result.current.snapshot();
      expect(snap.backStack).toEqual(["/home"]);
      expect(snap.forwardStack).toEqual([]);
    });

    it("restore регидратирует состояние БЕЗ вызова loadDir", async () => {
      const load = makeLoader({ "/home": [file("a")], "/proj": [file("x"), file("y")] });
      const { result } = renderHook(() => usePanel(local, "/home", load));
      await waitFor(() => expect(result.current.entries).toHaveLength(1));
      const callsBefore = (load as ReturnType<typeof vi.fn>).mock.calls.length;

      const snap = {
        source: local,
        path: "/proj",
        entries: [file("x"), file("y")],
        sort: { key: "size", dir: "desc" } as const,
        selected: new Set(["x"]),
        cursor: "y",
        filter: "z",
        backStack: ["/home"],
        forwardStack: ["/tmp"],
        anchor: "x",
      };
      act(() => {
        result.current.restore(snap);
      });

      // loadDir НЕ вызывался при восстановлении.
      expect((load as ReturnType<typeof vi.fn>).mock.calls.length).toBe(callsBefore);
      expect(result.current.path).toBe("/proj");
      expect(result.current.entries.map((e) => e.name)).toEqual(["x", "y"]);
      expect(result.current.sort).toEqual({ key: "size", dir: "desc" });
      expect([...result.current.selected]).toEqual(["x"]);
      expect(result.current.cursor).toBe("y");
      expect(result.current.filter).toBe("z");
      expect(result.current.canGoBack).toBe(true);
      expect(result.current.canGoForward).toBe(true);
      expect(result.current.loading).toBe(false);
      expect(result.current.error).toBeNull();
    });

    it("snapshot → изменение → restore возвращает исходное состояние (round-trip)", async () => {
      const load = makeLoader({
        "/home": [file("a"), file("b")],
        "/home/sub": [file("inner")],
      });
      const { result } = renderHook(() => usePanel(local, "/home", load));
      await waitFor(() => expect(result.current.entries).toHaveLength(2));
      act(() => {
        result.current.selectOnly("a");
      });
      act(() => {
        result.current.setFilter("a");
      });
      const snap = result.current.snapshot();

      // Уходим в другую директорию (меняет всё: entries/selected/filter/history).
      await act(async () => {
        await result.current.navigateInto(file("sub", "directory"));
      });
      expect(result.current.path).toBe("/home/sub");
      expect([...result.current.selected]).toEqual([]);

      // Восстанавливаем снимок — состояние вернулось.
      act(() => {
        result.current.restore(snap);
      });
      expect(result.current.path).toBe("/home");
      expect(result.current.entries.map((e) => e.name)).toEqual(["a", "b"]);
      expect([...result.current.selected]).toEqual(["a"]);
      expect(result.current.filter).toBe("a");
    });

    it("после restore navigateBack ведёт на восстановленный backStack", async () => {
      const load = makeLoader({ "/home": [file("a")], "/prev": [file("p")] });
      const { result } = renderHook(() => usePanel(local, "/home", load));
      await waitFor(() => expect(result.current.entries).toHaveLength(1));
      const snap = {
        source: local,
        path: "/home",
        entries: [file("a")],
        sort: { key: "name", dir: "asc" } as const,
        selected: new Set<string>(),
        cursor: null,
        filter: "",
        backStack: ["/prev"],
        forwardStack: [],
        anchor: null,
      };
      act(() => {
        result.current.restore(snap);
      });
      expect(result.current.canGoBack).toBe(true);
      await act(async () => {
        await result.current.navigateBack();
      });
      expect(result.current.path).toBe("/prev");
    });
  });

  describe("опции отображения (showHidden/foldersFirst)", () => {
    it("по умолчанию скрытые файлы отсекаются, папки группируются выше файлов", async () => {
      const load = makeLoader({
        "/home": [file(".hidden"), file("z.txt"), file("a-dir", "directory")],
      });
      const { result } = renderHook(() => usePanel(local, "/home", load));
      await waitFor(() => expect(result.current.entries).toHaveLength(3));
      expect(result.current.sortedEntries.map((e) => e.name)).toEqual(["a-dir", "z.txt"]);
    });

    it("showHidden=true возвращает скрытые файлы в sortedEntries", async () => {
      const load = makeLoader({ "/home": [file(".hidden"), file("visible")] });
      const { result } = renderHook(() =>
        usePanel(local, "/home", load, undefined, { showHidden: true }),
      );
      await waitFor(() => expect(result.current.entries).toHaveLength(2));
      expect(result.current.sortedEntries.map((e) => e.name).sort()).toEqual([
        ".hidden",
        "visible",
      ]);
    });

    it("foldersFirst=false: папки не группируются выше файлов", async () => {
      const load = makeLoader({ "/home": [file("z.txt"), file("a-dir", "directory")] });
      const { result } = renderHook(() =>
        usePanel(local, "/home", load, undefined, { foldersFirst: false }),
      );
      await waitFor(() => expect(result.current.entries).toHaveLength(2));
      expect(result.current.sortedEntries.map((e) => e.name)).toEqual(["a-dir", "z.txt"]);
    });
  });
});
