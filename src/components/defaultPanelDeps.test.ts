import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { openPath } from "@tauri-apps/plugin-opener";
import type { FileEntry } from "@/types/sftp";
import type { PanelSource } from "@/types/panel";
import { makeDefaultPanelDeps } from "./defaultPanelDeps";

vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({
  writeText: vi.fn(() => Promise.resolve()),
}));
vi.mock("@tauri-apps/plugin-opener", () => ({
  openPath: vi.fn(() => Promise.resolve()),
}));

const invokeMock = vi.mocked(invoke);
const writeTextMock = vi.mocked(writeText);
const openPathMock = vi.mocked(openPath);
const local: PanelSource = { kind: "local" };

function expectCopyCall(
  from: unknown,
  to: unknown,
  moveEntry: boolean,
): void {
  const call = invokeMock.mock.calls.find(
    ([command, payload]) =>
      command === "fs_copy_entry" &&
      (payload as { from?: { path?: string } }).from?.path ===
        (from as { path?: string }).path,
  );
  expect(call, `нет fs_copy_entry для ${(from as { path?: string }).path}`).toBeDefined();
  const [command, payload] = call!;
  expect(command).toBe("fs_copy_entry");
  expect(payload).toMatchObject({ from, to, moveEntry });
  expect(typeof (payload as { operationId?: unknown }).operationId).toBe("string");
}

function file(name: string, kind: FileEntry["kind"] = "file"): FileEntry {
  return {
    name,
    kind,
    size: 1,
    uid: null,
    gid: null,
    permissions: null,
    atime: null,
    mtime: null,
    birthtime: null,
  };
}

beforeEach(() => {
  invokeMock.mockReset();
  writeTextMock.mockReset();
  openPathMock.mockReset();
  openPathMock.mockReturnValue(Promise.resolve());
});

