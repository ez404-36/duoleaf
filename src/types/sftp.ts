/**
 * Типы SFTP-записей ФС, зеркалящие Rust `core::sftp_native::entry`.
 * Используются панелями (Фаза 4) для отображения листинга.
 */

/** Тип записи файловой системы (зеркало `FileKind`). */
export type FileKind = "directory" | "file" | "symlink" | "other";

/** Точные метаданные записи ФС (зеркало `FileEntry`, camelCase). */
export interface FileEntry {
  /** Имя записи (без пути). */
  readonly name: string;
  /** Тип записи. */
  readonly kind: FileKind;
  /** Размер в байтах (если известен). */
  readonly size: number | null;
  /** uid владельца. */
  readonly uid: number | null;
  /** gid группы. */
  readonly gid: number | null;
  /** Права (mode-биты). */
  readonly permissions: number | null;
  /** Время последнего доступа (unix, секунды). */
  readonly atime: number | null;
  /** Время последней модификации (unix, секунды). */
  readonly mtime: number | null;
  /**
   * Время создания (unix, секунды). Всегда `null` для remote-записей —
   * протокол SFTP не передаёт время создания. Для локальной ФС может быть
   * `null`, если платформа/ФС не поддерживает `created()` (деградация).
   */
  readonly birthtime: number | null;
}

/** Прогресс передачи файла (зеркало `Progress`). */
export interface TransferProgress {
  /** Передано байт. */
  readonly transferred: number;
  /** Всего байт (если известно). */
  readonly total: number | null;
}

/** Доля выполнения передачи в диапазоне 0..1, если известен общий размер. */
export function transferFraction(p: TransferProgress): number | null {
  if (p.total === null) {
    return null;
  }
  if (p.total === 0) {
    return 1;
  }
  return Math.min(p.transferred / p.total, 1);
}

/** Является ли запись директорией. */
export function isDirectory(entry: FileEntry): boolean {
  return entry.kind === "directory";
}

/** Type guard для {@link FileEntry}, приходящего с backend. */
export function isFileEntry(value: unknown): value is FileEntry {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const v = value as Record<string, unknown>;
  const kinds: readonly FileKind[] = ["directory", "file", "symlink", "other"];
  const nullableNumber = (x: unknown): boolean => x === null || typeof x === "number";
  return (
    typeof v.name === "string" &&
    typeof v.kind === "string" &&
    (kinds as readonly string[]).includes(v.kind) &&
    nullableNumber(v.size) &&
    nullableNumber(v.uid) &&
    nullableNumber(v.gid) &&
    nullableNumber(v.permissions) &&
    nullableNumber(v.atime) &&
    nullableNumber(v.mtime) &&
    nullableNumber(v.birthtime)
  );
}
