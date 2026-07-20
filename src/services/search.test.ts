import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { PanelSource } from "@/types/panel";
import type { SearchQuery } from "@/types/search";
import { startSearch } from "./search";

const invokeMock = vi.mocked(invoke);
const listenMock = vi.mocked(listen);

const local: PanelSource = { kind: "local" };
const query: SearchQuery = {
  root: "/home",
  pattern: "*.rs",
  caseSensitive: false,
  mode: "glob",
  maxDepth: 10,
  maxResults: 100,
};

/** Захватывает обработчики событий по имени события. */
interface Listeners {
  hit?: (e: { payload: unknown }) => void;
  done?: (e: { payload: unknown }) => void;
  unlistenHit: ReturnType<typeof vi.fn>;
  unlistenDone: ReturnType<typeof vi.fn>;
}

function wireListeners(): Listeners {
  const l: Listeners = {
    unlistenHit: vi.fn(),
    unlistenDone: vi.fn(),
  };
  listenMock.mockImplementation(((event: string, handler: (e: { payload: unknown }) => void) => {
    if (event === "search://hit") {
      l.hit = handler;
      return Promise.resolve(l.unlistenHit);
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

describe("startSearch", () => {
  it("вызывает search_start с local-источником и query", async () => {
    wireListeners();
    await startSearch(local, query, { onHits: vi.fn(), onDone: vi.fn() });
    expect(invokeMock).toHaveBeenCalledWith(
      "search_start",
      expect.objectContaining({
        source: { kind: "local" },
        query,
        id: expect.stringMatching(/^search-/) as unknown as string,
      }),
    );
  });

  it("передаёт remote-источник с trustUnknown", async () => {
    wireListeners();
    const remote: PanelSource = { kind: "remote", alias: "web" };
    await startSearch(remote, query, { onHits: vi.fn(), onDone: vi.fn() });
    expect(invokeMock).toHaveBeenCalledWith(
      "search_start",
      expect.objectContaining({
        source: { kind: "remote", alias: "web", trustUnknown: true },
      }),
    );
  });

  it("маршрутизирует батчи в onHits только для своего id", async () => {
    const l = wireListeners();
    let capturedId = "";
    invokeMock.mockImplementation((_cmd, args) => {
      capturedId = (args as { id: string }).id;
      return Promise.resolve(undefined);
    });
    const onHits = vi.fn();
    await startSearch(local, query, { onHits, onDone: vi.fn() });

    // Событие с чужим id игнорируется.
    l.hit?.({ payload: { id: "other", hits: [{ path: "/x", name: "x", isDir: false }] } });
    expect(onHits).not.toHaveBeenCalled();

    // Событие со своим id доставляется.
    const hits = [{ path: "/a.rs", name: "a.rs", isDir: false }];
    l.hit?.({ payload: { id: capturedId, hits } });
    expect(onHits).toHaveBeenCalledWith(hits);
  });

  it("вызывает onDone и отписывается на событие done своего id", async () => {
    const l = wireListeners();
    let capturedId = "";
    invokeMock.mockImplementation((_cmd, args) => {
      capturedId = (args as { id: string }).id;
      return Promise.resolve(undefined);
    });
    const onDone = vi.fn();
    await startSearch(local, query, { onHits: vi.fn(), onDone });

    const done = {
      id: capturedId,
      matched: 2,
      truncated: false,
      cancelled: false,
      errors: [],
    };
    l.done?.({ payload: done });
    expect(onDone).toHaveBeenCalledWith(done);
    expect(l.unlistenHit).toHaveBeenCalled();
    expect(l.unlistenDone).toHaveBeenCalled();
  });

  it("handle.cancel вызывает search_cancel с тем же id", async () => {
    wireListeners();
    let capturedId = "";
    invokeMock.mockImplementation((_cmd, args) => {
      capturedId = (args as { id: string }).id;
      return Promise.resolve(undefined);
    });
    const handle = await startSearch(local, query, { onHits: vi.fn(), onDone: vi.fn() });
    await handle.cancel();
    expect(invokeMock).toHaveBeenCalledWith("search_cancel", { id: capturedId });
  });

  it("отписывается и пробрасывает ошибку, если search_start падает", async () => {
    const l = wireListeners();
    invokeMock.mockRejectedValueOnce(new Error("нет сессии"));
    await expect(
      startSearch(local, query, { onHits: vi.fn(), onDone: vi.fn() }),
    ).rejects.toThrow("нет сессии");
    expect(l.unlistenHit).toHaveBeenCalled();
    expect(l.unlistenDone).toHaveBeenCalled();
  });
});
