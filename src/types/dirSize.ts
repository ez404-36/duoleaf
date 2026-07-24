/**
 * Типы фонового подсчёта размера директории, зеркалящие Rust `core::dir_size`
 * и `commands::dir_size` (диалог свойств — фоновый подсчёт размера папки).
 */

/** Ошибка обхода директории (зеркало `DirSizeDirError`). */
export interface DirSizeDirError {
  readonly path: string;
  readonly reason: string;
}

/** Событие промежуточного прогресса (зеркало `DirSizeProgressEvent`). */
export interface DirSizeProgressEvent {
  readonly id: string;
  readonly bytes: number;
  readonly entries: number;
}

/** Событие завершения подсчёта (зеркало `DirSizeDoneEvent`). */
export interface DirSizeDoneEvent {
  readonly id: string;
  readonly bytes: number;
  readonly entries: number;
  readonly cancelled: boolean;
  readonly errors: readonly DirSizeDirError[];
}

/** Type guard для {@link DirSizeProgressEvent}. */
export function isDirSizeProgressEvent(value: unknown): value is DirSizeProgressEvent {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const v = value as Record<string, unknown>;
  return typeof v.id === "string" && typeof v.bytes === "number" && typeof v.entries === "number";
}

/** Type guard для {@link DirSizeDoneEvent}. */
export function isDirSizeDoneEvent(value: unknown): value is DirSizeDoneEvent {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === "string" &&
    typeof v.bytes === "number" &&
    typeof v.entries === "number" &&
    typeof v.cancelled === "boolean" &&
    Array.isArray(v.errors)
  );
}
