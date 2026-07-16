/**
 * Тип изменения атрибутов файла, зеркалящий Rust `core::attrs::AttrChange`.
 * Каждое поле опционально: отсутствие = «не менять».
 */
export interface AttrChange {
  readonly mode?: number;
  readonly uid?: number;
  readonly gid?: number;
  readonly atime?: number;
  readonly mtime?: number;
}

/** Пустой ли набор изменений. */
export function isEmptyChange(change: AttrChange): boolean {
  return (
    change.mode === undefined &&
    change.uid === undefined &&
    change.gid === undefined &&
    change.atime === undefined &&
    change.mtime === undefined
  );
}
