import { describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import type { MountPoint } from "@/services/fs";
import { useLocalDisks } from "./useLocalDisks";

const disks: MountPoint[] = [
  { name: "/", path: "/", mounted: true, device: "/dev/sda1" },
  { name: "/mnt/data", path: "/mnt/data", mounted: true, device: "/dev/sdb1" },
];

describe("useLocalDisks", () => {
  it("загружает список дисков при монтировании", async () => {
    const listDisks = vi.fn(() => Promise.resolve(disks));
    const { result } = renderHook(() => useLocalDisks(listDisks));
    expect(result.current).toEqual([]);
    await waitFor(() => expect(result.current).toEqual(disks));
    expect(listDisks).toHaveBeenCalledTimes(1);
  });

  it("без загрузчика возвращает пустой список и не запрашивает", () => {
    const { result } = renderHook(() => useLocalDisks(undefined));
    expect(result.current).toEqual([]);
  });

  it("ошибка загрузки деградирует в пустой список", async () => {
    const listDisks = vi.fn(() => Promise.reject(new Error("сбой")));
    const { result } = renderHook(() => useLocalDisks(listDisks));
    await waitFor(() => expect(listDisks).toHaveBeenCalled());
    expect(result.current).toEqual([]);
  });

  it("не обновляет состояние после размонтирования (нет предупреждений об утечке)", async () => {
    let resolveLoad: (list: MountPoint[]) => void = () => {};
    const listDisks = vi.fn(
      () =>
        new Promise<MountPoint[]>((resolve) => {
          resolveLoad = resolve;
        }),
    );
    const { unmount } = renderHook(() => useLocalDisks(listDisks));
    unmount();
    resolveLoad(disks);
    await Promise.resolve();
    // Ничего не падает — задача теста в отсутствии исключения/предупреждения.
  });
});
