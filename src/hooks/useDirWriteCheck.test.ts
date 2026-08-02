import { describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { useDirWriteCheck } from "./useDirWriteCheck";
import type { LoadDirWriteCheck } from "./useDirWriteCheck";
import type { DirWriteCheck } from "@/services/fs";
import type { PanelSource } from "@/types/panel";

const local: PanelSource = { kind: "local" };
const remote: PanelSource = { kind: "remote", alias: "web" };

const checkOf = (over: Partial<DirWriteCheck> = {}): DirWriteCheck => ({
  writable: true,
  sticky: false,
  dirUid: 1000,
  currentUid: 1000,
  isRoot: false,
  ...over,
});

describe("useDirWriteCheck", () => {
  it("загружает проверку при монтировании", async () => {
    const load: LoadDirWriteCheck = vi.fn(() => Promise.resolve(checkOf()));
    const { result } = renderHook(() => useDirWriteCheck(load, local, "/home"));
    await waitFor(() => expect(result.current).toEqual(checkOf()));
    expect(load).toHaveBeenCalledWith(local, "/home");
  });

  it("без загрузчика возвращает null и не запрашивает", () => {
    const { result } = renderHook(() => useDirWriteCheck(undefined, local, "/home"));
    expect(result.current).toBeNull();
  });

  it("перезапрашивает при смене пути", async () => {
    const load = vi.fn((_source: PanelSource, path: string) =>
      Promise.resolve(path === "/ro" ? checkOf({ writable: false }) : checkOf()),
    );
    const { result, rerender } = renderHook(
      ({ path }: { path: string }) => useDirWriteCheck(load, local, path),
      { initialProps: { path: "/home" } },
    );
    await waitFor(() => expect(result.current).toEqual(checkOf()));
    rerender({ path: "/ro" });
    await waitFor(() => expect(result.current).toEqual(checkOf({ writable: false })));
    expect(load).toHaveBeenCalledWith(local, "/home");
    expect(load).toHaveBeenCalledWith(local, "/ro");
  });

  it("перезапрашивает при смене источника", async () => {
    const load = vi.fn((source: PanelSource) =>
      Promise.resolve(
        source.kind === "local"
          ? checkOf({ writable: false })
          : checkOf({ dirUid: null, currentUid: null }),
      ),
    );
    const initialProps: { source: PanelSource } = { source: local };
    const { result, rerender } = renderHook(
      ({ source }: { source: PanelSource }) => useDirWriteCheck(load, source, "/x"),
      { initialProps },
    );
    await waitFor(() => expect(result.current).toEqual(checkOf({ writable: false })));
    rerender({ source: remote });
    await waitFor(() =>
      expect(result.current).toEqual(checkOf({ dirUid: null, currentUid: null })),
    );
  });

  it("последний запрос побеждает: устаревший ответ не перетирает свежий", async () => {
    // Первый (медленный) запрос для /home резолвится ПОСЛЕ второго (/var).
    let resolveSlow: (v: DirWriteCheck) => void = () => {};
    const slow = new Promise<DirWriteCheck>((r) => {
      resolveSlow = r;
    });
    const fresh = checkOf({ writable: false });
    const load = vi.fn((_source: PanelSource, path: string) =>
      path === "/home" ? slow : Promise.resolve(fresh),
    );
    const { result, rerender } = renderHook(
      ({ path }: { path: string }) => useDirWriteCheck(load, local, path),
      { initialProps: { path: "/home" } },
    );
    rerender({ path: "/var" });
    await waitFor(() => expect(result.current).toEqual(fresh));
    // Опоздавший ответ /home не должен перетереть актуальный /var.
    resolveSlow(checkOf({ writable: true, sticky: true }));
    await Promise.resolve();
    expect(result.current).toEqual(fresh);
  });

  it("сбрасывает результат при смене пути, пока грузится новый", async () => {
    // Права read-only каталога не должны «залипать» на следующем каталоге.
    let resolvePending: (v: DirWriteCheck) => void = () => {};
    const pending = new Promise<DirWriteCheck>((r) => {
      resolvePending = r;
    });
    const readOnly = checkOf({ writable: false });
    const load = vi.fn((_source: PanelSource, path: string) =>
      path === "/ro" ? Promise.resolve(readOnly) : pending,
    );
    const { result, rerender } = renderHook(
      ({ path }: { path: string }) => useDirWriteCheck(load, local, path),
      { initialProps: { path: "/ro" } },
    );
    await waitFor(() => expect(result.current).toEqual(readOnly));
    rerender({ path: "/rw" });
    expect(result.current).toBeNull();
    resolvePending(checkOf());
    await waitFor(() => expect(result.current).toEqual(checkOf()));
  });

  it("ошибка загрузки деградирует в null (permissive)", async () => {
    const load: LoadDirWriteCheck = vi.fn(() => Promise.reject(new Error("stat failed")));
    const { result } = renderHook(() => useDirWriteCheck(load, local, "/home"));
    await waitFor(() => expect(load).toHaveBeenCalled());
    expect(result.current).toBeNull();
  });

  it("ошибка после успеха тоже сбрасывает в null, а не оставляет старые права", async () => {
    const readOnly = checkOf({ writable: false });
    const load = vi.fn((_source: PanelSource, path: string) =>
      path === "/ro" ? Promise.resolve(readOnly) : Promise.reject(new Error("исчез путь")),
    );
    const { result, rerender } = renderHook(
      ({ path }: { path: string }) => useDirWriteCheck(load, local, path),
      { initialProps: { path: "/ro" } },
    );
    await waitFor(() => expect(result.current).toEqual(readOnly));
    rerender({ path: "/gone" });
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    expect(result.current).toBeNull();
  });

  it("смена ссылки загрузчика перезапрашивает", async () => {
    const first = vi.fn(() => Promise.resolve(checkOf()));
    const second = vi.fn(() => Promise.resolve(checkOf({ sticky: true })));
    const { result, rerender } = renderHook(
      ({ load }: { load: LoadDirWriteCheck }) => useDirWriteCheck(load, local, "/home"),
      { initialProps: { load: first } },
    );
    await waitFor(() => expect(result.current).toEqual(checkOf()));
    rerender({ load: second });
    await waitFor(() => expect(result.current).toEqual(checkOf({ sticky: true })));
  });
});
