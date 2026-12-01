/**
 * Обёртка над Tauri-командами файловой системы (local + remote).
 * Валидирует данные на границе (см. AGENTS.md).
 *
 * Реджекты нормализуются в `FsError` общей обёрткой `invokeCommand`
 * (`@/services/command`) — та же схема ошибок, что у SSH/архивов/поиска.
 */
import type { FileEntry } from "@/types/sftp";
import { isFileEntry } from "@/types/sftp";
import type { ViewContent } from "@/types/fsView";
import { isViewContent } from "@/types/fsView";
import { listen } from "@tauri-apps/api/event";
import type { AttrChange } from "@/types/attrs";
import type { PanelSource } from "@/types/panel";
import { assertNotDevice } from "@/types/panel";
import type { FsErrorCode } from "@/types/fsError";
import { isFsErrorCode } from "@/types/fsError";
import { invokeCommand } from "./command";

function parseEntries(raw: unknown, cmd: string): FileEntry[] {
  if (!Array.isArray(raw) || !raw.every(isFileEntry)) {
    throw new Error(`${cmd} вернул данные неожиданного формата`);
  }
  return raw;
}

/** Листинг директории для источника панели. */
export async function listDir(source: PanelSource, path: string): Promise<FileEntry[]> {
  assertNotDevice(source);
  if (source.kind === "local") {
    return parseEntries(await invokeCommand("fs_local_list", { path }), "fs_local_list");
  }
  if (source.kind === "mtp") {
    return parseEntries(
      await invokeCommand("fs_mtp_list", mtpArgs(source, path)),
      "fs_mtp_list",
    );
  }
  return parseEntries(
    await invokeCommand("fs_remote_list", {
      alias: source.alias,
      path,
      trustUnknown: true,
      user: source.user ?? null,
    }),
    "fs_remote_list",
  );
}

/**
 * Считает количество записей директории (для колонки «Размер» директорий).
 * Точечный вызов по требованию для видимой строки — не вызывается при
 * обычном листинге (см. AGENTS.md — избегать N+1 обхода дерева по SFTP).
 */
export async function countEntries(source: PanelSource, path: string): Promise<number> {
  assertNotDevice(source);
  const result =
    source.kind === "local"
      ? await invokeCommand("fs_local_count_entries", { path })
      : source.kind === "mtp"
        ? await invokeCommand("fs_mtp_count_entries", mtpArgs(source, path))
      : await invokeCommand("fs_remote_count_entries", {
          alias: source.alias,
          path,
          user: source.user ?? null,
        });
  if (typeof result !== "number") {
    throw new Error("count_entries вернул данные неожиданного формата");
  }
  return result;
}

/** Создаёт директорию. */
export async function makeDir(source: PanelSource, path: string): Promise<void> {
  assertNotDevice(source);
  if (source.kind === "local") {
    await invokeCommand("fs_local_mkdir", { path });
  } else if (source.kind === "mtp") {
    await invokeCommand("fs_mtp_mkdir", mtpArgs(source, path));
  } else {
    await invokeCommand("fs_remote_mkdir", { alias: source.alias, path, user: source.user ?? null });
  }
}

/** Создаёт пустой файл (только local в MVP). */
export async function createFile(path: string): Promise<void> {
  await invokeCommand("fs_local_create_file", { path });
}

/**
 * Атомарно записывает текстовое содержимое в локальный файл (сохранение из
 * редактора F4). Только local: remote-запись подключается позже (см. план F4).
 */
export async function writeTextFile(path: string, contents: string): Promise<void> {
  await invokeCommand("fs_local_write_text", { path, contents });
}

/**
 * Атомарно записывает бинарные байты в локальный файл (приёмник копий из
 * телефона: `fetchDeviceFile` → `writeBytes`).
 */
export async function writeBytes(path: string, contents: Uint8Array): Promise<void> {
  await invokeCommand("fs_local_write_bytes", { path, contents: Array.from(contents) });
}

