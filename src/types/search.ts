/**
 * Типы поиска, зеркалящие Rust `core::search` и `commands::search`
 * (Фаза 5, задача 12).
 */
import type { FsErrorPayload } from "./fsError";
import { isFsErrorPayload } from "./fsError";

/** Режим сопоставления шаблона с именем (зеркало Rust `MatchMode`). */
export type SearchMatchMode = "glob" | "regex";

/** Параметры поискового запроса (зеркало `SearchQuery`, camelCase). */
export interface SearchQuery {
  readonly root: string;
  readonly pattern: string;
  readonly caseSensitive: boolean;
  /** Режим сопоставления шаблона: glob (`*`/`?`/подстрока) или regex. */
  readonly mode: SearchMatchMode;
  /** Максимальная глубина обхода; null = без лимита. */
  readonly maxDepth: number | null;
  /** Максимальное число результатов; null = без лимита. */
  readonly maxResults: number | null;
}

/** Одно найденное совпадение (зеркало `SearchHit`). */
export interface SearchHit {
  readonly path: string;
  readonly name: string;
  readonly isDir: boolean;
}

/**
 * Ошибка обхода директории (зеркало `SearchDirError`).
 *
 * `reason` — структурный payload с кодом, а не строка: `Permission denied` при
 * обходе системных каталогов возникает массово, и UI показывает переведённое
 * «Нет доступа» вместо дампа `os error 13` в локали ОС.
 */
export interface SearchDirError {
  readonly path: string;
  readonly reason: FsErrorPayload;
}

/** Событие батча результатов (зеркало `SearchHitEvent`). */
export interface SearchHitEvent {
  readonly id: string;
  readonly hits: readonly SearchHit[];
}

/** Событие завершения поиска (зеркало `SearchDoneEvent`). */
export interface SearchDoneEvent {
  readonly id: string;
  readonly matched: number;
  readonly truncated: boolean;
  readonly cancelled: boolean;
  readonly errors: readonly SearchDirError[];
}

/** Type guard для {@link SearchHitEvent}. */
export function isSearchHitEvent(value: unknown): value is SearchHitEvent {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const v = value as Record<string, unknown>;
  return typeof v.id === "string" && Array.isArray(v.hits) && v.hits.every(isSearchHit);
}

/** Type guard для {@link SearchHit}. */
export function isSearchHit(value: unknown): value is SearchHit {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const v = value as Record<string, unknown>;
  return (
    typeof v.path === "string" &&
    typeof v.name === "string" &&
    typeof v.isDir === "boolean"
  );
}

/** Type guard для {@link SearchDirError}. */
export function isSearchDirError(value: unknown): value is SearchDirError {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const v = value as Record<string, unknown>;
  return typeof v.path === "string" && isFsErrorPayload(v.reason);
}

/**
 * Type guard для {@link SearchDoneEvent}.
 *
 * Элементы `errors` валидируются, а не только тип контейнера: `reason` теперь
 * структура, и её форму нужно проверить на границе — иначе рассинхрон с
 * backend всплыл бы как `undefined.code` при рендере.
 */
export function isSearchDoneEvent(value: unknown): value is SearchDoneEvent {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === "string" &&
    typeof v.matched === "number" &&
    typeof v.truncated === "boolean" &&
    typeof v.cancelled === "boolean" &&
    Array.isArray(v.errors) &&
    v.errors.every(isSearchDirError)
  );
}
