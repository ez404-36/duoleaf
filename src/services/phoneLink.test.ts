import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { FsError } from "@/types/fsError";
import type { PhoneLinkStatus } from "@/types/phoneLink";
import {
  fetchPhoneDir,
  fetchPhoneFile,
  fetchPhoneLinkStatus,
  listenPhoneLinkEvents,
  setPhoneLinkRoot,
  startPhoneLink,
  stopPhoneLink,
} from "./phoneLink";

const invokeMock = vi.mocked(invoke);
const listenMock = vi.mocked(listen);

const runningStatus: PhoneLinkStatus = {
  running: true,
  port: 53123,
  host: "pc",
  root: "/home/user",
  idleSecs: 4,
  tlsFingerprint: "a".repeat(64),
  endpoints: [
    {
      ip: "192.168.1.42",
      port: 53123,
      url: "http://192.168.1.42:53123/#tk=AbCdEf",
      qrSvg: "<svg/>",
    },
  ],
};

beforeEach(() => {
  invokeMock.mockReset();
  listenMock.mockReset();
  invokeMock.mockResolvedValue(undefined);
});

describe("startPhoneLink", () => {
  it("вызывает phone_link_start с корнем и возвращает статус", async () => {
    invokeMock.mockResolvedValueOnce(runningStatus);
    const status = await startPhoneLink("/home/user");
    expect(invokeMock).toHaveBeenCalledWith("phone_link_start", { root: "/home/user" });
    expect(status).toEqual(runningStatus);
  });

  it("нормализует реджект в FsError", async () => {
    invokeMock.mockRejectedValueOnce({ code: "phoneLinkNoNetwork", params: {}, message: "x" });
    await expect(startPhoneLink("/home")).rejects.toBeInstanceOf(FsError);
  });

  it("отвергает некорректный статус без as-каста", async () => {
    invokeMock.mockResolvedValueOnce({ running: "yes" });
    await expect(startPhoneLink("/home")).rejects.toThrow("некорректный статус");
  });
});

describe("stopPhoneLink / fetchPhoneLinkStatus / setPhoneLinkRoot", () => {
  it("stop вызывает phone_link_stop", async () => {
    await stopPhoneLink();
    expect(invokeMock).toHaveBeenCalledWith("phone_link_stop");
  });

  it("status валидирует payload", async () => {
    invokeMock.mockResolvedValueOnce({
      running: false,
      port: null,
      host: "pc",
      root: null,
      idleSecs: 0,
      tlsFingerprint: null,
      endpoints: [],
    });
    const status = await fetchPhoneLinkStatus();
    expect(status.running).toBe(false);
  });

  it("set_root передаёт путь и возвращает обновлённый статус", async () => {
    invokeMock.mockResolvedValueOnce({ ...runningStatus, root: "/tmp/next" });
    const status = await setPhoneLinkRoot("/tmp/next");
    expect(invokeMock).toHaveBeenCalledWith("phone_link_set_root", { root: "/tmp/next" });
    expect(status.root).toBe("/tmp/next");
  });

  it("status с некорректным endpoints отвергается", async () => {
    invokeMock.mockResolvedValueOnce({ ...runningStatus, endpoints: [{ ip: 1 }] });
    await expect(fetchPhoneLinkStatus()).rejects.toThrow("некорректный статус");
  });
});

describe("listenPhoneLinkEvents", () => {
  it("доставляет валидные события и отбрасывает мусор", async () => {
    const unlisten = vi.fn();
    let handler: ((e: { payload: unknown }) => void) | undefined;
    listenMock.mockImplementation(
      (_event, h) => {
        handler = h as (e: { payload: unknown }) => void;
        return Promise.resolve(unlisten);
      },
    );
    const onEvent = vi.fn();
    const off = await listenPhoneLinkEvents(onEvent);

    expect(listenMock).toHaveBeenCalledWith("phoneLink://event", expect.any(Function));
    handler?.({ payload: { kind: "uploadDone", id: "a1", name: "f.bin", finalName: "f.bin", bytes: 10 } });
    expect(onEvent).toHaveBeenCalledWith({
      kind: "uploadDone",
      id: "a1",
      name: "f.bin",
      finalName: "f.bin",
      bytes: 10,
    });

    onEvent.mockClear();
    handler?.({ payload: { kind: "uploadDone", id: 42 } });
    handler?.({ payload: null });
    expect(onEvent).not.toHaveBeenCalled();

    off();
    expect(unlisten).toHaveBeenCalled();
  });

  it("новые phone-события проходят guard", async () => {
    let handler: ((e: { payload: unknown }) => void) | undefined;
    listenMock.mockImplementation(
      (_event, h) => {
        handler = h as (e: { payload: unknown }) => void;
        return Promise.resolve(vi.fn());
      },
    );
    const onEvent = vi.fn();
    await listenPhoneLinkEvents(onEvent);

    handler?.({
      payload: {
        kind: "phoneDirListed",
        root: "Camera",
        dirs: { "": [{ name: "a.jpg", kind: "file", size: 1 }] },
      },
    });
    expect(onEvent).toHaveBeenLastCalledWith({
      kind: "phoneDirListed",
      root: "Camera",
      dirs: { "": [{ name: "a.jpg", kind: "file", size: 1 }] },
    });

    handler?.({ payload: { kind: "phoneFileRequested", requestId: "r1", path: "a.jpg" } });
    expect(onEvent).toHaveBeenLastCalledWith({
      kind: "phoneFileRequested",
      requestId: "r1",
      path: "a.jpg",
    });

    // Мусорные phone-события отбрасываются.
    onEvent.mockClear();
    handler?.({ payload: { kind: "phoneDirListed", root: 42 } });
    handler?.({ payload: { kind: "phoneFileRequested", requestId: "r2" } });
    expect(onEvent).not.toHaveBeenCalled();
  });
});

describe("fetchPhoneDir / fetchPhoneFile", () => {
  it("fetchPhoneDir возвращает снимок", async () => {
    const snapshot = {
      root: "Camera",
      ts: 100,
      dirs: { "": [{ name: "a.jpg", kind: "file", size: 5 }] },
    };
    invokeMock.mockResolvedValueOnce(snapshot);
    expect(await fetchPhoneDir()).toEqual(snapshot);
  });

  it("fetchPhoneDir возвращает null для пустого ответа", async () => {
    invokeMock.mockResolvedValueOnce(null);
    expect(await fetchPhoneDir()).toBeNull();
  });

  it("fetchPhoneDir отвергает некорректный снимок", async () => {
    invokeMock.mockResolvedValueOnce({ root: 42 });
    await expect(fetchPhoneDir()).rejects.toThrow("некорректный снимок");
  });

  it("fetchPhoneFile конвертирует number[] в Uint8Array", async () => {
    invokeMock.mockResolvedValueOnce([1, 2, 3]);
    const bytes = await fetchPhoneFile("a.jpg");
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(Array.from(bytes)).toEqual([1, 2, 3]);
    expect(invokeMock).toHaveBeenCalledWith("phone_link_fetch_phone_file", { path: "a.jpg" });
  });

  it("fetchPhoneFile отвергает некорректный ответ", async () => {
    invokeMock.mockResolvedValueOnce("binary");
    await expect(fetchPhoneFile("a.jpg")).rejects.toThrow("некорректный ответ");
  });
});
