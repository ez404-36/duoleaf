import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));
import type { FileEntry } from "@/types/sftp";
import type { PanelSource } from "@/types/panel";
import { FsError } from "@/types/fsError";
import {
  PERMISSIVE_WRITE_CHECK,
  checkWriteAccess,
  copyEntry,
  countEntries,
  createFile,
  isTransferProgress,
  listenTransferProgress,
  newTransferOperationId,
  writeTextFile,
  deletePath,
  diskUsage,
  endpointOf,
  homeDir,
  listDir,
  localDisks,
  makeDir,
  mountDisk,
  unmountDisk,
  readLink,
  remoteHomeDir,
  renamePath,
  setAttrs,
  statPath,
  trashPath,
  disconnectMtpDevice,
  listMtpDevices,
  viewLocalFile,
  viewMtpFile,
  viewRemoteFile,
} from "./fs";

const invokeMock = vi.mocked(invoke);
const local: PanelSource = { kind: "local" };
const remote: PanelSource = { kind: "remote", alias: "web" };

const entry: FileEntry = {
  name: "f",
  kind: "file",
  size: 1,
  uid: null,
  gid: null,
  permissions: null,
  atime: null,
  mtime: null,
  birthtime: null,
};

beforeEach(() => {
  invokeMock.mockReset();
  vi.mocked(listen).mockReset();
});

describe("listDir", () => {
  it("local вызывает fs_local_list", async () => {
    invokeMock.mockResolvedValueOnce([entry]);
    await expect(listDir(local, "/home")).resolves.toEqual([entry]);
    expect(invokeMock).toHaveBeenCalledWith("fs_local_list", { path: "/home" });
  });

  it("remote вызывает fs_remote_list с trustUnknown", async () => {
    invokeMock.mockResolvedValueOnce([entry]);
    await listDir(remote, "/srv");
    expect(invokeMock).toHaveBeenCalledWith("fs_remote_list", {
      alias: "web",
      path: "/srv",
      trustUnknown: true,
      user: null,
    });
  });

  it("бросает при некорректных данных", async () => {
    invokeMock.mockResolvedValueOnce([{ bad: 1 }]);
    await expect(listDir(local, "/x")).rejects.toThrow("неожиданного формата");
  });

  it("бросает при не-массиве", async () => {
    invokeMock.mockResolvedValueOnce("nope");
    await expect(listDir(local, "/x")).rejects.toThrow("неожиданного формата");
  });
});

describe("countEntries", () => {
  it("local вызывает fs_local_count_entries", async () => {
    invokeMock.mockResolvedValueOnce(3);
    await expect(countEntries(local, "/home")).resolves.toBe(3);
    expect(invokeMock).toHaveBeenCalledWith("fs_local_count_entries", { path: "/home" });
  });

  it("remote вызывает fs_remote_count_entries", async () => {
    invokeMock.mockResolvedValueOnce(5);
    await expect(countEntries(remote, "/srv")).resolves.toBe(5);
    expect(invokeMock).toHaveBeenCalledWith("fs_remote_count_entries", {
      alias: "web",
      path: "/srv",
      user: null,
    });
  });

  it("бросает при некорректном формате результата", async () => {
    invokeMock.mockResolvedValueOnce("not-a-number");
    await expect(countEntries(local, "/x")).rejects.toThrow("неожиданного формата");
  });

  it("пробрасывает ошибку backend", async () => {
    invokeMock.mockRejectedValueOnce(new Error("нет доступа"));
    await expect(countEntries(local, "/x")).rejects.toThrow("нет доступа");
  });
});

