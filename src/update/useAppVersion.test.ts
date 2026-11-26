import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { getVersion } from "@tauri-apps/api/app";
import { useAppVersion } from "./useAppVersion";

const getVersionMock = vi.mocked(getVersion);

describe("useAppVersion", () => {
  beforeEach(() => {
    getVersionMock.mockReset();
  });

  it("загружает версию только после включения", async () => {
    getVersionMock.mockResolvedValueOnce("1.2.3");
    const { result, rerender } = renderHook(
      ({ enabled }: { enabled: boolean }) => useAppVersion(enabled),
      { initialProps: { enabled: false } },
    );

    expect(result.current).toBeNull();
    expect(getVersionMock).not.toHaveBeenCalled();

    rerender({ enabled: true });
    await waitFor(() => expect(result.current).toBe("1.2.3"));
    expect(getVersionMock).toHaveBeenCalledTimes(1);
  });

  it("не повторяет запрос после сбоя и остаётся в плейсхолдер-состоянии", async () => {
    getVersionMock.mockRejectedValueOnce(new Error("backend unavailable"));
    const { result, rerender } = renderHook(
      ({ enabled }: { enabled: boolean }) => useAppVersion(enabled),
      { initialProps: { enabled: true } },
    );

    await waitFor(() => expect(getVersionMock).toHaveBeenCalledTimes(1));
    expect(result.current).toBeNull();

    rerender({ enabled: true });
    expect(getVersionMock).toHaveBeenCalledTimes(1);
  });
});
