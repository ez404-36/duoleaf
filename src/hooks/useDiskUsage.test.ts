import { describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { useDiskUsage } from "./useDiskUsage";
import type { LoadDiskUsage } from "./useDiskUsage";
import type { DiskUsage } from "@/services/fs";

const usage = (freeBytes: number, totalBytes: number): DiskUsage => ({ freeBytes, totalBytes });

describe("useDiskUsage", () => {
  it("загружает статистику при монтировании", async () => {
    const load: LoadDiskUsage = vi.fn(() => Promise.resolve(usage(10, 20)));
    const { result } = renderHook(() => useDiskUsage(load, "/home"));
    await waitFor(() => expect(result.current).toEqual(usage(10, 20)));
    expect(load).toHaveBeenCalledWith("/home");
  });

  it("без загрузчика возвращает null и не запрашивает", () => {
    const { result } = renderHook(() => useDiskUsage(undefined, "/home"));
    expect(result.current).toBeNull();
  });

  it("перезапрашивает при смене пути", async () => {
    const load = vi.fn((path: string) =>
      Promise.resolve(path === "/var" ? usage(1, 2) : usage(3, 4)),
    );
    const { result, rerender } = renderHook(
      ({ path }: { path: string }) => useDiskUsage(load, path),
      { initialProps: { path: "/home" } },
    );
    await waitFor(() => expect(result.current).toEqual(usage(3, 4)));
    rerender({ path: "/var" });
    await waitFor(() => expect(result.current).toEqual(usage(1, 2)));
    expect(load).toHaveBeenCalledWith("/home");
    expect(load).toHaveBeenCalledWith("/var");
  });

  it("последний запрос побеждает: устаревший ответ не перетирает свежий", async () => {
    // Первый (медленный) запрос для /home резолвится ПОСЛЕ второго (/var).
    let resolveSlow: (v: DiskUsage) => void = () => {};
    const slow = new Promise<DiskUsage>((r) => {
      resolveSlow = r;
    });
    const load = vi.fn((path: string) =>
      path === "/home" ? slow : Promise.resolve(usage(99, 100)),
    );
    const { result, rerender } = renderHook(
      ({ path }: { path: string }) => useDiskUsage(load, path),
      { initialProps: { path: "/home" } },
    );
    // Переключаемся на /var до ответа /home.
    rerender({ path: "/var" });
    await waitFor(() => expect(result.current).toEqual(usage(99, 100)));
    // Теперь опоздавший ответ /home приходит — он не должен перетереть /var.
    resolveSlow(usage(1, 1));
    await Promise.resolve();
    expect(result.current).toEqual(usage(99, 100));
  });

  it("ошибка загрузки деградирует в null (показатель скрыт)", async () => {
    const load: LoadDiskUsage = vi.fn(() => Promise.reject(new Error("statvfs failed")));
    const { result } = renderHook(() => useDiskUsage(load, "/home"));
    // Значение остаётся null (стартовое) — ошибка проглочена.
    await waitFor(() => expect(load).toHaveBeenCalled());
    expect(result.current).toBeNull();
  });

  it("null-ответ (недоступно) даёт null", async () => {
    const load: LoadDiskUsage = vi.fn(() => Promise.resolve(null));
    const { result } = renderHook(() => useDiskUsage(load, "/home"));
    await waitFor(() => expect(load).toHaveBeenCalled());
    expect(result.current).toBeNull();
  });
});
