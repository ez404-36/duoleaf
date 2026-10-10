/**
 * Дефолтные зависимости DualPanelManager, связывающие UI с fs-сервисом (Tauri).
 * Prompt/confirm НЕ входят: их предоставляет сам менеджер через кастомные
 * `PromptDialog`/`ConfirmDialog` (нативные window.* не используются). НЕ
 * импортируется в тестах компонента — тесты подают собственные фейки.
 */
import type { FileEntry } from "@/types/sftp";
import type { PanelSource } from "@/types/panel";
import type { CopyTransferHandlers, DualPanelDeps } from "./DualPanelManager";
import * as fs from "@/services/fs";
import * as sshInventory from "@/services/sshInventory";
import { fetchDeviceDir, fetchDeviceFile, listenDuoleafLinkEvents } from "@/services/duoleafLink";
import { openFileWithDefaultApp } from "@/services/opener";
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
type CopyTask = {
  readonly from: PanelSource;
  readonly to: PanelSource;
  readonly srcPath: string;
  readonly dstPath: string;
  readonly move: boolean;
  readonly name: string;
};

/**
 * Разворачивает выделение в линейный список файловых задач (директории —
 * только верхний уровень, как и раньше в MVP). mkdir выполняется во время
 * планирования, поэтому общее число файлов в пакете известно до начала.
 */
async function planCopyTasks(
  from: PanelSource,
  to: PanelSource,
  fromDir: string,
  toDir: string,
  entries: readonly FileEntry[],
  move: boolean,
): Promise<readonly CopyTask[]> {
  const tasks: CopyTask[] = [];

  for (const entry of entries) {
    const srcPath = joinPath(fromDir, entry.name);
    const dstPath = joinPath(toDir, entry.name);
    if (entry.kind === "directory") {
      await fs.makeDir(to, dstPath);
      const children = await fs.listDir(from, srcPath);
      for (const child of children) {
        if (child.kind === "directory") {
          continue;
        }
        tasks.push({
          from,
          to,
          srcPath: joinPath(srcPath, child.name),
          dstPath: joinPath(dstPath, child.name),
          move: false,
          name: child.name,
        });
      }
    } else {
      tasks.push({ from, to, srcPath, dstPath, move, name: entry.name });
    }
  }

  return tasks;
}

/** Копирует один файл и публикует агрегированный байтовый прогресс. */
async function copyTask(
  task: CopyTask,
  completedBytesBefore: number,
  fileIndex: number,
  fileCount: number,
  transfer?: CopyTransferHandlers,
): Promise<number> {
  const id = fs.newTransferOperationId();
  transfer?.onFileStart(id, task.name, fileIndex, fileCount, task.move);
  if (transfer === undefined) {
    await fs.copyEntry(
      fs.endpointOf(task.from, task.srcPath),
      fs.endpointOf(task.to, task.dstPath),
      task.move,
      id,
    );
    return 0;
  }

  let lastTransferred = 0;
  let lastTotal: number | null = null;
  const unlisten = await fs.listenTransferProgress((progress) => {
    if (progress.id !== id) {
      return;
    }
    lastTransferred = progress.transferred;
    if (progress.total !== null) {
      lastTotal = progress.total;
    }
    transfer.onProgress(
      id,
      completedBytesBefore + progress.transferred,
      lastTotal === null ? null : completedBytesBefore + lastTotal,
    );
  });

  try {
    await fs.copyEntry(
      fs.endpointOf(task.from, task.srcPath),
      fs.endpointOf(task.to, task.dstPath),
      task.move,
      id,
    );
  } finally {
    unlisten();
  }
  return lastTotal ?? lastTransferred;
}

async function copyEntries(
  from: PanelSource,
  to: PanelSource,
  fromDir: string,
  toDir: string,
  entries: readonly FileEntry[],
  move: boolean,
  transfer?: CopyTransferHandlers,
): Promise<void> {
  if (from.kind === "device") {
    await copyFromDevice(fromDir, to, toDir, entries);
    return;
  }
  if (to.kind === "device") {
    throw deviceReadOnly();
  }

  const tasks = await planCopyTasks(from, to, fromDir, toDir, entries, move);
  if (tasks.length === 0) {
    return;
  }

  transfer?.onStartBatch(tasks.length, move);
  let completedBytes = 0;
  try {
    for (const [index, task] of tasks.entries()) {
      completedBytes += await copyTask(
        task,
        completedBytes,
        index + 1,
        tasks.length,
        transfer,
      );
    }
  } finally {
    transfer?.onEnd();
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
    openFileWithDefault: (source, path) => {
      if (source.kind !== "local") {
        return Promise.reject(
          new Error("Системное приложение доступно только для локальных файлов"),
        );
      }
      return openFileWithDefaultApp(path);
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
    cancelTransfer: (id) => fs.cancelTransfer(id),
    listDisks: () => fs.localDisks(),
    // Перечень телефонов для секции «Устройства» в DiskSelector. Без этой
    // проводки селектор в реальном приложении не получает загрузчик (deps
    // без listMtpDevices) и секция никогда не рендерится — тесты компонента
    // этого не видят, т.к. подают собственные фейки.
    listMtpDevices: () => fs.listMtpDevices(),
    disconnectMtpDevice: (deviceId) => fs.disconnectMtpDevice(deviceId),
    mountDisk: (device) => fs.mountDisk(device),
    unmountDisk: (device) => fs.unmountDisk(device),
    connect: (alias, trustUnknown) => sshInventory.connect(alias, trustUnknown),
    setPassword: (alias, password) => sshInventory.setPassword(alias, password),
    remoteHomeDir: (alias) => fs.remoteHomeDir(alias),
    listenLinkEvents: listenDuoleafLinkEvents,
    copyToClipboard: (text) => copyTextToClipboard(text),
  };
}