/** Переименовывает запись. */
export async function renamePath(source: PanelSource, from: string, to: string): Promise<void> {
  assertNotDevice(source);
  if (source.kind === "local") {
    await invokeCommand("fs_local_rename", { from, to });
  } else if (source.kind === "mtp") {
    await invokeCommand("fs_mtp_rename", { ...mtpArgs(source, from), to });
  } else {
    await invokeCommand("fs_remote_rename", {
      alias: source.alias,
      from,
      to,
      user: source.user ?? null,
    });
  }
}

/** Удаляет запись безвозвратно. */
export async function deletePath(
  source: PanelSource,
  path: string,
  isDir: boolean,
): Promise<void> {
  assertNotDevice(source);
  if (source.kind === "local") {
    await invokeCommand("fs_local_delete", { path });
  } else if (source.kind === "mtp") {
    await invokeCommand("fs_mtp_delete", mtpArgs(source, path));
  } else {
    await invokeCommand("fs_remote_delete", {
      alias: source.alias,
      path,
      isDir,
      user: source.user ?? null,
    });
  }
}

/**
 * Перемещает запись в системную корзину (только local — remote-корзины по
 * SFTP не существует). На платформах/окружениях без поддержки корзины
 * бросает ошибку — вызывающий должен показать это как предупреждение и
 * предложить безвозвратное удаление, а не падать.
 */
export async function trashPath(path: string): Promise<void> {
  await invokeCommand("fs_local_trash", { path });
}

/** Применяет изменение атрибутов к записи (chmod/chown/utimes). */
export async function setAttrs(
  source: PanelSource,
  path: string,
  change: AttrChange,
): Promise<void> {
  assertNotDevice(source);
  if (source.kind === "mtp") {
    throw new Error("Права и атрибуты недоступны для MTP-хранилищ");
  }
  if (source.kind === "local") {
    await invokeCommand("fs_local_set_attrs", { path, change });
  } else {
    await invokeCommand("fs_remote_set_attrs", {
      alias: source.alias,
      path,
      change,
      user: source.user ?? null,
    });
  }
}

/** Читает цель симлинка (для диалога свойств). */
export async function readLink(source: PanelSource, path: string): Promise<string> {
  assertNotDevice(source);
  if (source.kind === "mtp") {
    throw new Error("Симлинки не поддерживаются протоколом MTP");
  }
  const result =
    source.kind === "local"
      ? await invokeCommand("fs_local_read_link", { path })
      : await invokeCommand("fs_remote_read_link", {
          alias: source.alias,
          path,
          user: source.user ?? null,
        });
  if (typeof result !== "string") {
    throw new Error("read_link вернул данные неожиданного формата");
  }
  return result;
}

/**
 * Метаданные одной записи без следования по симлинку (lstat) — нужно для
 * диалога свойств, открытого не из листинга панели (напр. по результату
 * поиска), где нет уже готового `FileEntry` из обычного обхода директории.
 */
export async function statPath(source: PanelSource, path: string): Promise<FileEntry> {
  assertNotDevice(source);
  if (source.kind === "mtp") {
    throw new Error("lstat недоступен для MTP-хранилищ");
  }
  const result =
    source.kind === "local"
      ? await invokeCommand("fs_local_lstat", { path })
      : await invokeCommand("fs_remote_lstat", {
          alias: source.alias,
          path,
          user: source.user ?? null,
        });
  if (!isFileEntry(result)) {
    throw new Error("lstat вернул данные неожиданного формата");
  }
  return result;
}

/** Просмотр локального файла (F3). */
export async function viewLocalFile(path: string): Promise<ViewContent> {
  const result = await invokeCommand("fs_local_view", { path });
  if (!isViewContent(result)) {
    throw new Error("fs_local_view вернул данные неожиданного формата");
  }
  return result;
}

/** Просмотр файла телефона по USB (F3). */
export async function viewMtpFile(
  source: Extract<PanelSource, { kind: "mtp" }>,
  path: string,
): Promise<ViewContent> {
  const result = await invokeCommand("fs_mtp_view", mtpArgs(source, path));
  if (!isViewContent(result)) {
    throw new Error("fs_mtp_view вернул данные неожиданного формата");
  }
  return result;
}

