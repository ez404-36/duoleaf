/**
 * Обёртка над Tauri-командами файловой системы (local + remote).
 * Валидирует данные на границе (см. AGENTS.md).
 */
import { invoke } from "@tauri-apps/api/core";
import type { FileEntry } from "@/types/sftp";
import { isFileEntry } from "@/types/sftp";
import type { ViewContent } from "@/types/fsView";
import { isViewContent } from "@/types/fsView";
import type { AttrChange } from "@/types/attrs";
import type { PanelSource } from "@/types/panel";

function parseEntries(raw: unknown, cmd: string): FileEntry[] {
  if (!Array.isArray(raw) || !raw.every(isFileEntry)) {
    throw new Error(`${cmd} вернул данные неожиданного формата`);
  }
  return raw;
}

/** Листинг директории для источника панели. */
export async function listDir(source: PanelSource, path: string): Promise<FileEntry[]> {
  if (source.kind === "local") {
    return parseEntries(await invoke("fs_local_list", { path }), "fs_local_list");
  }
  return parseEntries(
    await invoke("fs_remote_list", { alias: source.alias, path, trustUnknown: true }),
    "fs_remote_list",
  );
}

/** Создаёт директорию. */
export async function makeDir(source: PanelSource, path: string): Promise<void> {
  if (source.kind === "local") {
    await invoke("fs_local_mkdir", { path });
  } else {
    await invoke("fs_remote_mkdir", { alias: source.alias, path });
  }
}

/** Создаёт пустой файл (только local в MVP). */
export async function createFile(path: string): Promise<void> {
  await invoke("fs_local_create_file", { path });
}

/** Переименовывает запись. */
export async function renamePath(source: PanelSource, from: string, to: string): Promise<void> {
  if (source.kind === "local") {
    await invoke("fs_local_rename", { from, to });
  } else {
    await invoke("fs_remote_rename", { alias: source.alias, from, to });
  }
}

/** Удаляет запись. */
export async function deletePath(
  source: PanelSource,
  path: string,
  isDir: boolean,
): Promise<void> {
  if (source.kind === "local") {
    await invoke("fs_local_delete", { path });
  } else {
    await invoke("fs_remote_delete", { alias: source.alias, path, isDir });
  }
}

/** Применяет изменение атрибутов к записи (chmod/chown/utimes). */
export async function setAttrs(
  source: PanelSource,
  path: string,
  change: AttrChange,
): Promise<void> {
  if (source.kind === "local") {
    await invoke("fs_local_set_attrs", { path, change });
  } else {
    await invoke("fs_remote_set_attrs", { alias: source.alias, path, change });
  }
}

/** Читает цель симлинка (для диалога свойств). */
export async function readLink(source: PanelSource, path: string): Promise<string> {
  const result =
    source.kind === "local"
      ? await invoke("fs_local_read_link", { path })
      : await invoke("fs_remote_read_link", { alias: source.alias, path });
  if (typeof result !== "string") {
    throw new Error("read_link вернул данные неожиданного формата");
  }
  return result;
}

/** Просмотр локального файла (F3). */
export async function viewLocalFile(path: string): Promise<ViewContent> {
  const result = await invoke("fs_local_view", { path });
  if (!isViewContent(result)) {
    throw new Error("fs_local_view вернул данные неожиданного формата");
  }
  return result;
}

/** Домашняя директория (стартовый путь панели). */
export async function homeDir(): Promise<string | null> {
  const result = await invoke("fs_home_dir");
  return typeof result === "string" ? result : null;
}

/** Спецификация конечной точки копирования (зеркало `EndpointSpec`). */
export type EndpointSpec =
  | { readonly kind: "local"; readonly path: string }
  | { readonly kind: "remote"; readonly alias: string; readonly path: string };

/** Конвертирует источник панели + путь в спецификацию конечной точки. */
export function endpointOf(source: PanelSource, path: string): EndpointSpec {
  return source.kind === "local"
    ? { kind: "local", path }
    : { kind: "remote", alias: source.alias, path };
}

/** Копирует/перемещает один файл между конечными точками (4 направления). */
export async function copyEntry(
  from: EndpointSpec,
  to: EndpointSpec,
  move: boolean,
): Promise<void> {
  await invoke("fs_copy_entry", { from, to, moveEntry: move });
}
