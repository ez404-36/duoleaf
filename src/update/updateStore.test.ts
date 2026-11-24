import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Update, type DownloadEvent } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import {
  checkForUpdate,
  installUpdate,
  resetUpdateStore,
} from "./updateStore";
import { check as checkActual } from "@tauri-apps/plugin-updater";

const checkMock = vi.mocked(checkActual);
const relaunchMock = vi.mocked(relaunch);

function makeUpdate(overrides: Partial<Update> = {}): Update {
  const update = new Update({
    rid: 1,
    currentVersion: "0.1.0",
    version: "0.2.0",
    body: "New feature",
    rawJson: {},
  });
  update.downloadAndInstall = vi.fn(
    (onEvent?: (progress: DownloadEvent) => void): Promise<void> => {
      onEvent?.({ event: "Started", data: { contentLength: 4 } });
      onEvent?.({ event: "Progress", data: { chunkLength: 3 } });
      onEvent?.({ event: "Finished" });
      return Promise.resolve();
    },
  );
  return Object.assign(update, overrides);
}

describe("updateStore", () => {
  beforeEach(() => {
    resetUpdateStore();
    checkMock.mockReset();
    relaunchMock.mockReset();
    relaunchMock.mockResolvedValue();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("сообщает об актуальной версии, когда updater вернул null", async () => {
    checkMock.mockResolvedValueOnce(null);
    await expect(checkForUpdate()).resolves.toEqual({ status: "up-to-date" });
    expect(checkMock).toHaveBeenCalledTimes(1);
  });

  it("сохраняет найденный релиз и доступные метаданные", async () => {
    const update = makeUpdate();
    checkMock.mockResolvedValueOnce(update);
    await expect(checkForUpdate()).resolves.toEqual({ status: "available" });
    expect(checkMock).toHaveBeenCalledTimes(1);
  });

  it("возвращает busy при повторной проверке в активной фазе", async () => {
    let resolveCheck: ((update: Update | null) => void) | undefined;
    checkMock.mockReturnValueOnce(
      new Promise<Update | null>((resolve) => {
        resolveCheck = resolve;
      }),
    );
    const first = checkForUpdate();
    await expect(checkForUpdate()).resolves.toEqual({ status: "busy" });
    resolveCheck?.(null);
    await expect(first).resolves.toEqual({ status: "up-to-date" });
  });

  it("трактовает отсутствие release-манифеста как актуальную версию, а не сбой", async () => {
    checkMock.mockRejectedValueOnce(new Error("Could not fetch a valid release"));
    await expect(checkForUpdate()).resolves.toEqual({ status: "up-to-date" });
  });

  it("скачивает найденное обновление и перезапускает приложение", async () => {
    const update = makeUpdate();
    const downloadMock = vi.fn<Update["downloadAndInstall"]>(() => Promise.resolve());
    update.downloadAndInstall = downloadMock;
    checkMock.mockResolvedValueOnce(update);
    await checkForUpdate();
    await installUpdate();
    expect(downloadMock).toHaveBeenCalledTimes(1);
    expect(relaunchMock).toHaveBeenCalledTimes(1);
  });

  it("после ошибки загрузки выполняет свежую проверку при повторной установке", async () => {
    const failed = makeUpdate();
    const retry = makeUpdate();
    const retryDownload = vi.fn(
      (onEvent?: (progress: DownloadEvent) => void): Promise<void> => {
        onEvent?.({ event: "Finished" });
        return Promise.resolve();
      },
    );
    retry.downloadAndInstall = retryDownload;
    checkMock
      .mockResolvedValueOnce(failed)
      .mockResolvedValueOnce(retry);
    const failedDownload = vi.fn(() => Promise.reject(new Error("offline")));
    failed.downloadAndInstall = failedDownload;
    await checkForUpdate();
    await installUpdate();
    await installUpdate();
    expect(failedDownload).toHaveBeenCalledTimes(1);
    expect(checkMock).toHaveBeenCalledTimes(2);
    expect(retryDownload).toHaveBeenCalledTimes(1);
    expect(relaunchMock).toHaveBeenCalledTimes(1);
  });

  it("не запускает вторую установку во время загрузки", async () => {
    const update = makeUpdate();
    const downloadMock = vi.fn(
      () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
    );
    update.downloadAndInstall = downloadMock;
    checkMock.mockResolvedValueOnce(update);
    await checkForUpdate();
    const first = installUpdate();
    await installUpdate();
    await first;
    expect(downloadMock).toHaveBeenCalledTimes(1);
    expect(relaunchMock).toHaveBeenCalledTimes(1);
  });
});