/** Просмотр remote-файла по SSH (F3). */
export async function viewRemoteFile(
  source: Extract<PanelSource, { kind: "remote" }>,
  path: string,
): Promise<ViewContent> {
  const result = await invokeCommand("fs_remote_view", {
    alias: source.alias,
    path,
    user: source.user ?? null,
  });
  if (!isViewContent(result)) {
    throw new Error("fs_remote_view вернул данные неожиданного формата");
  }
  return result;
}

/** Перечень телефонов, подключённых по USB в режиме MTP. */
export interface MtpStorageInfo {
  readonly id: number;
  readonly label: string;
  readonly capacityBytes: number;
  readonly freeBytes: number;
  readonly readOnly: boolean;
}

/** Перечень телефонов, подключённых по USB в режиме MTP. */
export interface MtpDeviceInfo {
  readonly id: string;
  readonly manufacturer: string | null;
  readonly model: string | null;
  readonly storages: readonly MtpStorageInfo[];
}

/** Type guard: провалидированный телефон из invoke. */
export function isMtpDeviceInfo(value: unknown): value is MtpDeviceInfo {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const v = value as Record<string, unknown>;
  if (typeof v.id !== "string" || !Array.isArray(v.storages)) {
    return false;
  }
  return v.storages.every((storage) => {
    if (typeof storage !== "object" || storage === null) {
      return false;
    }
    const s = storage as Record<string, unknown>;
    return (
      typeof s.id === "number" &&
      typeof s.label === "string" &&
      typeof s.capacityBytes === "number" &&
      typeof s.freeBytes === "number" &&
      typeof s.readOnly === "boolean"
    );
  });
}

/** Телефон, видимый по USB, но недоступный приложению (напр. занят Nautilus). */
export interface InaccessibleMtpDeviceInfo {
  readonly id: string;
  readonly manufacturer: string | null;
  readonly model: string | null;
  /** Код причины — ключ i18n-сообщения (напр. `mtpExclusiveAccess`). */
  readonly code: FsErrorCode;
  /** Технический текст причины (для кода `other` и диагностики). */
  readonly message: string;
}

/** Type guard: провалидированный недоступный телефон из invoke. */
export function isInaccessibleMtpDeviceInfo(value: unknown): value is InaccessibleMtpDeviceInfo {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === "string" &&
    (v.manufacturer === null || typeof v.manufacturer === "string") &&
    (v.model === null || typeof v.model === "string") &&
    isFsErrorCode(v.code) &&
    typeof v.message === "string"
  );
}

/** Результат перечисления телефонов: доступные + недоступные с причиной. */
export interface MtpListing {
  readonly devices: readonly MtpDeviceInfo[];
  readonly inaccessible: readonly InaccessibleMtpDeviceInfo[];
}

/** Type guard: провалидированный листинг телефонов из invoke. */
export function isMtpListing(value: unknown): value is MtpListing {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const v = value as Record<string, unknown>;
  return (
    Array.isArray(v.devices) &&
    v.devices.every(isMtpDeviceInfo) &&
    Array.isArray(v.inaccessible) &&
    v.inaccessible.every(isInaccessibleMtpDeviceInfo)
  );
}

/** Запрашивает текущий список MTP-устройств (вызывается при открытии селектора). */
export async function listMtpDevices(): Promise<MtpListing> {
  const raw = await invokeCommand("mtp_list_devices");
  if (!isMtpListing(raw)) {
    throw new Error("mtp_list_devices вернул данные неожиданного формата");
  }
  return raw;
}

/** Извлекает MTP-устройство из пула Duoleaf. */
export async function disconnectMtpDevice(deviceId: string): Promise<boolean> {
  const result = await invokeCommand("fs_mtp_disconnect", { deviceId });
  if (typeof result !== "boolean") {
    throw new Error("fs_mtp_disconnect вернул данные неожиданного формата");
  }
  return result;
}

/** Свободное/общее место на файловой системе источника панели (в байтах). */
export interface DiskUsage {
  readonly freeBytes: number;
  readonly totalBytes: number;
}

/** Type guard: провалидированный {@link DiskUsage} из invoke (граница). */
function isDiskUsage(value: unknown): value is DiskUsage {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const v = value as Record<string, unknown>;
  return typeof v.freeBytes === "number" && typeof v.totalBytes === "number";
}