describe("diskUsage", () => {
  it("local вызывает fs_local_disk_usage и возвращает объект", async () => {
    invokeMock.mockResolvedValueOnce({ freeBytes: 10, totalBytes: 20 });
    await expect(diskUsage(local, "/home")).resolves.toEqual({ freeBytes: 10, totalBytes: 20 });
    expect(invokeMock).toHaveBeenCalledWith("fs_local_disk_usage", { path: "/home" });
  });

  it("remote вызывает fs_remote_disk_usage", async () => {
    invokeMock.mockResolvedValueOnce({ freeBytes: 1, totalBytes: 2 });
    await expect(diskUsage(remote, "/srv")).resolves.toEqual({ freeBytes: 1, totalBytes: 2 });
    expect(invokeMock).toHaveBeenCalledWith("fs_remote_disk_usage", {
      alias: "web",
      path: "/srv",
      user: null,
    });
  });

  it("null (недоступно/не поддерживается) проходит как null, не бросает", async () => {
    invokeMock.mockResolvedValueOnce(null);
    await expect(diskUsage(local, "/x")).resolves.toBeNull();
  });

  it("бросает при неожиданной форме результата", async () => {
    invokeMock.mockResolvedValueOnce({ freeBytes: "x", totalBytes: 2 });
    await expect(diskUsage(local, "/x")).rejects.toThrow("неожиданного формата");
  });

  it("бросает при отсутствии одного из полей", async () => {
    invokeMock.mockResolvedValueOnce({ totalBytes: 2 });
    await expect(diskUsage(local, "/x")).rejects.toThrow("неожиданного формата");
  });

  it("пробрасывает ошибку backend (напр. нет активной сессии)", async () => {
    invokeMock.mockRejectedValueOnce(new Error("нет активной сессии для web"));
    await expect(diskUsage(remote, "/x")).rejects.toThrow("нет активной сессии");
  });
});

