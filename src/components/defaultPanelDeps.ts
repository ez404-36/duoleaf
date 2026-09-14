/**
 * Дефолтные зависимости DualPanelManager, связывающие UI с fs-сервисом (Tauri).
 * Prompt/confirm НЕ входят: их предоставляет сам менеджер через кастомные
 * `PromptDialog`/`ConfirmDialog` (нативные window.* не используются). НЕ
 * импортируется в тестах компонента — тесты подают собственные фейки.
 */
import type { FileEntry } from "@/types/sftp";
import type { PanelSource } from "@/types/panel";
import type { DualPanelDeps } from "./DualPanelManager";
import * as fs from "@/services/fs";
import * as sshInventory from "@/services/sshInventory";
import { fetchDeviceDir, fetchDeviceFile, listenDuoleafLinkEvents } from "@/services/duoleafLink";
import type { DeviceDirSnapshot } from "@/types/duoleafLink";
import { copyTextToClipboard } from "@/services/clipboard";
import { joinPath } from "@/lib/fsPath";

/** Отказ для мутаций device-источника (read-only: браузер устройства не даёт записи). */
function deviceReadOnly(): Error {
  return new Error("Папка телефона доступна только для чтения");
}

/** Снимок папки телефона или `null` (телефон ещё не расшарил). */
async function deviceSnapshot(): Promise<DeviceDirSnapshot | null> {
  try {
    return await fetchDeviceDir();
  } catch {
    return null;
  }
}

/** Листинг из снимка телефона → FileEntry[] (`mtime` — время снимка). */
function deviceListing(snapshot: DeviceDirSnapshot, rel: string): FileEntry[] {
  const entries = snapshot.dirs[rel];
  if (entries === undefined) {
    return [];
  }
  return entries.map((e) => ({
    name: e.name,
    kind: e.kind === "dir" ? ("directory" as const) : ("file" as const),
    size: e.kind === "dir" ? null : e.size,
    uid: null,
    gid: null,
    permissions: null,
    atime: null,
    mtime: snapshot.ts,
    birthtime: null,
  }));
}

/**
 * Копирует файлы из расшаренной папки телефона на локальную ФС:
 * `fetchDeviceFile` → `fs.writeBytes`. Директории обходятся по снимку
 * (файлы на всех уровнях поддерева). Move на телефоне невозможен —
 * всегда копия.
 */
async function copyFromDevice(
  fromDir: string,
  to: PanelSource,
  toDir: string,
  entries: readonly FileEntry[],
): Promise<void> {
  if (to.kind !== "local") {
    throw new Error("Копировать файлы с телефона можно только на локальную ФС");
  }
  const snapshot = await deviceSnapshot();
  if (snapshot === null) {
    throw new Error("Устройство не расшарил папку (или канал остановлен)");
  }
  for (const entry of entries) {
    const rel = joinPath(fromDir, entry.name);
    if (entry.kind === "directory") {
      // Поддерево из снимка: все файлы под `rel/`.
      const prefix = `${rel}/`;
      const localDir = joinPath(toDir, entry.name);
      await fs.makeDir({ kind: "local" }, localDir);
      for (const dirKey of Object.keys(snapshot.dirs)) {
        if (dirKey === rel || dirKey.startsWith(prefix)) {
          // Воссоздаём структуру папок.
          const subRel = dirKey === rel ? "" : dirKey.slice(prefix.length);
          if (subRel !== "") {
            await fs.makeDir({ kind: "local" }, joinPath(localDir, subRel));
          }
          for (const child of snapshot.dirs[dirKey] ?? []) {
            if (child.kind !== "file") {
              continue;
            }
            const childRel = dirKey === rel ? child.name : `${dirKey}/${child.name}`;
            const bytes = await fetchDeviceFile(childRel);
            const localPath =
              subRel === "" ? joinPath(localDir, child.name) : joinPath(localDir, `${subRel}/${child.name}`);
            await fs.writeBytes(localPath, bytes);
          }
        }
      }
    } else {
      const bytes = await fetchDeviceFile(rel);
      await fs.writeBytes(joinPath(toDir, entry.name), bytes);
    }
  }
}

