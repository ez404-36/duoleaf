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
});
