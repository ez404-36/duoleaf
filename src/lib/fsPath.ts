/**
 * Чистые операции над путями панелей (TS-зеркало Rust `core::local_fs::path`).
 * Local-пути в MVP тоже трактуются как POSIX (целевые платформы + Tauri
 * нормализуют). Remote — всегда POSIX.
 */

/** Соединяет POSIX-путь с именем дочерней записи. */
export function joinPath(base: string, name: string): string {
  if (base === "" || base === "/") {
    return `/${name.replace(/^\/+/, "")}`;
  }
  return `${base.replace(/\/+$/, "")}/${name.replace(/^\/+/, "")}`;
}

/** Родитель POSIX-пути. Корень остаётся `/`. */
export function parentPath(path: string): string {
  const trimmed = path.replace(/\/+$/, "");
  if (trimmed === "") {
    return "/";
  }
  const idx = trimmed.lastIndexOf("/");
  if (idx <= 0) {
    return "/";
  }
  return trimmed.slice(0, idx);
}

/** Является ли путь корнем. */
export function isRoot(path: string): boolean {
  return path.replace(/\/+$/, "") === "";
}

/** Последний компонент пути (basename). */
export function baseName(path: string): string {
  const trimmed = path.replace(/\/+$/, "");
  const idx = trimmed.lastIndexOf("/");
  return idx >= 0 ? trimmed.slice(idx + 1) : trimmed;
}