/**
 * Копирует/перемещает записи между источниками через backend-команду
 * `fs_copy_entry` (все 4 направления). Директории: создаётся приёмник +
 * рекурсивный обход содержимого (рекурсия ограничена одним уровнем вложенности
 * на UI-стороне в MVP; глубокую рекурсию берёт на себя пост-MVP).
 */
async function copyEntries(
  from: PanelSource,
  to: PanelSource,
  fromDir: string,
  toDir: string,
  entries: readonly FileEntry[],
  move: boolean,
): Promise<void> {
  if (from.kind === "device") {
    await copyFromDevice(fromDir, to, toDir, entries);
    return;
  }
  if (to.kind === "device") {
    throw deviceReadOnly();
  }
  for (const entry of entries) {
    const srcPath = joinPath(fromDir, entry.name);
    const dstPath = joinPath(toDir, entry.name);
    if (entry.kind === "directory") {
      // Создаём директорию-приёмник и копируем её файлы верхнего уровня.
      await fs.makeDir(to, dstPath);
      const children = await fs.listDir(from, srcPath);
      const files = children.filter((c) => c.kind !== "directory");
      for (const child of files) {
        await fs.copyEntry(
          fs.endpointOf(from, joinPath(srcPath, child.name)),
          fs.endpointOf(to, joinPath(dstPath, child.name)),
          false,
        );
      }
    } else {
      await fs.copyEntry(fs.endpointOf(from, srcPath), fs.endpointOf(to, dstPath), move);
    }
  }
}

/** Строит дефолтные зависимости на основе fs-сервиса. */
export function makeDefaultPanelDeps(): DualPanelDeps {
  return {
    loadDir: (source, path) => {
      if (source.kind === "device") {
        return deviceSnapshot().then((snapshot) =>
          snapshot === null ? [] : deviceListing(snapshot, path.replace(/^\/+|\/+$/g, "")),
        );
      }
      return fs.listDir(source, path);
    },
    viewFile: (source, path) => {
      if (source.kind === "local") {
        return fs.viewLocalFile(path);
      }
      if (source.kind === "mtp") {
        return fs.viewMtpFile(source, path);
      }
      return Promise.reject(new Error("Просмотр remote-файлов подключается позже"));
    },
    writeFile: (source, path, contents) => {
      if (source.kind === "local") {
        return fs.writeTextFile(path, contents);
      }
      if (source.kind === "mtp") {
        return Promise.reject(new Error("Сохранение недоступно: файл открыт в режиме чтения"));
      }
      return Promise.reject(new Error("Редактирование remote-файлов подключается позже"));
    },
    makeDir: (source, path) => fs.makeDir(source, path),
    deletePath: (source, path, isDir) => fs.deletePath(source, path, isDir),
    trashPath: (source, _path) => {
      if (source.kind === "local") {
        return fs.trashPath(_path);
      }
      if (source.kind === "mtp") {
        return Promise.reject(new Error("Корзина недоступна для MTP-хранилищ"));
      }
      return Promise.reject(new Error("Корзина недоступна для remote-источников"));
    },
    renamePath: (source, from, to) => fs.renamePath(source, from, to),
    copyEntries,
    setAttrs: (source, path, change) => fs.setAttrs(source, path, change),
    readLink: (source, path) => fs.readLink(source, path),
    statPath: (source, path) => fs.statPath(source, path),
    countEntries: (source, path) => fs.countEntries(source, path),
    diskUsage: (source, path) => fs.diskUsage(source, path),
    checkWriteAccess: (source, path) => fs.checkWriteAccess(source, path),
    listDisks: () => fs.localDisks(),
    mountDisk: (device) => fs.mountDisk(device),
    unmountDisk: (device) => fs.unmountDisk(device),
    connect: (alias, trustUnknown) => sshInventory.connect(alias, trustUnknown),
    setPassword: (alias, password) => sshInventory.setPassword(alias, password),
    remoteHomeDir: (alias) => fs.remoteHomeDir(alias),
    listenLinkEvents: listenDuoleafLinkEvents,
    copyToClipboard: (text) => copyTextToClipboard(text),
  };
}
