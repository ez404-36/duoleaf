import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { PanelSource } from "@/types/panel";
import { startDirSize } from "./dirSize";

const invokeMock = vi.mocked(invoke);
const listenMock = vi.mocked(listen);

const local: PanelSource = { kind: "local" };

/** Захватывает обработчики событий по имени события. */
interface Listeners {
  progress?: (e: { payload: unknown }) => void;
  done?: (e: { payload: unknown }) => void;
  unlistenProgress: ReturnType<typeof vi.fn>;
  unlistenDone: ReturnType<typeof vi.fn>;
}

function wireListeners(): Listeners {
  const l: Listeners = {
    unlistenProgress: vi.fn(),
    unlistenDone: vi.fn(),
  };
  listenMock.mockImplementation(((event: string, handler: (e: { payload: unknown }) => void) => {
    if (event === "dirSize://progress") {
      l.progress = handler;
      return Promise.resolve(l.unlistenProgress);
    }
    l.done = handler;
    return Promise.resolve(l.unlistenDone);
  }) as unknown as typeof listen);
  return l;
}

beforeEach(() => {
  invokeMock.mockReset();
  listenMock.mockReset();
  invokeMock.mockResolvedValue(undefined);
});

describe("startDirSize", () => {
  it("вызывает dir_size_start с local-источником и path", async () => {
    wireListeners();
    await startDirSize(local, "/home", { onProgress: vi.fn(), onDone: vi.fn() });
    expect(invokeMock).toHaveBeenCalledWith(
      "dir_size_start",
      expect.objectContaining({
        source: { kind: "local" },
        path: "/home",
        id: expect.stringMatching(/^dirsize-/) as unknown as string,
      }),
    );
  });

  it("передаёт remote-источник с trustUnknown", async () => {
    wireListeners();
    const remote: PanelSource = { kind: "remote", alias: "web" };
    await startDirSize(remote, "/srv", { onProgress: vi.fn(), onDone: vi.fn() });
    expect(invokeMock).toHaveBeenCalledWith(
      "dir_size_start",
      expect.objectContaining({
        source: { kind: "remote", alias: "web", trustUnknown: true, user: null },
      }),
    );
  });

  it("маршрутизирует прогресс в onProgress только для своего id", async () => {
    const l = wireListeners();
    let capturedId = "";
    invokeMock.mockImplementation((_cmd, args) => {
      capturedId = (args as { id: string }).id;
      return Promise.resolve(undefined);
    });
    const onProgress = vi.fn();
    await startDirSize(local, "/home", { onProgress, onDone: vi.fn() });

    // Событие с чужим id игнорируется.
    l.progress?.({ payload: { id: "other", bytes: 1, entries: 1 } });
    expect(onProgress).not.toHaveBeenCalled();

    // Событие со своим id доставляется.
    const progress = { id: capturedId, bytes: 100, entries: 3 };
    l.progress?.({ payload: progress });
    expect(onProgress).toHaveBeenCalledWith(progress);
  });

  it("вызывает onDone и отписывается на событие done своего id", async () => {
    const l = wireListeners();
    let capturedId = "";
    invokeMock.mockImplementation((_cmd, args) => {
      capturedId = (args as { id: string }).id;
      return Promise.resolve(undefined);
    });
    const onDone = vi.fn();
    await startDirSize(local, "/home", { onProgress: vi.fn(), onDone });

    const done = {
      id: capturedId,
      bytes: 2048,
      entries: 10,
      cancelled: false,
      errors: [],
    };
    l.done?.({ payload: done });
    expect(onDone).toHaveBeenCalledWith(done);
    expect(l.unlistenProgress).toHaveBeenCalled();
    expect(l.unlistenDone).toHaveBeenCalled();
  });

  it("handle.cancel вызывает dir_size_cancel с тем же id", async () => {
    wireListeners();
    let capturedId = "";
    invokeMock.mockImplementation((_cmd, args) => {
      capturedId = (args as { id: string }).id;
      return Promise.resolve(undefined);
    });
    const handle = await startDirSize(local, "/home", { onProgress: vi.fn(), onDone: vi.fn() });
    await handle.cancel();
    expect(invokeMock).toHaveBeenCalledWith("dir_size_cancel", { id: capturedId });
  });

  it("отписывается и пробрасывает ошибку, если dir_size_start падает", async () => {
    const l = wireListeners();
    invokeMock.mockRejectedValueOnce(new Error("нет сессии"));
    await expect(
      startDirSize(local, "/home", { onProgress: vi.fn(), onDone: vi.fn() }),
    ).rejects.toThrow("нет сессии");
    expect(l.unlistenProgress).toHaveBeenCalled();
    expect(l.unlistenDone).toHaveBeenCalled();
  });
});
