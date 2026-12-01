import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { FsError } from "@/types/fsError";
import type { DuoleafLinkStatus } from "@/types/duoleafLink";
import {
  fetchDeviceDir,
  fetchDeviceFile,
  fetchDuoleafLinkStatus,
  listenDuoleafLinkEvents,
  setDuoleafLinkRoot,
  startDuoleafLink,
  stopDuoleafLink,
} from "./duoleafLink";

const invokeMock = vi.mocked(invoke);
const listenMock = vi.mocked(listen);

const runningStatus: DuoleafLinkStatus = {
  running: true,
  port: 53123,
  host: "pc",
  root: "/home/user",
  tvPairingCode: "ABCD-EFGH",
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

describe("startDuoleafLink", () => {
  it("вызывает duoleaf_link_start с корнем и возвращает статус", async () => {
    invokeMock.mockResolvedValueOnce(runningStatus);
    const status = await startDuoleafLink("/home/user");
    // Порт не задан → null → backend Option=None → bind на 0 (ОС сама).
    expect(invokeMock).toHaveBeenCalledWith("duoleaf_link_start", {
      root: "/home/user",
      port: null,
    });
    expect(status).toEqual(runningStatus);
  });

  it("передаёт явный порт в duoleaf_link_start", async () => {
    invokeMock.mockResolvedValueOnce(runningStatus);
    await startDuoleafLink("/home/user", 46000);
    expect(invokeMock).toHaveBeenCalledWith("duoleaf_link_start", {
      root: "/home/user",
      port: 46000,
    });
  });

  it("нормализует реджект в FsError", async () => {
    invokeMock.mockRejectedValueOnce({ code: "duoleafLinkNoNetwork", params: {}, message: "x" });
    await expect(startDuoleafLink("/home")).rejects.toBeInstanceOf(FsError);
  });

  it("отвергает некорректный статус без as-каста", async () => {
    invokeMock.mockResolvedValueOnce({ running: "yes" });
    await expect(startDuoleafLink("/home")).rejects.toThrow("некорректный статус");
  });
});

describe("stopDuoleafLink / fetchDuoleafLinkStatus / setDuoleafLinkRoot", () => {
  it("stop вызывает duoleaf_link_stop", async () => {
    await stopDuoleafLink();
    expect(invokeMock).toHaveBeenCalledWith("duoleaf_link_stop");
  });

  it("status валидирует payload", async () => {
    invokeMock.mockResolvedValueOnce({
      running: false,
      port: null,
      host: "pc",
      root: null,
      tvPairingCode: null,
      idleSecs: 0,
      tlsFingerprint: null,
      endpoints: [],
    });
    const status = await fetchDuoleafLinkStatus();
    expect(status.running).toBe(false);
  });

  it("set_root передаёт путь и возвращает обновлённый статус", async () => {
    invokeMock.mockResolvedValueOnce({ ...runningStatus, root: "/tmp/next" });
    const status = await setDuoleafLinkRoot("/tmp/next");
    expect(invokeMock).toHaveBeenCalledWith("duoleaf_link_set_root", { root: "/tmp/next" });
    expect(status.root).toBe("/tmp/next");
  });

  it("status с некорректным endpoints отвергается", async () => {
    invokeMock.mockResolvedValueOnce({ ...runningStatus, endpoints: [{ ip: 1 }] });
    await expect(fetchDuoleafLinkStatus()).rejects.toThrow("некорректный статус");
  });
});

describe("listenDuoleafLinkEvents", () => {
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
    const off = await listenDuoleafLinkEvents(onEvent);

    expect(listenMock).toHaveBeenCalledWith("duoleafLink://event", expect.any(Function));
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
    await listenDuoleafLinkEvents(onEvent);

    handler?.({
      payload: {
        kind: "deviceDirListed",
        root: "Camera",
        dirs: { "": [{ name: "a.jpg", kind: "file", size: 1 }] },
      },
    });
    expect(onEvent).toHaveBeenLastCalledWith({
      kind: "deviceDirListed",
      root: "Camera",
      dirs: { "": [{ name: "a.jpg", kind: "file", size: 1 }] },
    });

    handler?.({ payload: { kind: "deviceFileRequested", requestId: "r1", path: "a.jpg" } });
    expect(onEvent).toHaveBeenLastCalledWith({
      kind: "deviceFileRequested",
      requestId: "r1",
      path: "a.jpg",
    });

    // Мусорные phone-события отбрасываются.
    onEvent.mockClear();
    handler?.({ payload: { kind: "deviceDirListed", root: 42 } });
    handler?.({ payload: { kind: "deviceFileRequested", requestId: "r2" } });
    expect(onEvent).not.toHaveBeenCalled();
  });
});

describe("fetchDeviceDir / fetchDeviceFile", () => {
  it("fetchDeviceDir возвращает снимок", async () => {
    const snapshot = {
      root: "Camera",
      ts: 100,
      dirs: { "": [{ name: "a.jpg", kind: "file", size: 5 }] },
    };
    invokeMock.mockResolvedValueOnce(snapshot);
    expect(await fetchDeviceDir()).toEqual(snapshot);
  });

  it("fetchDeviceDir возвращает null для пустого ответа", async () => {
    invokeMock.mockResolvedValueOnce(null);
    expect(await fetchDeviceDir()).toBeNull();
  });

  it("fetchDeviceDir отвергает некорректный снимок", async () => {
    invokeMock.mockResolvedValueOnce({ root: 42 });
    await expect(fetchDeviceDir()).rejects.toThrow("некорректный снимок");
  });

  it("fetchDeviceFile конвертирует number[] в Uint8Array", async () => {
    invokeMock.mockResolvedValueOnce([1, 2, 3]);
    const bytes = await fetchDeviceFile("a.jpg");
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(Array.from(bytes)).toEqual([1, 2, 3]);
    expect(invokeMock).toHaveBeenCalledWith("duoleaf_link_fetch_device_file", { path: "a.jpg" });
  });

  it("fetchDeviceFile отвергает некорректный ответ", async () => {
    invokeMock.mockResolvedValueOnce("binary");
    await expect(fetchDeviceFile("a.jpg")).rejects.toThrow("некорректный ответ");
  });
});
