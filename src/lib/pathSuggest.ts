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

/** Абсолютный Windows-путь: буква диска (`C:\`, `C:/`) или UNC (`\\`). */
const WINDOWS_ABS_RE = /^([A-Za-z]:[\\/]|\\\\)/;

/**
 * Разбивает набираемый абсолютный путь на `{ dir, leaf }`. Поддерживаются
 * POSIX-пути (начинаются с `/`) и Windows-пути (буква диска `C:\…` или UNC
 * `\\server\…`); прочее — `null` (нечего листать).
 *   `/var/lo`      → { dir: "/var",     leaf: "lo" }
 *   `/var/`        → { dir: "/var",     leaf: "" }
 *   `/`            → { dir: "/",        leaf: "" }
 *   `C:\Us`        → { dir: "C:\\",     leaf: "Us" }
 *   `C:\Users\do`  → { dir: "C:\\Users", leaf: "do" }
 */
export function splitTypedPath(text: string): TypedPath | null {
  if (text.startsWith("/")) {
    const lastSlash = text.lastIndexOf("/");
    const dir = lastSlash === 0 ? "/" : text.slice(0, lastSlash);
    const leaf = text.slice(lastSlash + 1);
    return { dir, leaf };
  }
  if (WINDOWS_ABS_RE.test(text)) {
    const lastSep = Math.max(text.lastIndexOf("\\"), text.lastIndexOf("/"));
    if (lastSep < 0) {
      return null;
    }
    const leaf = text.slice(lastSep + 1);
    // Разделитель — часть корня диска (`C:\`): dir остаётся с завершающим `\`,
    // иначе `C:` без разделителя перестанет быть абсолютным.
    const head = text.slice(0, lastSep);
    const dir = /^[A-Za-z]:$/.test(head) ? `${head}\\` : head;
    return { dir, leaf };
  }
  return null;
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
 * завершающий разделитель, чтобы следующий раунд листал детей выбранной папки.
 * Разделитель — нативный: `\` для Windows-путей (буква диска/UNC), иначе `/`.
 * Возвращает новый текст для инпута.
 */
export function completePath(draft: string, name: string): string {
  const split = splitTypedPath(draft);
  const base = split === null ? draft : split.dir;
  const joined = joinPath(base, name);
  // joinPath не оставляет завершающий разделитель, поэтому добавляем его
  // безусловно (нативный для стиля пути), чтобы следующий раунд листал детей.
  const sep = /^([A-Za-z]:[\\/]|\\\\)/.test(joined) ? "\\" : "/";
  return `${joined}${sep}`;
}
