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
import {
  listSystemApplications,
  openPathWithApplication,
} from "@/services/applications";
import { openLocalTerminal } from "@/services/terminal";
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
 * полный обход содержимого на любую глубину (итеративная очередь — глубокие
 * деревья не упираются в стек вызовов).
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
 * План пакетной передачи: файловые задачи и исходные директории для очистки.
 */
type CopyPlan = {
  readonly tasks: readonly CopyTask[];
  /**
   * Пути исходных директорий верхнего уровня. При `move` после полного успеха
   * пакета их нужно удалить: файлы из них backend удаляет сам (rename или
   * copy+remove на каждую задачу), остаются скелеты папок.
   */
  readonly sourceDirsToCleanup: readonly string[];
};

/**
 * Разворачивает выделение в линейный список файловых задач, обходя директории
 * на любую глубину. mkdir выполняется во время планирования, поэтому общее
 * число файлов в пакете известно до начала. Символические ссылки на каталоги
 * не разворачиваются (kind `symlink`, а не `directory`) — циклы невозможны.
 */
async function planCopyTasks(
  from: PanelSource,
  to: PanelSource,
  fromDir: string,
  toDir: string,
  entries: readonly FileEntry[],
  move: boolean,
): Promise<CopyPlan> {
  const tasks: CopyTask[] = [];
  const sourceDirsToCleanup: string[] = [];
  const pendingDirs: { readonly srcPath: string; readonly dstPath: string }[] = [];

  for (const entry of entries) {
    const srcPath = joinPath(fromDir, entry.name);
    const dstPath = joinPath(toDir, entry.name);
    if (entry.kind === "directory") {
      sourceDirsToCleanup.push(srcPath);
      pendingDirs.push({ srcPath, dstPath });
    } else {
      tasks.push({ from, to, srcPath, dstPath, move, name: entry.name });
    }
  }

  while (pendingDirs.length > 0) {
    const dir = pendingDirs.shift()!;
    await fs.makeDir(to, dir.dstPath);
    const children = await fs.listDir(from, dir.srcPath);
    for (const child of children) {
      const childSrc = joinPath(dir.srcPath, child.name);
      const childDst = joinPath(dir.dstPath, child.name);
      if (child.kind === "directory") {
        pendingDirs.push({ srcPath: childSrc, dstPath: childDst });
      } else {
        tasks.push({
          from,
          to,
          srcPath: childSrc,
          dstPath: childDst,
          move,
          name: child.name,
        });
      }
    }
  }

  return { tasks, sourceDirsToCleanup };
}

/** Удаляет скелеты исходных директорий после успешного перемещения. */
async function cleanupSourceDirs(
  from: PanelSource,
  dirs: readonly string[],
): Promise<void> {
  for (const dir of dirs) {
    await fs.deletePath(from, dir, true);
  }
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

  const plan = await planCopyTasks(from, to, fromDir, toDir, entries, move);
  if (plan.tasks.length === 0) {
    // Файлов в пакете нет (например, перемещают пустую директорию): при move
    // источники всё равно удаляются; при copy приёмник уже создан
    // планированием — делать больше нечего.
    if (move) {
      await cleanupSourceDirs(from, plan.sourceDirsToCleanup);
    }
    return;
  }

  transfer?.onStartBatch(plan.tasks.length, move);
  let completedBytes = 0;
  try {
    for (const [index, task] of plan.tasks.entries()) {
      completedBytes += await copyTask(
        task,
        completedBytes,
        index + 1,
        plan.tasks.length,
        transfer,
      );
    }
  } finally {
    transfer?.onEnd();
  }

  // Перемещение: каждый файл backend удаляет сам; остаётся убрать скелеты
  // исходных директорий. Только после полного успеха пакета — при сбое
  // источники сохраняются целиком (приёмник может остаться частичным).
  if (move) {
    await cleanupSourceDirs(from, plan.sourceDirsToCleanup);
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
      if (source.kind === "remote") {
        return fs.viewRemoteFile(source, path);
      }
      return Promise.reject(
        new Error("Просмотр недоступен для расшаренных папок устройств"),
      );
    },
    openFileWithDefault: (source, path) => {
      if (source.kind !== "local") {
        return Promise.reject(
          new Error("Системное приложение доступно только для локальных файлов"),
        );
      }
      return openFileWithDefaultApp(path);
    },
    listApplications: listSystemApplications,
    openFileWithApplication: (source, path, applicationId) => {
      if (source.kind !== "local") {
        return Promise.reject(
          new Error("Приложение ОС доступно только для локальных путей"),
        );
      }
      return openPathWithApplication(path, applicationId);
    },
    openTerminal: (path) => openLocalTerminal(path),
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
    createSymlink: fs.createSymlink,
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
    connect: (alias, trustUnknown, user, connectId) =>
      sshInventory.connect(alias, trustUnknown, user, connectId),
    cancelConnect: (connectId) => sshInventory.cancelConnect(connectId),
    setPassword: (alias, password) => sshInventory.setPassword(alias, password),
    // `user` обязателен к передаче: смена SSH-пользователя (`UserSelector`)
    // открывает ОТДЕЛЬНУЮ сессию (составной ключ пула), и резолв home /
    // сайдбар панели обязаны ходить именно в неё, а не в сессию
    // инвентарного пользователя по умолчанию.
    remoteHomeDir: (alias, user) => fs.remoteHomeDir(alias, user),
    localHomeDir: () => fs.homeDir(),
    listenLinkEvents: listenDuoleafLinkEvents,
    copyToClipboard: (text) => copyTextToClipboard(text),
  };
}
