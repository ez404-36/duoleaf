import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { FileEntry } from "@/types/sftp";
import { SUGGEST_DEBOUNCE_MS, usePathSuggestions } from "./usePathSuggestions";

function dir(name: string): FileEntry {
  return {
    name,
    kind: "directory",
    size: null,
    uid: null,
    gid: null,
    permissions: null,
    atime: null,
    mtime: null,
    birthtime: null,
  };
}

/** Прокручивает дебаунс и флашит микрозадачи промисов детерминированно. */
async function flush(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(SUGGEST_DEBOUNCE_MS);
  });
}

describe("usePathSuggestions", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("disabled → пустой список, listDir не вызывается", async () => {
    const listDir = vi.fn(() => Promise.resolve([dir("a")]));
    const { result } = renderHook(() => usePathSuggestions(listDir, "/var/l", false));
    await flush();
    expect(result.current).toEqual([]);
    expect(listDir).not.toHaveBeenCalled();
  });

  it("относительный путь → пустой список без листинга", async () => {
    const listDir = vi.fn(() => Promise.resolve([dir("a")]));
    const { result } = renderHook(() => usePathSuggestions(listDir, "var/l", true));
    await flush();
    expect(result.current).toEqual([]);
    expect(listDir).not.toHaveBeenCalled();
  });

  it("листает набранную директорию и фильтрует по leaf после дебаунса", async () => {
    const listDir = vi.fn(() => Promise.resolve([dir("log"), dir("lib"), dir("cache")]));
    const { result } = renderHook(() => usePathSuggestions(listDir, "/var/l", true));
    expect(listDir).not.toHaveBeenCalled(); // до дебаунса
    await flush();
    expect(listDir).toHaveBeenCalledWith("/var");
    expect(result.current).toEqual(["lib", "log"]);
  });

  it("ошибка листинга → пустой список, без броска", async () => {
    const listDir = vi.fn(() => Promise.reject(new Error("EACCES")));
    const { result } = renderHook(() => usePathSuggestions(listDir, "/root/x", true));
    await flush();
    expect(result.current).toEqual([]);
  });

  it("дебаунс: быстрая перепечатка листает только последнюю директорию", async () => {
    const listDir = vi.fn(() => Promise.resolve([dir("x")]));
    const { rerender } = renderHook(({ d }) => usePathSuggestions(listDir, d, true), {
      initialProps: { d: "/a/" },
    });
    // Меняем draft до истечения дебаунса — предыдущий таймер отменяется.
    rerender({ d: "/b/" });
    rerender({ d: "/c/" });
    await flush();
    expect(listDir).toHaveBeenCalledTimes(1);
    expect(listDir).toHaveBeenCalledWith("/c");
  });

  it("устаревший ответ не затирает свежий (latest-wins)", async () => {
    let resolveFirst: ((v: FileEntry[]) => void) | null = null;
    const listDir = vi
      .fn<(dir: string) => Promise<FileEntry[]>>()
      .mockImplementationOnce(
        () =>
          new Promise<FileEntry[]>((res) => {
            resolveFirst = res;
          }),
      )
      .mockImplementationOnce(() => Promise.resolve([dir("fresh")]));

    const { result, rerender } = renderHook(({ d }) => usePathSuggestions(listDir, d, true), {
      initialProps: { d: "/one/" },
    });
    // Запускаем первый (медленный, «висящий») листинг.
    await flush();
    // Меняем draft → второй листинг завершается сразу.
    rerender({ d: "/two/" });
    await flush();
    expect(result.current).toEqual(["fresh"]);
    // Теперь приходит устаревший ответ первого запроса — он игнорируется.
    await act(async () => {
      resolveFirst?.([dir("stale")]);
      await Promise.resolve();
    });
    expect(result.current).toEqual(["fresh"]);
  });
});