describe("checkWriteAccess", () => {
  const check = {
    writable: true,
    sticky: false,
    dirUid: 1000,
    currentUid: 1000,
    isRoot: false,
  };

  it("local вызывает fs_local_check_write_access и возвращает объект", async () => {
    invokeMock.mockResolvedValueOnce(check);
    await expect(checkWriteAccess(local, "/home")).resolves.toEqual(check);
    expect(invokeMock).toHaveBeenCalledWith("fs_local_check_write_access", { path: "/home" });
  });

  it("remote не ходит на backend и отдаёт permissive-результат", async () => {
    // SFTP не даёт numeric uid текущего пользователя — гейтить нечем.
    await expect(checkWriteAccess(remote, "/srv")).resolves.toEqual(PERMISSIVE_WRITE_CHECK);
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it("permissive-константа никого не блокирует", () => {
    expect(PERMISSIVE_WRITE_CHECK).toEqual({
      writable: true,
      sticky: false,
      dirUid: null,
      currentUid: null,
      isRoot: false,
    });
  });

  it("допускает null-uid (Windows-деградация)", async () => {
    const windowsCheck = {
      writable: true,
      sticky: false,
      dirUid: null,
      currentUid: null,
      isRoot: false,
    };
    invokeMock.mockResolvedValueOnce(windowsCheck);
    await expect(checkWriteAccess(local, "C:\\")).resolves.toEqual(windowsCheck);
  });

  it("отдаёт writable: false как есть", async () => {
    const readOnly = { ...check, writable: false };
    invokeMock.mockResolvedValueOnce(readOnly);
    await expect(checkWriteAccess(local, "/ro")).resolves.toEqual(readOnly);
  });

  it("бросает при неожиданной форме результата", async () => {
    invokeMock.mockResolvedValueOnce({ writable: "yes", sticky: false, dirUid: 1, currentUid: 1, isRoot: false });
    await expect(checkWriteAccess(local, "/x")).rejects.toThrow("неожиданного формата");
  });

  it("бросает при отсутствии поля", async () => {
    invokeMock.mockResolvedValueOnce({ writable: true, sticky: false, dirUid: 1, currentUid: 1 });
    await expect(checkWriteAccess(local, "/x")).rejects.toThrow("неожиданного формата");
  });

  it("бросает при snake_case-ключах (регресс границы Rust↔TS)", async () => {
    // Если бы в Rust забыли `rename_all = "camelCase"` — тест это поймает,
    // а не молча деградирует в permissive.
    invokeMock.mockResolvedValueOnce({
      writable: true,
      sticky: false,
      dir_uid: 1000,
      current_uid: 1000,
      is_root: false,
    });
    await expect(checkWriteAccess(local, "/x")).rejects.toThrow("неожиданного формата");
  });

  it("бросает при null вместо объекта", async () => {
    invokeMock.mockResolvedValueOnce(null);
    await expect(checkWriteAccess(local, "/x")).rejects.toThrow("неожиданного формата");
  });

  it("пробрасывает ошибку backend (путь не существует)", async () => {
    invokeMock.mockRejectedValueOnce(new Error("ошибка ввода-вывода"));
    await expect(checkWriteAccess(local, "/nope")).rejects.toThrow("ошибка ввода-вывода");
  });
});

describe("localDisks", () => {
  it("вызывает fs_local_disks и возвращает список", async () => {
    const disks = [
      { name: "/", path: "/", mounted: true, device: "/dev/sda1" },
      { name: "/mnt/data", path: "/mnt/data", mounted: true, device: "/dev/sdb1" },
    ];
    invokeMock.mockResolvedValueOnce(disks);
    await expect(localDisks()).resolves.toEqual(disks);
    expect(invokeMock).toHaveBeenCalledWith("fs_local_disks");
  });

  it("допускает несмонтированную запись (mounted: false, path пуст)", async () => {
    const disks = [{ name: "Games", path: "", mounted: false, device: "/dev/sda2" }];
    invokeMock.mockResolvedValueOnce(disks);
    await expect(localDisks()).resolves.toEqual(disks);
  });

  it("допускает device: null (Windows/macOS)", async () => {
    const disks = [{ name: "C:", path: "C:\\", mounted: true, device: null }];
    invokeMock.mockResolvedValueOnce(disks);
    await expect(localDisks()).resolves.toEqual(disks);
  });

  it("возвращает пустой список без ошибки", async () => {
    invokeMock.mockResolvedValueOnce([]);
    await expect(localDisks()).resolves.toEqual([]);
  });

  it("бросает при не-массиве", async () => {
    invokeMock.mockResolvedValueOnce("nope");
    await expect(localDisks()).rejects.toThrow("неожиданного формата");
  });

  it("бросает при некорректной записи", async () => {
    invokeMock.mockResolvedValueOnce([{ name: "/", path: 5, mounted: true, device: null }]);
    await expect(localDisks()).rejects.toThrow("неожиданного формата");
  });

  it("бросает при отсутствии поля mounted", async () => {
    invokeMock.mockResolvedValueOnce([{ name: "/", path: "/", device: null }]);
    await expect(localDisks()).rejects.toThrow("неожиданного формата");
  });

  it("бросает при некорректном типе device", async () => {
    invokeMock.mockResolvedValueOnce([{ name: "/", path: "/", mounted: true, device: 5 }]);
    await expect(localDisks()).rejects.toThrow("неожиданного формата");
  });

  it("пробрасывает ошибку backend", async () => {
    invokeMock.mockRejectedValueOnce(new Error("сбой чтения /proc/mounts"));
    await expect(localDisks()).rejects.toThrow("сбой чтения");
  });
});

describe("mountDisk", () => {
  it("вызывает fs_mount_disk и возвращает путь монтирования", async () => {
    invokeMock.mockResolvedValueOnce("/media/user/Games");
    await expect(mountDisk("/dev/sda2")).resolves.toBe("/media/user/Games");
    expect(invokeMock).toHaveBeenCalledWith("fs_mount_disk", { device: "/dev/sda2" });
  });

  it("бросает при некорректном формате результата", async () => {
    invokeMock.mockResolvedValueOnce(null);
    await expect(mountDisk("/dev/sda2")).rejects.toThrow("неожиданного формата");
  });

  it("пробрасывает ошибку backend (напр. отклонённая авторизация)", async () => {
    invokeMock.mockRejectedValueOnce(new Error("ошибка UDisks2: авторизация отклонена"));
    await expect(mountDisk("/dev/sda2")).rejects.toThrow("авторизация отклонена");
  });
});

describe("unmountDisk", () => {
  it("вызывает fs_unmount_disk с device", async () => {
    invokeMock.mockResolvedValueOnce(undefined);
    await expect(unmountDisk("/dev/sda2")).resolves.toBeUndefined();
    expect(invokeMock).toHaveBeenCalledWith("fs_unmount_disk", { device: "/dev/sda2" });
  });

  it("пробрасывает ошибку backend (напр. диск занят)", async () => {
    invokeMock.mockRejectedValueOnce(new Error("ошибка UDisks2: устройство занято"));
    await expect(unmountDisk("/dev/sda2")).rejects.toThrow("устройство занято");
  });
});

describe("mutating commands", () => {
  it("makeDir local/remote", async () => {
    invokeMock.mockResolvedValue(undefined);
    await makeDir(local, "/d");
    expect(invokeMock).toHaveBeenCalledWith("fs_local_mkdir", { path: "/d" });
    await makeDir(remote, "/d");
    expect(invokeMock).toHaveBeenCalledWith("fs_remote_mkdir", { alias: "web", path: "/d", user: null });
  });

  it("createFile", async () => {
    invokeMock.mockResolvedValueOnce(undefined);
    await createFile("/f");
    expect(invokeMock).toHaveBeenCalledWith("fs_local_create_file", { path: "/f" });
  });

  it("writeTextFile вызывает fs_local_write_text с путём и содержимым", async () => {
    invokeMock.mockResolvedValueOnce(undefined);
    await writeTextFile("/f.txt", "новое содержимое");
    expect(invokeMock).toHaveBeenCalledWith("fs_local_write_text", {
      path: "/f.txt",
      contents: "новое содержимое",
    });
  });

  it("renamePath local/remote", async () => {
    invokeMock.mockResolvedValue(undefined);
    await renamePath(local, "/a", "/b");
    expect(invokeMock).toHaveBeenCalledWith("fs_local_rename", { from: "/a", to: "/b" });
    await renamePath(remote, "/a", "/b");
    expect(invokeMock).toHaveBeenCalledWith("fs_remote_rename", {
      alias: "web",
      from: "/a",
      to: "/b",
      user: null,
    });
  });

  it("deletePath local/remote", async () => {
    invokeMock.mockResolvedValue(undefined);
    await deletePath(local, "/f", false);
    expect(invokeMock).toHaveBeenCalledWith("fs_local_delete", { path: "/f" });
    await deletePath(remote, "/d", true);
    expect(invokeMock).toHaveBeenCalledWith("fs_remote_delete", {
      alias: "web",
      path: "/d",
      isDir: true,
      user: null,
    });
  });

  it("trashPath вызывает fs_local_trash", async () => {
    invokeMock.mockResolvedValueOnce(undefined);
    await trashPath("/f");
    expect(invokeMock).toHaveBeenCalledWith("fs_local_trash", { path: "/f" });
  });

  it("trashPath пробрасывает ошибку (напр. нет поддержки корзины)", async () => {
    invokeMock.mockRejectedValueOnce(new Error("корзина недоступна"));
    await expect(trashPath("/f")).rejects.toThrow("корзина недоступна");
  });
});

describe("viewLocalFile", () => {
  it("возвращает валидный контент", async () => {
    invokeMock.mockResolvedValueOnce({ kind: "text", text: "hi" });
    await expect(viewLocalFile("/f")).resolves.toEqual({ kind: "text", text: "hi" });
  });

  it("бросает при некорректном контенте", async () => {
    invokeMock.mockResolvedValueOnce({ kind: "weird" });
    await expect(viewLocalFile("/f")).rejects.toThrow("неожиданного формата");
  });
});

describe("viewRemoteFile", () => {
  it("вызывает fs_remote_view с alias/path/user", async () => {
    invokeMock.mockResolvedValueOnce({ kind: "text", text: "hi" });
    await expect(viewRemoteFile(remote, "/srv/f.txt")).resolves.toEqual({
      kind: "text",
      text: "hi",
    });
    expect(invokeMock).toHaveBeenCalledWith("fs_remote_view", {
      alias: "web",
      path: "/srv/f.txt",
      user: null,
    });
  });

  it("передаёт эффективного пользователя сессии", async () => {
    invokeMock.mockResolvedValueOnce({ kind: "text", text: "x" });
    const source: PanelSource = { kind: "remote", alias: "web", user: "deploy" };
    await expect(viewRemoteFile(source, "/f")).resolves.toEqual({ kind: "text", text: "x" });
    expect(invokeMock).toHaveBeenCalledWith("fs_remote_view", {
      alias: "web",
      path: "/f",
      user: "deploy",
    });
  });

  it("бросает при некорректном контенте", async () => {
    invokeMock.mockResolvedValueOnce({ kind: "weird" });
    await expect(viewRemoteFile(remote, "/f")).rejects.toThrow("неожиданного формата");
  });
});

describe("homeDir", () => {
  it("возвращает строку", async () => {
    invokeMock.mockResolvedValueOnce("/home/user");
    await expect(homeDir()).resolves.toBe("/home/user");
  });

  it("null для не-строки", async () => {
    invokeMock.mockResolvedValueOnce(42);
    await expect(homeDir()).resolves.toBeNull();
  });
});

describe("remoteHomeDir", () => {
  it("вызывает fs_remote_home_dir с alias и возвращает строку", async () => {
    invokeMock.mockResolvedValueOnce("/home/e.zenkin");
    await expect(remoteHomeDir("eist_cruiser")).resolves.toBe("/home/e.zenkin");
    expect(invokeMock).toHaveBeenCalledWith("fs_remote_home_dir", { alias: "eist_cruiser", user: null });
  });

  it("бросает при не-строке", async () => {
    invokeMock.mockResolvedValueOnce(42);
    await expect(remoteHomeDir("eist_cruiser")).rejects.toThrow("неожиданного формата");
  });

  it("пробрасывает ошибку backend (напр. нет активной сессии)", async () => {
    invokeMock.mockRejectedValueOnce(new Error("нет активной сессии для eist_cruiser"));
    await expect(remoteHomeDir("eist_cruiser")).rejects.toThrow("нет активной сессии");
  });
});

describe("setAttrs", () => {
  it("local вызывает fs_local_set_attrs", async () => {
    invokeMock.mockResolvedValueOnce(undefined);
    await setAttrs(local, "/f", { mode: 0o644 });
    expect(invokeMock).toHaveBeenCalledWith("fs_local_set_attrs", {
      path: "/f",
      change: { mode: 0o644 },
    });
  });

  it("remote вызывает fs_remote_set_attrs", async () => {
    invokeMock.mockResolvedValueOnce(undefined);
    await setAttrs(remote, "/f", { uid: 0 });
    expect(invokeMock).toHaveBeenCalledWith("fs_remote_set_attrs", {
      alias: "web",
      path: "/f",
      change: { uid: 0 },
      user: null,
    });
  });
});

describe("readLink", () => {
  it("local вызывает fs_local_read_link", async () => {
    invokeMock.mockResolvedValueOnce("/target");
    await expect(readLink(local, "/link")).resolves.toBe("/target");
    expect(invokeMock).toHaveBeenCalledWith("fs_local_read_link", { path: "/link" });
  });

  it("remote вызывает fs_remote_read_link", async () => {
    invokeMock.mockResolvedValueOnce("/target");
    await readLink(remote, "/link");
    expect(invokeMock).toHaveBeenCalledWith("fs_remote_read_link", {
      alias: "web",
      path: "/link",
      user: null,
    });
  });

  it("бросает при не-строке", async () => {
    invokeMock.mockResolvedValueOnce(42);
    await expect(readLink(local, "/link")).rejects.toThrow("неожиданного формата");
  });
});

describe("statPath", () => {
  it("local вызывает fs_local_lstat", async () => {
    invokeMock.mockResolvedValueOnce(entry);
    await expect(statPath(local, "/f")).resolves.toEqual(entry);
    expect(invokeMock).toHaveBeenCalledWith("fs_local_lstat", { path: "/f" });
  });

  it("remote вызывает fs_remote_lstat", async () => {
    invokeMock.mockResolvedValueOnce(entry);
    await statPath(remote, "/f");
    expect(invokeMock).toHaveBeenCalledWith("fs_remote_lstat", {
      alias: "web",
      path: "/f",
      user: null,
    });
  });

  it("бросает при данных неожиданного формата", async () => {
    invokeMock.mockResolvedValueOnce({ bad: true });
    await expect(statPath(local, "/f")).rejects.toThrow("неожиданного формата");
  });
});

describe("endpointOf & copyEntry", () => {
  it("endpointOf local", () => {
    expect(endpointOf(local, "/f")).toEqual({ kind: "local", path: "/f" });
  });

  it("endpointOf remote", () => {
    expect(endpointOf(remote, "/f")).toEqual({ kind: "remote", alias: "web", path: "/f" });
  });

  it("copyEntry передаёт спецификации и флаг move", async () => {
    invokeMock.mockResolvedValueOnce(undefined);
    await copyEntry({ kind: "local", path: "/a" }, { kind: "local", path: "/b" }, true);
    expect(invokeMock).toHaveBeenCalledWith("fs_copy_entry", {
      from: { kind: "local", path: "/a" },
      to: { kind: "local", path: "/b" },
      moveEntry: true,
    });
  });
});

/**
 * Нормализация реджекта Tauri на границе (`invokeCommand`).
 *
 * Tauri отклоняет команду ЗНАЧЕНИЕМ, а не `Error`-объектом. Backend отдаёт
 * структуру `{ code, message }` — без нормализации `String(e)` дал бы
 * "[object Object]" и молча сломал бы все существующие обработчики, читающие
 * `e instanceof Error ? e.message : String(e)`.
 */
describe("нормализация ошибок команд fs_* (invokeCommand)", () => {
  /** Воспроизводит нормализацию, которую делают существующие потребители. */
  function legacyMessageOf(e: unknown): string {
    return e instanceof Error ? e.message : String(e);
  }

  it("структурный реджект превращается в FsError с кодом", async () => {
    invokeMock.mockRejectedValueOnce({
      code: "permissionDenied",
      message: "ошибка ввода-вывода: Отказано в доступе (os error 13)",
    });
    const error = await listDir(local, "/root").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(FsError);
    expect((error as FsError).code).toBe("permissionDenied");
    expect((error as FsError).message).toContain("os error 13");
  });

  it("FsError остаётся instanceof Error с рабочим .message (совместимость)", async () => {
    // Регрессия: старые обработчики не должны получить "[object Object]".
    invokeMock.mockRejectedValueOnce({ code: "notFound", message: "нет такого файла" });
    const error = await statPath(local, "/nope").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect(legacyMessageOf(error)).toBe("нет такого файла");
    expect(legacyMessageOf(error)).not.toBe("[object Object]");
  });

  it("строковый реджект получает код other и сохраняет текст", async () => {
    invokeMock.mockRejectedValueOnce("нет активной сессии для web");
    const error = await listDir(remote, "/srv").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(FsError);
    expect((error as FsError).code).toBe("other");
    expect((error as FsError).message).toBe("нет активной сессии для web");
  });

  it("объект неожиданной формы не теряет тип FsError", async () => {
    invokeMock.mockRejectedValueOnce({ unexpected: true });
    const error = await makeDir(local, "/x").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(FsError);
    expect((error as FsError).code).toBe("other");
  });

  it("неизвестный код с backend не принимается за валидный payload", async () => {
    // Рассинхрон версий backend/frontend: код не из union-а — деградируем в
    // `other`, но текст сохраняем (диагностика важнее строгости).
    invokeMock.mockRejectedValueOnce({ code: "diskOnFire", message: "boom" });
    const error = await deletePath(local, "/x", false).catch((e: unknown) => e);
    expect((error as FsError).code).toBe("other");
    expect((error as FsError).message).toBe("[object Object]");
  });

  it("нормализация применяется ко всем командам fs_* — не только к листингу", async () => {
    const payload = { code: "permissionDenied", message: "denied" };
    const calls: Array<() => Promise<unknown>> = [
      () => listDir(local, "/x"),
      () => countEntries(local, "/x"),
      () => makeDir(local, "/x"),
      () => createFile("/x"),
      () => writeTextFile("/x", "t"),
      () => renamePath(local, "/a", "/b"),
      () => deletePath(local, "/x", false),
      () => trashPath("/x"),
      () => setAttrs(local, "/x", { mode: 0o644 }),
      () => readLink(local, "/x"),
      () => statPath(local, "/x"),
      () => viewLocalFile("/x"),
      () => diskUsage(local, "/x"),
      () => checkWriteAccess(local, "/x"),
      () => localDisks(),
      () => mountDisk("/dev/sda1"),
      () => unmountDisk("/dev/sda1"),
      () => homeDir(),
      () => remoteHomeDir("web"),
      () => copyEntry({ kind: "local", path: "/a" }, { kind: "local", path: "/b" }, false),
    ];
    for (const call of calls) {
      invokeMock.mockRejectedValueOnce(payload);
      const error = await call().catch((e: unknown) => e);
      expect(error, `команда #${String(calls.indexOf(call))}`).toBeInstanceOf(FsError);
      expect((error as FsError).code).toBe("permissionDenied");
    }
  });
});

describe("MTP source dispatching", () => {
  const mtp: PanelSource = { kind: "mtp", deviceId: "mtp-one", storageId: 2 };
  const mtpStorage = {
    id: 2,
    label: "Internal",
    capacityBytes: 100,
    freeBytes: 40,
    readOnly: false,
  };

  it("listDir вызывает fs_mtp_list", async () => {
    invokeMock.mockResolvedValueOnce([entry]);
    await expect(listDir(mtp, "/DCIM")).resolves.toEqual([entry]);
    expect(invokeMock).toHaveBeenCalledWith("fs_mtp_list", {
      deviceId: "mtp-one",
      storageId: 2,
      path: "/DCIM",
    });
  });

  it("countEntries, makeDir, renamePath и deletePath диспетчеризуются в MTP", async () => {
    invokeMock.mockResolvedValueOnce(3);
    await expect(countEntries(mtp, "/DCIM")).resolves.toBe(3);

    invokeMock.mockResolvedValueOnce(undefined);
    await makeDir(mtp, "/DCIM/New");

    invokeMock.mockResolvedValueOnce(undefined);
    await renamePath(mtp, "/DCIM/old", "/DCIM/new");

    invokeMock.mockResolvedValueOnce(undefined);
    await deletePath(mtp, "/DCIM/old", false);

    expect(invokeMock).toHaveBeenNthCalledWith(1, "fs_mtp_count_entries", {
      deviceId: "mtp-one",
      storageId: 2,
      path: "/DCIM",
    });
    expect(invokeMock).toHaveBeenNthCalledWith(2, "fs_mtp_mkdir", {
      deviceId: "mtp-one",
      storageId: 2,
      path: "/DCIM/New",
    });
    expect(invokeMock).toHaveBeenNthCalledWith(3, "fs_mtp_rename", {
      deviceId: "mtp-one",
      storageId: 2,
      path: "/DCIM/old",
      to: "/DCIM/new",
    });
    expect(invokeMock).toHaveBeenNthCalledWith(4, "fs_mtp_delete", {
      deviceId: "mtp-one",
      storageId: 2,
      path: "/DCIM/old",
    });
  });

  it("diskUsage и checkWriteAccess вызывают MTP-команды", async () => {
    invokeMock.mockResolvedValueOnce({ freeBytes: 40, totalBytes: 100 });
    await expect(diskUsage(mtp, "/")).resolves.toEqual({ freeBytes: 40, totalBytes: 100 });

    invokeMock.mockResolvedValueOnce({
      writable: true,
      sticky: false,
      dirUid: null,
      currentUid: null,
      isRoot: false,
    });
    await expect(checkWriteAccess(mtp, "/")).resolves.toEqual(PERMISSIVE_WRITE_CHECK);
  });

  it("viewMtpFile валидирует содержимое", async () => {
    invokeMock.mockResolvedValueOnce({ kind: "text", text: "hi" });
    await expect(viewMtpFile(mtp, "/note.txt")).resolves.toEqual({ kind: "text", text: "hi" });

    invokeMock.mockResolvedValueOnce("bad");
    await expect(viewMtpFile(mtp, "/note.txt")).rejects.toThrow("неожиданного формата");
  });

  it("listMtpDevices и disconnectMtpDevice валидируют границу", async () => {
    invokeMock.mockResolvedValueOnce({
      devices: [{ id: "mtp-one", manufacturer: "Test", model: "Phone", storages: [mtpStorage] }],
      inaccessible: [
        { id: "mtp-two", manufacturer: null, model: "Busy", code: "mtpExclusiveAccess", message: "busy" },
      ],
    });
    const listing = await listMtpDevices();
    expect(listing.devices).toHaveLength(1);
    expect(listing.inaccessible).toHaveLength(1);
    expect(listing.inaccessible[0]?.code).toBe("mtpExclusiveAccess");

    invokeMock.mockResolvedValueOnce({ devices: [{ id: "mtp-one", storages: [{ id: 1 }] }] });
    await expect(listMtpDevices()).rejects.toThrow("неожиданного формата");

    invokeMock.mockResolvedValueOnce({
      devices: [],
      inaccessible: [{ id: "mtp-two", code: "notACode", message: "x" }],
    });
    await expect(listMtpDevices()).rejects.toThrow("неожиданного формата");

    invokeMock.mockResolvedValueOnce(true);
    await expect(disconnectMtpDevice("mtp-one")).resolves.toBe(true);
    invokeMock.mockResolvedValueOnce("yes");
    await expect(disconnectMtpDevice("mtp-one")).rejects.toThrow("неожиданного формата");
  });

  it("неприменимые операции деградируют без похода на backend", async () => {
    await expect(setAttrs(mtp, "/f", { mode: 0o644 })).rejects.toThrow("MTP");
    await expect(readLink(mtp, "/f")).rejects.toThrow("MTP");
    await expect(statPath(mtp, "/f")).rejects.toThrow("MTP");
    expect(endpointOf(mtp, "/f")).toEqual({
      kind: "mtp",
      deviceId: "mtp-one",
      storageId: 2,
      path: "/f",
    });
    expect(invokeMock).not.toHaveBeenCalled();
  });
});


describe("transfer progress", () => {
  it("copyEntry отправляет operationId", async () => {
    invokeMock.mockResolvedValueOnce(undefined);
    await copyEntry({ kind: "local", path: "/a" }, { kind: "local", path: "/b" }, true, "copy-1");
    expect(invokeMock).toHaveBeenCalledWith("fs_copy_entry", {
      from: { kind: "local", path: "/a" },
      to: { kind: "local", path: "/b" },
      moveEntry: true,
      operationId: "copy-1",
    });
    expect(newTransferOperationId()).toMatch(/^transfer-/);
  });

  it("copyEntry без id сохраняет совместимость и не отправляет поле", async () => {
    invokeMock.mockResolvedValueOnce(undefined);
    await copyEntry({ kind: "local", path: "/a" }, { kind: "local", path: "/b" }, false);
    expect(invokeMock).toHaveBeenCalledWith("fs_copy_entry", {
      from: { kind: "local", path: "/a" },
      to: { kind: "local", path: "/b" },
      moveEntry: false,
    });
  });

  it("isTransferProgress валидирует границу", () => {
    expect(isTransferProgress({ id: "x", transferred: 2, total: 4 })).toBe(true);
    expect(isTransferProgress({ id: "x", transferred: 2, total: null })).toBe(true);
    expect(isTransferProgress({ id: "x", transferred: 2 })).toBe(false);
    expect(isTransferProgress({ id: "x", transferred: "2", total: 4 })).toBe(false);
  });

  it("listenTransferProgress фильтрует и валидирует события", async () => {
    const unlisten = vi.fn();
    vi.mocked(listen).mockResolvedValueOnce(unlisten);
    const onProgress = vi.fn();
    const unsubscribe = await listenTransferProgress(onProgress);

    expect(listen).toHaveBeenCalledWith("transfer://progress", expect.any(Function));
    const call = vi.mocked(listen).mock.calls[0];
    expect(call).toBeDefined();
    const handler = call![1] as (event: { payload: unknown }) => void;
    handler({ payload: { id: "x", transferred: 1, total: 2 } });
    handler({ payload: { id: "x", transferred: 1 } });

    expect(onProgress).toHaveBeenCalledTimes(1);
    expect(onProgress).toHaveBeenCalledWith({ id: "x", transferred: 1, total: 2 });
    unsubscribe();
    expect(unlisten).toHaveBeenCalledTimes(1);
  });
});