describe("makeDefaultPanelDeps", () => {
  it("проводит listMtpDevices/disconnectMtpDevice в fs-сервис (секция «Устройства» DiskSelector)", async () => {
    // Регрессия composition root: deps без listMtpDevices означали, что в
    // реальном приложении секция «Устройства» никогда не рендерится (тесты
    // DiskSelector этого не ловят — они подают собственные фейки).
    const deps = makeDefaultPanelDeps();
    expect(deps.listMtpDevices).toBeDefined();
    expect(deps.disconnectMtpDevice).toBeDefined();

    invokeMock.mockResolvedValueOnce({
      devices: [
        {
          id: "mtp-one",
          manufacturer: "OnePlus",
          model: "OnePlus 15",
          storages: [
            { id: 65537, label: "Внутренняя память", capacityBytes: 1, freeBytes: 0, readOnly: false },
          ],
        },
      ],
      inaccessible: [],
    });
    const listing = await deps.listMtpDevices!();
    expect(invokeMock).toHaveBeenCalledWith("mtp_list_devices");
    expect(listing.devices).toHaveLength(1);

    invokeMock.mockResolvedValueOnce(true);
    await expect(deps.disconnectMtpDevice!("mtp-one")).resolves.toBe(true);
    expect(invokeMock).toHaveBeenCalledWith("fs_mtp_disconnect", { deviceId: "mtp-one" });
  });

  it("loadDir делегирует в fs_local_list", async () => {
    invokeMock.mockResolvedValueOnce([file("a")]);
    const deps = makeDefaultPanelDeps();
    await expect(deps.loadDir(local, "/home")).resolves.toHaveLength(1);
    expect(invokeMock).toHaveBeenCalledWith("fs_local_list", { path: "/home" });
  });

  it("viewFile для local вызывает fs_local_view", async () => {
    invokeMock.mockResolvedValueOnce({ kind: "text", text: "x" });
    const deps = makeDefaultPanelDeps();
    await expect(deps.viewFile(local, "/f")).resolves.toEqual({ kind: "text", text: "x" });
  });

  it("viewFile для remote вызывает fs_remote_view", async () => {
    invokeMock.mockResolvedValueOnce({ kind: "text", text: "remote" });
    const deps = makeDefaultPanelDeps();
    await expect(deps.viewFile({ kind: "remote", alias: "web" }, "/f")).resolves.toEqual({
      kind: "text",
      text: "remote",
    });
    expect(invokeMock).toHaveBeenCalledWith("fs_remote_view", {
      alias: "web",
      path: "/f",
      user: null,
    });
  });

  it("viewFile для device отклоняется", async () => {
    const deps = makeDefaultPanelDeps();
    await expect(deps.viewFile({ kind: "device" }, "/f")).rejects.toThrow(
      "Просмотр недоступен",
    );
  });

  it("viewFile для MTP вызывает fs_mtp_view", async () => {
    invokeMock.mockResolvedValueOnce({ kind: "text", text: "mtp" });
    const deps = makeDefaultPanelDeps();
    const source: PanelSource = { kind: "mtp", deviceId: "phone", storageId: 1 };
    await expect(deps.viewFile(source, "/note.txt")).resolves.toEqual({ kind: "text", text: "mtp" });
    expect(invokeMock).toHaveBeenCalledWith("fs_mtp_view", {
      deviceId: "phone",
      storageId: 1,
      path: "/note.txt",
    });
  });

  it("openFileWithDefault для local вызывает системный opener", async () => {
    const deps = makeDefaultPanelDeps();
    await expect(deps.openFileWithDefault!(local, "/f.txt")).resolves.toBeUndefined();
    expect(openPathMock).toHaveBeenCalledWith("/f.txt");
  });

  it("openFileWithDefault для MTP отклоняется без доступа к opener", async () => {
    const deps = makeDefaultPanelDeps();
    const source: PanelSource = { kind: "mtp", deviceId: "phone", storageId: 1 };
    await expect(deps.openFileWithDefault!(source, "/f.txt")).rejects.toThrow(
      "локальных файлов",
    );
    expect(openPathMock).not.toHaveBeenCalled();
  });

  it("writeFile для local вызывает fs_local_write_text", async () => {
    invokeMock.mockResolvedValueOnce(undefined);
    const deps = makeDefaultPanelDeps();
    await deps.writeFile(local, "/f.txt", "текст");
    expect(invokeMock).toHaveBeenCalledWith("fs_local_write_text", {
      path: "/f.txt",
      contents: "текст",
    });
  });

  it("writeFile для remote отклоняется", async () => {
    const deps = makeDefaultPanelDeps();
    await expect(
      deps.writeFile({ kind: "remote", alias: "web" }, "/f.txt", "x"),
    ).rejects.toThrow("подключается позже");
  });

  it("writeFile для MTP отклоняется как read-only просмотр", async () => {
    const deps = makeDefaultPanelDeps();
    const source: PanelSource = { kind: "mtp", deviceId: "phone", storageId: 1 };
    await expect(deps.writeFile(source, "/f.txt", "x")).rejects.toThrow("режиме чтения");
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it("makeDir делегирует", async () => {
    invokeMock.mockResolvedValueOnce(undefined);
    const deps = makeDefaultPanelDeps();
    await deps.makeDir(local, "/d");
    expect(invokeMock).toHaveBeenCalledWith("fs_local_mkdir", { path: "/d" });
  });

  it("deletePath делегирует", async () => {
    invokeMock.mockResolvedValueOnce(undefined);
    const deps = makeDefaultPanelDeps();
    await deps.deletePath(local, "/f", false);
    expect(invokeMock).toHaveBeenCalledWith("fs_local_delete", { path: "/f" });
  });

  it("copyEntries файла вызывает fs_copy_entry", async () => {
    invokeMock.mockResolvedValueOnce(undefined);
    const deps = makeDefaultPanelDeps();
    await deps.copyEntries(local, local, "/from", "/to", [file("a.txt")], false);
    expectCopyCall({ kind: "local", path: "/from/a.txt" }, { kind: "local", path: "/to/a.txt" }, false);
  });

  it("copyEntries файла между remote и MTP строит mtp-endpoint", async () => {
    invokeMock.mockResolvedValueOnce(undefined);
    const deps = makeDefaultPanelDeps();
    const to: PanelSource = { kind: "mtp", deviceId: "phone", storageId: 2 };
    await deps.copyEntries({ kind: "remote", alias: "web" }, to, "/from", "/to", [file("a.txt")], false);
    expectCopyCall(
      { kind: "remote", path: "/from/a.txt", alias: "web" },
      { kind: "mtp", deviceId: "phone", storageId: 2, path: "/to/a.txt" },
      false,
    );
  });

  it("copyEntries директории копирует всё поддерево на любую глубину", async () => {
    // mkdir приёмника → list содержимого → mkdir вложенных → copy каждого файла
    invokeMock
      .mockResolvedValueOnce(undefined) // fs_local_mkdir /to/d
      .mockResolvedValueOnce([file("inner.txt"), file("sub", "directory")]) // fs_local_list /from/d
      .mockResolvedValueOnce(undefined) // fs_local_mkdir /to/d/sub
      .mockResolvedValueOnce([file("deep.txt")]) // fs_local_list /from/d/sub
      .mockResolvedValue(undefined); // fs_copy_entry × 2
    const deps = makeDefaultPanelDeps();
    await deps.copyEntries(local, local, "/from", "/to", [file("d", "directory")], false);

    expect(invokeMock).toHaveBeenCalledWith("fs_local_mkdir", { path: "/to/d" });
    expect(invokeMock).toHaveBeenCalledWith("fs_local_mkdir", { path: "/to/d/sub" });
    expect(invokeMock).toHaveBeenCalledWith("fs_local_list", { path: "/from/d" });
    expect(invokeMock).toHaveBeenCalledWith("fs_local_list", { path: "/from/d/sub" });
    // Файлы верхнего уровня и из вложенной поддиректории — оба скопированы.
    expectCopyCall(
      { kind: "local", path: "/from/d/inner.txt" },
      { kind: "local", path: "/to/d/inner.txt" },
      false,
    );
    expectCopyCall(
      { kind: "local", path: "/from/d/sub/deep.txt" },
      { kind: "local", path: "/to/d/sub/deep.txt" },
      false,
    );
    // Копирование источник не удаляет.
    expect(invokeMock).not.toHaveBeenCalledWith("fs_local_delete", expect.anything());
  });

  it("copyEntries move директории переносит файлы (move=true) и удаляет исходные папки", async () => {
    invokeMock
      .mockResolvedValueOnce(undefined) // fs_local_mkdir /to/d
      .mockResolvedValueOnce([file("a.txt"), file("sub", "directory")]) // fs_local_list /from/d
      .mockResolvedValueOnce(undefined) // fs_local_mkdir /to/d/sub
      .mockResolvedValueOnce([file("deep.txt")]) // fs_local_list /from/d/sub
      .mockResolvedValue(undefined); // fs_copy_entry × 2
    const deps = makeDefaultPanelDeps();
    await deps.copyEntries(local, local, "/from", "/to", [file("d", "directory")], true);

    // Файлы передаются с move=true (backend делает rename или copy+remove).
    expectCopyCall(
      { kind: "local", path: "/from/d/a.txt" },
      { kind: "local", path: "/to/d/a.txt" },
      true,
    );
    expectCopyCall(
      { kind: "local", path: "/from/d/sub/deep.txt" },
      { kind: "local", path: "/to/d/sub/deep.txt" },
      true,
    );
    // После полного успеха пакета удаляется исходная директория (один вызов
    // на верхний уровень: вложенные удалит рекурсивный fs_local_delete).
    expect(invokeMock).toHaveBeenCalledWith("fs_local_delete", { path: "/from/d" });
    expect(invokeMock).toHaveBeenCalledTimes(7);
  });

  it("copyEntries move директории при сбое передачи не удаляет источники", async () => {
    invokeMock
      .mockResolvedValueOnce(undefined) // fs_local_mkdir /to/d
      .mockResolvedValueOnce([file("a.txt")]) // fs_local_list /from/d
      .mockRejectedValueOnce(new Error("диск переполнен")); // fs_copy_entry
    const deps = makeDefaultPanelDeps();
    await expect(
      deps.copyEntries(local, local, "/from", "/to", [file("d", "directory")], true),
    ).rejects.toThrow("диск переполнен");

    // Источник сохранён: скелет директории не удалён при неудаче пакета.
    expect(invokeMock).not.toHaveBeenCalledWith("fs_local_delete", expect.anything());
  });

  it("copyEntries move пустой директории удаляет источник без файловых задач", async () => {
    invokeMock
      .mockResolvedValueOnce(undefined) // fs_local_mkdir /to/empty
      .mockResolvedValueOnce([]); // fs_local_list /from/empty
    const deps = makeDefaultPanelDeps();
    await deps.copyEntries(local, local, "/from", "/to", [file("empty", "directory")], true);

    expect(invokeMock).toHaveBeenCalledWith("fs_local_mkdir", { path: "/to/empty" });
    expect(invokeMock).not.toHaveBeenCalledWith("fs_copy_entry", expect.anything());
    expect(invokeMock).toHaveBeenCalledWith("fs_local_delete", { path: "/from/empty" });
  });

  it("setAttrs делегирует", async () => {
    invokeMock.mockResolvedValueOnce(undefined);
    const deps = makeDefaultPanelDeps();
    await deps.setAttrs(local, "/f", { mode: 0o644 });
    expect(invokeMock).toHaveBeenCalledWith("fs_local_set_attrs", {
      path: "/f",
      change: { mode: 0o644 },
    });
  });

  it("readLink делегирует", async () => {
    invokeMock.mockResolvedValueOnce("/target");
    const deps = makeDefaultPanelDeps();
    await expect(deps.readLink(local, "/link")).resolves.toBe("/target");
    expect(invokeMock).toHaveBeenCalledWith("fs_local_read_link", { path: "/link" });
  });

  it("renamePath делегирует (local и remote)", async () => {
    const deps = makeDefaultPanelDeps();
    invokeMock.mockResolvedValueOnce(undefined);
    await deps.renamePath(local, "/a", "/b");
    expect(invokeMock).toHaveBeenCalledWith("fs_local_rename", { from: "/a", to: "/b" });
    invokeMock.mockResolvedValueOnce(undefined);
    await deps.renamePath({ kind: "remote", alias: "web" }, "/x", "/y");
    expect(invokeMock).toHaveBeenCalledWith("fs_remote_rename", {
      alias: "web",
      from: "/x",
      to: "/y",
      user: null,
    });
  });

  it("не предоставляет prompt/confirm (их даёт менеджер через кастомные диалоги)", () => {
    const deps = makeDefaultPanelDeps();
    expect(deps.promptName).toBeUndefined();
    expect(deps.confirm).toBeUndefined();
  });

  it("trashPath для local делегирует в fs_local_trash", async () => {
    invokeMock.mockResolvedValueOnce(undefined);
    const deps = makeDefaultPanelDeps();
    await deps.trashPath(local, "/f");
    expect(invokeMock).toHaveBeenCalledWith("fs_local_trash", { path: "/f" });
  });

  it("trashPath для remote отклоняется (корзины по SFTP не существует)", async () => {
    const deps = makeDefaultPanelDeps();
    await expect(deps.trashPath({ kind: "remote", alias: "web" }, "/f")).rejects.toThrow(
      "Корзина недоступна",
    );
  });

  it("countEntries делегирует в fs_local_count_entries", async () => {
    invokeMock.mockResolvedValueOnce(4);
    const deps = makeDefaultPanelDeps();
    expect(deps.countEntries).toBeDefined();
    await expect(deps.countEntries!(local, "/home")).resolves.toBe(4);
    expect(invokeMock).toHaveBeenCalledWith("fs_local_count_entries", { path: "/home" });
  });

  it("checkWriteAccess делегирует в fs_local_check_write_access", async () => {
    const check = { writable: false, sticky: true, dirUid: 0, currentUid: 1000, isRoot: false };
    invokeMock.mockResolvedValueOnce(check);
    const deps = makeDefaultPanelDeps();
    expect(deps.checkWriteAccess).toBeDefined();
    await expect(deps.checkWriteAccess!(local, "/tmp")).resolves.toEqual(check);
    expect(invokeMock).toHaveBeenCalledWith("fs_local_check_write_access", { path: "/tmp" });
  });

  it("checkWriteAccess для remote не ходит на backend (permissive)", async () => {
    const deps = makeDefaultPanelDeps();
    await expect(
      deps.checkWriteAccess!({ kind: "remote", alias: "web" }, "/srv"),
    ).resolves.toEqual({
      writable: true,
      sticky: false,
      dirUid: null,
      currentUid: null,
      isRoot: false,
    });
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it("connect делегирует в ssh_connect", async () => {
    invokeMock.mockResolvedValueOnce({
      connected: true,
      hostKeyDecision: null,
      needsPassword: false,
    });
    const deps = makeDefaultPanelDeps();
    expect(deps.connect).toBeDefined();
    await expect(deps.connect!("web", true)).resolves.toEqual({
      connected: true,
      hostKeyDecision: null,
      needsPassword: false,
    });
    expect(invokeMock).toHaveBeenCalledWith("ssh_connect", {
      alias: "web",
      trustUnknown: true,
      userOverride: null,
      connectId: null,
    });
  });

  it("setPassword делегирует в ssh_set_password", async () => {
    invokeMock.mockResolvedValueOnce(undefined);
    const deps = makeDefaultPanelDeps();
    expect(deps.setPassword).toBeDefined();
    await deps.setPassword!("web", "s3cret");
    expect(invokeMock).toHaveBeenCalledWith("ssh_set_password", {
      alias: "web",
      password: "s3cret",
    });
  });

  it("cancelConnect делегирует в ssh_connect_cancel", async () => {
    invokeMock.mockResolvedValueOnce(true);
    const deps = makeDefaultPanelDeps();
    expect(deps.cancelConnect).toBeDefined();
    await expect(deps.cancelConnect!("connect-7")).resolves.toBe(true);
    expect(invokeMock).toHaveBeenCalledWith("ssh_connect_cancel", { connectId: "connect-7" });
  });

  it("remoteHomeDir делегирует в fs_remote_home_dir", async () => {
    invokeMock.mockResolvedValueOnce("/home/e.zenkin");
    const deps = makeDefaultPanelDeps();
    expect(deps.remoteHomeDir).toBeDefined();
    await expect(deps.remoteHomeDir!("eist_cruiser")).resolves.toBe("/home/e.zenkin");
    expect(invokeMock).toHaveBeenCalledWith("fs_remote_home_dir", {
      alias: "eist_cruiser",
      user: null,
    });
  });

  // Регрессия: смена пользователя (UserSelector) открывает отдельную сессию
  // по составному ключу (alias, user) — резолв home обязан идти именно в неё.
  // Раньше параметр user терялся, и панель/сайдбар получали ошибку сессии
  // (или home чужой сессии) вместо домашней директории выбранного пользователя.
  it("remoteHomeDir передаёт user override в fs_remote_home_dir", async () => {
    invokeMock.mockResolvedValueOnce("/root");
    const deps = makeDefaultPanelDeps();
    await expect(deps.remoteHomeDir!("eist_cruiser", "root")).resolves.toBe("/root");
    expect(invokeMock).toHaveBeenCalledWith("fs_remote_home_dir", {
      alias: "eist_cruiser",
      user: "root",
    });
  });

  it("localHomeDir делегирует в fs_home_dir", async () => {
    invokeMock.mockResolvedValueOnce("/home/e.zenkin");
    const deps = makeDefaultPanelDeps();
    expect(deps.localHomeDir).toBeDefined();
    await expect(deps.localHomeDir!()).resolves.toBe("/home/e.zenkin");
    expect(invokeMock).toHaveBeenCalledWith("fs_home_dir");
  });

  it("copyToClipboard делегирует в системный буфер обмена (writeText)", async () => {
    writeTextMock.mockResolvedValueOnce(undefined);
    const deps = makeDefaultPanelDeps();
    expect(deps.copyToClipboard).toBeDefined();
    await deps.copyToClipboard!("/home/egor/a.txt");
    expect(writeTextMock).toHaveBeenCalledWith("/home/egor/a.txt");
  });
});

describe("copyEntries: агрегированный прогресс", () => {
  it("планирует пакет, считает файлы и складывает байты", async () => {
    const { listen } = await import("@tauri-apps/api/event");
    const listenMock = vi.mocked(listen);
    listenMock.mockClear();
    type EventCallback = Parameters<typeof listen>[1];
    let emitProgress: EventCallback | null = null;
    listenMock.mockImplementation((_event, handler) => {
      emitProgress = handler;
      return Promise.resolve(() => {});
    });
    invokeMock.mockImplementation((command, payload) => {
      if (
        command === "fs_copy_entry" &&
        emitProgress !== null &&
        typeof payload === "object" &&
        payload !== null &&
        "operationId" in payload
      ) {
        const { operationId, to } = payload as {
          operationId: string;
          to: { path: string };
        };
        const progress = to.path.endsWith("a.txt")
          ? { transferred: 4, total: 10 }
          : { transferred: 5, total: 20 };
        emitProgress({
          event: "transfer://progress",
          id: 1,
          payload: { id: operationId, ...progress },
        });
      }
      return Promise.resolve(undefined);
    });

    const onStartBatch = vi.fn();
    const onFileStart = vi.fn();
    const onProgress = vi.fn();
    const onEnd = vi.fn();
    const deps = makeDefaultPanelDeps();
    await deps.copyEntries(
      local,
      local,
      "/from",
      "/to",
      [file("a.txt"), file("b.txt")],
      false,
      { onStartBatch, onFileStart, onProgress, onEnd },
    );

    expect(onStartBatch).toHaveBeenCalledWith(2, false);
    expect(onFileStart).toHaveBeenNthCalledWith(
      1,
      expect.stringMatching(/^transfer-/),
      "a.txt",
      1,
      2,
      false,
    );
    expect(onFileStart).toHaveBeenNthCalledWith(
      2,
      expect.stringMatching(/^transfer-/),
      "b.txt",
      2,
      2,
      false,
    );
    expect(onProgress).toHaveBeenNthCalledWith(1, expect.any(String), 4, 10);
    expect(onProgress).toHaveBeenNthCalledWith(2, expect.any(String), 15, 30);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });
});
