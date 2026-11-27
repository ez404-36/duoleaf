import { describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { useDirCounts } from "./useDirCounts";
import type { CountDir } from "./useDirCounts";

describe("useDirCounts", () => {
  it("считает директории и возвращает результат по полному пути", async () => {
    const countDir: CountDir = vi.fn((path: string) => {
      if (path === "/home/sub") {
        return Promise.resolve(3);
      }
      return Promise.resolve(0);
    });
    const { result } = renderHook(() => useDirCounts(countDir, "/home", ["sub"]));
    await waitFor(() => expect(result.current.get("/home/sub")).toBe(3));
    expect(countDir).toHaveBeenCalledWith("/home/sub");
  });

  it("без countDir не делает запросов и возвращает пустую карту", () => {
    const { result } = renderHook(() => useDirCounts(undefined, "/home", ["sub"]));
    expect(result.current.size).toBe(0);
  });

  it("без директорий не делает запросов", () => {
    const countDir = vi.fn(() => Promise.resolve(0));
    renderHook(() => useDirCounts(countDir, "/home", []));
    expect(countDir).not.toHaveBeenCalled();
  });

  it("кэширует результат — повторный рендер с теми же именами не переспрашивает", async () => {
    const countDir = vi.fn(() => Promise.resolve(2));
    const { result, rerender } = renderHook(
      ({ names }: { names: readonly string[] }) => useDirCounts(countDir, "/home", names),
      { initialProps: { names: ["sub"] } },
    );
    await waitFor(() => expect(result.current.get("/home/sub")).toBe(2));
    expect(countDir).toHaveBeenCalledTimes(1);
    rerender({ names: ["sub"] });
    expect(countDir).toHaveBeenCalledTimes(1);
  });

  it("запрашивает только недостающие директории при добавлении новых", async () => {
    const countDir = vi.fn((path: string) => Promise.resolve(path.length));
    const { result, rerender } = renderHook(
      ({ names }: { names: readonly string[] }) => useDirCounts(countDir, "/home", names),
      { initialProps: { names: ["a"] } },
    );
    await waitFor(() => expect(result.current.has("/home/a")).toBe(true));
    expect(countDir).toHaveBeenCalledTimes(1);
    rerender({ names: ["a", "b"] });
    await waitFor(() => expect(result.current.has("/home/b")).toBe(true));
    expect(countDir).toHaveBeenCalledTimes(2);
    expect(countDir).toHaveBeenCalledWith("/home/b");
  });

  it("ошибка для одной директории не мешает получить результат для других", async () => {
    const countDir: CountDir = vi.fn((path: string) => {
      if (path === "/home/bad") {
        return Promise.reject(new Error("нет доступа"));
      }
      return Promise.resolve(7);
    });
    const { result } = renderHook(() => useDirCounts(countDir, "/home", ["good", "bad"]));
    await waitFor(() => expect(result.current.get("/home/good")).toBe(7));
    expect(result.current.has("/home/bad")).toBe(false);
  });

  it("новая базовая директория запрашивает счётчики заново для тех же имён", async () => {
    const countDir = vi.fn((path: string) => Promise.resolve(path.length));
    const { result, rerender } = renderHook(
      ({ base }: { base: string }) => useDirCounts(countDir, base, ["sub"]),
      { initialProps: { base: "/home" } },
    );
    await waitFor(() => expect(result.current.has("/home/sub")).toBe(true));
    rerender({ base: "/var" });
    await waitFor(() => expect(result.current.has("/var/sub")).toBe(true));
    expect(countDir).toHaveBeenCalledWith("/home/sub");
    expect(countDir).toHaveBeenCalledWith("/var/sub");
  });

  it("листинг текущей директории перекрывает устаревший кэш при возврате наверх", async () => {
    // Воспроизведение бага: посчитали /parent/folder (5 объектов), вошли
    // внутрь, удалили всё, вернулись наверх — родитель должен показать 0,
    // а не закэшированную «пятёрку».
    const countDir = vi.fn((path: string) => {
      if (path === "/parent/folder") {
        return Promise.resolve(5);
      }
      return Promise.resolve(0);
    });
    const { result, rerender } = renderHook(
      ({
        base,
        names,
        selfEntryCount,
      }: {
        base: string;
        names: readonly string[];
        selfEntryCount: number | undefined;
      }) => useDirCounts(countDir, base, names, { selfEntryCount }),
      {
        initialProps: {
          base: "/parent",
          names: ["folder"] as readonly string[],
          selfEntryCount: undefined as number | undefined,
        },
      },
    );
    await waitFor(() => expect(result.current.get("/parent/folder")).toBe(5));

    // Вошли в опустевшую папку: листинг знает истинное число записей (0).
    rerender({ base: "/parent/folder", names: [], selfEntryCount: 0 });
    expect(result.current.get("/parent/folder")).toBe(0);

    // Вернулись наверх: счётчик берётся из кэша, обновлённого листингом, —
    // без повторного запроса.
    rerender({ base: "/parent", names: ["folder"], selfEntryCount: 1 });
    expect(result.current.get("/parent/folder")).toBe(0);
    expect(countDir).toHaveBeenCalledTimes(1);
  });

  it("неуспешный листинг (selfEntryCount undefined) не перезаписывает кэш", async () => {
    const countDir = vi.fn((path: string) => Promise.resolve(path.length));
    const { result, rerender } = renderHook(
      ({ selfEntryCount }: { selfEntryCount: number | undefined }) =>
        useDirCounts(countDir, "/home", ["sub"], { selfEntryCount }),
      { initialProps: { selfEntryCount: undefined as number | undefined } },
    );
    await waitFor(() => expect(result.current.get("/home/sub")).toBe(9));

    // Ошибка листинга: кэш остаётся как был.
    rerender({ selfEntryCount: undefined });
    expect(result.current.get("/home/sub")).toBe(9);
  });

  it("явное обновление (resetKey) сбрасывает кэш и пересчитывает видимые директории", async () => {
    let fresh = 2;
    const countDir = vi.fn(() => Promise.resolve(fresh));
    const { result, rerender } = renderHook(
      ({ resetKey }: { resetKey: number | undefined }) =>
        useDirCounts(countDir, "/home", ["sub"], { resetKey }),
      { initialProps: { resetKey: undefined as number | undefined } },
    );
    await waitFor(() => expect(result.current.get("/home/sub")).toBe(2));

    // F2 при том же списке директорий: кэш сброшен, старое значение не
    // показывается, запрашивается свежий счётчик.
    fresh = 7;
    rerender({ resetKey: 1 });
    expect(result.current.size).toBe(0);
    await waitFor(() => expect(result.current.get("/home/sub")).toBe(7));
    expect(countDir).toHaveBeenCalledTimes(2);
  });

  it("переход в директорию с тем же selfEntryCount всё равно синхронизирует её счётчик", async () => {
    // /home/b был посчитан из родительского вида (устаревшее значение 3 —
    // содержимое изменилось вне панели). Истинное значение по листингу — 5.
    const countDir = vi.fn(() => Promise.resolve(3));
    const { result, rerender } = renderHook(
      ({
        base,
        names,
        selfEntryCount,
      }: {
        base: string;
        names: readonly string[];
        selfEntryCount: number | undefined;
      }) => useDirCounts(countDir, base, names, { selfEntryCount }),
      {
        initialProps: {
          base: "/home",
          names: ["b"] as readonly string[],
          selfEntryCount: undefined as number | undefined,
        },
      },
    );
    await waitFor(() => expect(result.current.get("/home/b")).toBe(3));
    expect(countDir).toHaveBeenCalledTimes(1);

    // Одинаковый selfEntryCount (5) в /home/a и /home/b не должен помешать
    // синхронизации при смене директории — триггером служит смена basePath.
    rerender({ base: "/home/a", names: [], selfEntryCount: 5 });
    rerender({ base: "/home/b", names: [], selfEntryCount: 5 });
    expect(result.current.get("/home/b")).toBe(5);
    expect(countDir).toHaveBeenCalledTimes(1);
  });
});