/**
 * Свободное/общее место ФС, содержащей `path`, для источника панели.
 *
 * Backend возвращает `null`, когда статистика недоступна (Windows-ФС;
 * remote-сервер без `statvfs@openssh.com`) — это **легитимный** результат
 * (показатель деградирует), а НЕ ошибка. Возвращаем `null` как есть. Любая
 * иная неожиданная форма ответа — бросаем (валидация на границе, как в
 * {@link listDir}).
 */
export async function diskUsage(source: PanelSource, path: string): Promise<DiskUsage | null> {
  assertNotDevice(source);
  const result =
    source.kind === "local"
      ? await invokeCommand("fs_local_disk_usage", { path })
      : source.kind === "mtp"
        ? await invokeCommand("fs_mtp_disk_usage", {
            deviceId: source.deviceId,
            storageId: source.storageId,
          })
        : await invokeCommand("fs_remote_disk_usage", {
            alias: source.alias,
            path,
            user: source.user ?? null,
          });
  if (result === null) {
    return null;
  }
  if (!isDiskUsage(result)) {
    throw new Error("disk_usage вернул данные неожиданного формата");
  }
  return result;
}

/**
 * Данные о праве на запись в директорию — зеркало Rust-структуры
 * `local_fs::write_access::DirWriteCheck`. Нужны для гейтинга кнопок
 * удаления/переименования: обе операции разрешаются ядром по правам
 * **родительской** директории, а не самой записи.
 *
 * Sticky-bit backend не интерпретирует (`access(2)` его не проверяет — это
 * отдельная логика внутри `unlink()`/`rename()`): сравнение с uid конкретной
 * записи делает {@link "@/lib/writeAccess".canModifyEntry}, у которого uid из
 * листинга уже есть.
 */
export interface DirWriteCheck {
  /** `access(dir, W_OK)`: учитывает группы, POSIX ACL, read-only mount. */
  readonly writable: boolean;
  /** Sticky-бит директории (`/tmp`-подобные): чужие записи трогать нельзя. */
  readonly sticky: boolean;
  /** uid владельца директории; `null` — Windows-деградация или remote. */
  readonly dirUid: number | null;
  /** Эффективный uid текущего процесса; `null` — Windows-деградация/remote. */
  readonly currentUid: number | null;
  /** root обходит sticky-ограничение. */
  readonly isRoot: boolean;
}

/**
 * Permissive-результат «ничего не знаем — ничего не блокируем». Отдаётся для
 * remote-источников (SFTP не даёт numeric uid аутентифицированного
 * пользователя — гейтить нечем) и зеркалит `PERMISSIVE_WRITE_CHECK` из
 * Rust-ветки не-Unix. Гейтинг — UX-подсказка, а не граница безопасности:
 * реальное принуждение прав остаётся за ОС/сервером при самой операции.
 */
export const PERMISSIVE_WRITE_CHECK: DirWriteCheck = {
  writable: true,
  sticky: false,
  dirUid: null,
  currentUid: null,
  isRoot: false,
};

/** Type guard: провалидированный {@link DirWriteCheck} из invoke (граница). */
function isDirWriteCheck(value: unknown): value is DirWriteCheck {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const v = value as Record<string, unknown>;
  return (
    typeof v.writable === "boolean" &&
    typeof v.sticky === "boolean" &&
    (typeof v.dirUid === "number" || v.dirUid === null) &&
    (typeof v.currentUid === "number" || v.currentUid === null) &&
    typeof v.isRoot === "boolean"
  );
}

/**
 * Право на запись в директорию `path` источника панели.
 *
 * Для remote-источников поход на backend не делается вовсе: SFTP не сообщает
 * numeric uid текущего пользователя (remote exec запрещён архитектурой), так
 * что гейтить нечем — возвращаем {@link PERMISSIVE_WRITE_CHECK}, а ошибку
 * покажет сам сервер при операции (toast).
 *
 * Неожиданная форма ответа — бросаем (валидация на границе, как в
 * {@link listDir}); реальный сбой команды (путь исчез) тоже пробрасывается,
 * решение деградировать принимает вызывающий (`useDirWriteCheck`).
 */
