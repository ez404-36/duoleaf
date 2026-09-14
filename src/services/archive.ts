/**
 * Обёртка над Tauri-командами архивации (Фаза 5, задача 13).
 */
import { invokeCommand } from "./command";
import type { PanelSource } from "@/types/panel";
import { assertNotDevice } from "@/types/panel";

/** Источник архивации: имя внутри архива + путь на диске/remote. */
export interface ArchiveSource {
  readonly name: string;
  readonly path: string;
}

/** Поддерживаемые расширения архивов (для валидации имени назначения). */
export const ARCHIVE_EXTENSIONS = [".zip", ".tar", ".tar.gz", ".tgz"] as const;

/** Определяет, распознаётся ли формат по имени файла. */
export function isSupportedArchiveName(name: string): boolean {
  const lower = name.toLowerCase();
  return ARCHIVE_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/** Создаёт архив из источников. Для remote требуется активная сессия alias. */
export async function createArchive(
  source: PanelSource,
  dest: string,
  sources: readonly ArchiveSource[],
): Promise<void> {
  assertNotDevice(source);
  if (source.kind === "local") {
    await invokeCommand("archive_create_local", { dest, sources });
  } else if (source.kind === "mtp") {
    throw new Error("архивы в MTP-хранилищах пока не поддерживаются");
  } else {
    await invokeCommand("archive_create_remote", {
      alias: source.alias,
      dest,
      sources,
      user: source.user ?? null,
    });
  }
}

/** Распаковывает архив в директорию `destDir`. */
export async function extractArchive(
  source: PanelSource,
  src: string,
  destDir: string,
): Promise<void> {
  assertNotDevice(source);
  if (source.kind === "local") {
    await invokeCommand("archive_extract_local", { src, destDir });
  } else if (source.kind === "mtp") {
    throw new Error("архивы в MTP-хранилищах пока не поддерживаются");
  } else {
    await invokeCommand("archive_extract_remote", {
      alias: source.alias,
      src,
      destDir,
      user: source.user ?? null,
    });
  }
}
