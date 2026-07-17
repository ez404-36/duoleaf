/**
 * Чистая логика автодополнения пути для строки-инпута панели.
 *
 * Разбивает набираемый абсолютный POSIX-путь на директорию для листинга и
 * незавершённый последний сегмент (leaf) для фильтрации; фильтрует имена
 * директорий по префиксу leaf. IO здесь нет — только строковые операции,
 * тестируется без окружения.
 */
import type { FileEntry } from "@/types/sftp";
import { joinPath } from "@/lib/fsPath";

/** Максимум подсказок в выпадающем списке. */
export const MAX_SUGGESTIONS = 50;

export interface TypedPath {
  /** Директория, которую нужно листать. */
  readonly dir: string;
  /** Незавершённый последний сегмент (фильтр по префиксу). */
  readonly leaf: string;
}

/**
 * Разбивает набираемый путь на `{ dir, leaf }`. Только абсолютные пути
 * (начинающиеся с `/`) поддерживаются — иначе `null` (нечего листать).
 *   `/var/lo` → { dir: "/var", leaf: "lo" }
 *   `/var/`   → { dir: "/var", leaf: "" }
 *   `/`       → { dir: "/",    leaf: "" }
 */
export function splitTypedPath(text: string): TypedPath | null {
  if (!text.startsWith("/")) {
    return null;
  }
  const lastSlash = text.lastIndexOf("/");
  const dir = lastSlash === 0 ? "/" : text.slice(0, lastSlash);
  const leaf = text.slice(lastSlash + 1);
  return { dir, leaf };
}

/**
 * Отбирает из листинга имена директорий, чьё имя начинается с `leaf`
 * (регистронезависимо), сортирует по алфавиту и ограничивает
 * {@link MAX_SUGGESTIONS}. Записи-не-директории игнорируются.
 */
export function filterDirSuggestions(entries: readonly FileEntry[], leaf: string): string[] {
  const lower = leaf.toLowerCase();
  return entries
    .filter((e) => e.kind === "directory" && e.name.toLowerCase().startsWith(lower))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }))
    .slice(0, MAX_SUGGESTIONS);
}

/**
 * Заменяет незавершённый leaf выбранным именем директории и добавляет
 * завершающий `/`, чтобы следующий раунд листал детей выбранной папки.
 * Возвращает новый текст для инпута.
 */
export function completePath(draft: string, name: string): string {
  const split = splitTypedPath(draft);
  const base = split === null ? draft : split.dir;
  // joinPath не оставляет завершающий `/`, поэтому добавляем его безусловно,
  // чтобы следующий раунд листал детей выбранной папки.
  return `${joinPath(base, name)}/`;
}