export async function checkWriteAccess(
  source: PanelSource,
  path: string,
): Promise<DirWriteCheck> {
  assertNotDevice(source);
  if (source.kind === "mtp") {
    const result = await invokeCommand("fs_mtp_check_write_access", {
      deviceId: source.deviceId,
      storageId: source.storageId,
    });
    if (!isDirWriteCheck(result)) {
      throw new Error("fs_mtp_check_write_access вернул данные неожиданного формата");
    }
    return result;
  }
  if (source.kind !== "local") {
    return PERMISSIVE_WRITE_CHECK;
  }
  const result = await invokeCommand("fs_local_check_write_access", { path });
  if (!isDirWriteCheck(result)) {
    throw new Error("fs_local_check_write_access вернул данные неожиданного формата");
  }
  return result;
}

/**
 * Одна запись селектора дисков: метка кнопки + путь корня диска/точки
 * монтирования. `mounted: false` (только Linux/UDisks2) — диск обнаружен, но
 * ещё не смонтирован; `path` в этом случае пуста, а `device` задаёт цель для
 * {@link mountDisk}.
 */
export interface MountPoint {
  readonly name: string;
  readonly path: string;
  readonly mounted: boolean;
  readonly device: string | null;
}

/** Type guard: провалидированный {@link MountPoint} из invoke (граница). */
function isMountPoint(value: unknown): value is MountPoint {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const v = value as Record<string, unknown>;
  return (
    typeof v.name === "string" &&
    typeof v.path === "string" &&
    typeof v.mounted === "boolean" &&
    (typeof v.device === "string" || v.device === null)
  );
}

/**
 * Перечисляет диски/точки монтирования локальной ФС (для селектора дисков
 * панели). Windows — логические диски; Linux — точки монтирования из
 * `/proc/mounts` плюс ещё не смонтированные разделы с ФС (обнаружены через
 * UDisks2, `mounted: false`); прочие Unix — корень `/`. Валидация массива на
 * границе (как в {@link listDir}).
 */
/**
 * Создаёт символическую ссылку `linkPath`, указывающую на `sourcePath`
 * (только локальная ФС). Валидация ответа на границе минимальна: пустой
 * ответ об успехе.
 */
export async function createSymlink(sourcePath: string, linkPath: string): Promise<void> {
  await invokeCommand("fs_symlink_create", { sourcePath, linkPath });
}

export async function localDisks(): Promise<MountPoint[]> {
  const result = await invokeCommand("fs_local_disks");
  if (!Array.isArray(result) || !result.every(isMountPoint)) {
    throw new Error("fs_local_disks вернул данные неожиданного формата");
  }
  return result;
}

/**
 * Монтирует ранее обнаруженный, но не смонтированный локальный диск
 * (`MountPoint.mounted === false`) через UDisks2 (Linux) — возвращает путь
 * монтирования для последующей навигации панели.
 *
 * Поддерживается только на Linux. Отклоняется с понятным сообщением на
 * прочих ОС или при сбое D-Bus (демон недоступен, авторизация отклонена) —
 * вызывающий должен показать это как toast-предупреждение, не как крах (см.
 * AGENTS.md).
 */
export async function mountDisk(device: string): Promise<string> {
  const result = await invokeCommand("fs_mount_disk", { device });
  if (typeof result !== "string") {
    throw new Error("fs_mount_disk вернул данные неожиданного формата");
  }
  return result;
}

/**
 * Размонтирует ранее подключённый локальный диск (`MountPoint.mounted ===
 * true`) через UDisks2 (Linux) — пункт «Размонтировать» контекстного меню
 * селектора дисков.
 *
 * Поддерживается только на Linux. Отклоняется с понятным сообщением на
 * прочих ОС или при сбое D-Bus (демон недоступен, диск занят) — вызывающий
 * должен показать это как toast-предупреждение, не как крах (см. AGENTS.md).
 */
export async function unmountDisk(device: string): Promise<void> {
  await invokeCommand("fs_unmount_disk", { device });
}

/** Домашняя директория (стартовый путь панели). */
export async function homeDir(): Promise<string | null> {
  const result = await invokeCommand("fs_home_dir");
  return typeof result === "string" ? result : null;
}

/**
 * Имя текущего ОС-пользователя — инфо-индикатор `UserSelector` на
 * local-источнике (только отображение, без реальной смены uid/прав —
 * архитектура без remote exec/локальной элевации в этой итерации).
 */
export async function localUsername(): Promise<string | null> {
  const result = await invokeCommand("fs_local_username");
  return typeof result === "string" ? result : null;
}

/**
 * Домашняя директория remote-пользователя на хосте `alias` (стартовый путь
 * панели при переключении на этот источник). Требует уже открытой сессии
 * (вызывается после успешного `sshInventory.connect`). `user`, если задан,
 * выбирает сессию, открытую под конкретным SSH-пользователем (см.
 * `UserSelector` — составной ключ пула).
 */
export async function remoteHomeDir(alias: string, user?: string): Promise<string> {
  const result = await invokeCommand("fs_remote_home_dir", { alias, user: user ?? null });
  if (typeof result !== "string") {
    throw new Error("fs_remote_home_dir вернул данные неожиданного формата");
  }
  return result;
}

/** Спецификация конечной точки копирования (зеркало `EndpointSpec`). */
export type EndpointSpec =
  | { readonly kind: "local"; readonly path: string }
  | {
      readonly kind: "remote";
      readonly alias: string;
      readonly path: string;
      readonly user?: string;
    }
  | {
      readonly kind: "mtp";
      readonly deviceId: string;
      readonly storageId: number;
      readonly path: string;
    };

/** Конвертирует источник панели + путь в спецификацию конечной точки. */
export function endpointOf(source: PanelSource, path: string): EndpointSpec {
  assertNotDevice(source);
  return source.kind === "local"
    ? { kind: "local", path }
    : source.kind === "mtp"
      ? {
          kind: "mtp",
          deviceId: source.deviceId,
          storageId: source.storageId,
          path,
        }
    : { kind: "remote", alias: source.alias, path, ...(source.user !== undefined ? { user: source.user } : {}) };
}

function mtpArgs(
  source: Extract<PanelSource, { kind: "mtp" }>,
  path?: string,
): { deviceId: string; storageId: number; path?: string } {
  return {
    deviceId: source.deviceId,
    storageId: source.storageId,
    ...(path === undefined ? {} : { path }),
  };
}

/** Прогресс активной копии (зеркало `TransferProgressEvent`). */
export interface TransferProgress {
  readonly id: string;
  readonly transferred: number;
  readonly total: number | null;
}

/** Type guard: провалидированный прогресс из Tauri event. */
export function isTransferProgress(value: unknown): value is TransferProgress {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === "string" &&
    typeof v.transferred === "number" &&
    (typeof v.total === "number" || v.total === null)
  );
}

let transferCounter = 0;

/** Генерирует id новой копии (сессия-локальный, не безопасен как секрет). */
export function newTransferOperationId(): string {
  transferCounter += 1;
  return `transfer-${Date.now().toString()}-${transferCounter.toString()}`;
}

/** Подписывается на прогресс копий. Возвращает unsubscribe. */
export async function listenTransferProgress(
  onProgress: (progress: TransferProgress) => void,
): Promise<() => void> {
  const unlisten = await listen("transfer://progress", (event) => {
    const payload = event.payload;
    if (isTransferProgress(payload)) {
      onProgress(payload);
    }
  });
  return unlisten;
}

/**
 * Копирует/перемещает один файл между конечными точками (все направления).
 * `operationId` позволяет вызвать `fs_cancel_transfer`; если не задан, backend
 * создаёт собственный id (совместимость со старыми потребителями/тестами).
 */
export async function copyEntry(
  from: EndpointSpec,
  to: EndpointSpec,
  move: boolean,
  operationId?: string,
): Promise<void> {
  await invokeCommand("fs_copy_entry", {
    from,
    to,
    moveEntry: move,
    ...(operationId === undefined ? {} : { operationId }),
  });
}

/** Отменяет активную копию по id операции. */
export async function cancelTransfer(operationId: string): Promise<void> {
  await invokeCommand("fs_cancel_transfer", { id: operationId });
}
