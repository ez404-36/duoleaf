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

/**
 * Наибольший общий префикс имён (сравнение без учёта регистра, как в фильтре
 * подсказок). Возвращает символы из первого имени, чтобы сохранить исходный
 * регистр ФС. Работает по кодпоинтам — не рвёт суррогатные пары.
 */
export function commonNamePrefix(names: readonly string[]): string {
  const iters = names.map((n) => n[Symbol.iterator]());
  const first = iters[0];
  if (first === undefined) {
    return "";
  }
  let prefix = "";
  for (;;) {
    const next = first.next();
    if (next.done) {
      break;
    }
    const cp = next.value;
    let all = true;
    // Первый итератор уже потребил свой кодпоинт; сверяем остальные.
    for (let i = 1; i < iters.length; i++) {
      const it = iters[i];
      const other = it === undefined ? undefined : it.next();
      if (other === undefined || other.done || other.value.toLowerCase() !== cp.toLowerCase()) {
        all = false;
        break;
      }
    }
    if (!all) {
      break;
    }
    prefix += cp;
  }
  return prefix;
}

/**
 * Частичное автодополнение по общему префиксу (Tab, как в bash): заменяет
 * незавершённый leaf набранным префиксом БЕЗ завершающего разделителя —
 * пользователь может продолжать уточнять. Возвращает новый текст инпута.
 */
export function completePathPrefix(draft: string, prefix: string): string {
  const split = splitTypedPath(draft);
  if (split === null) {
    return draft;
  }
  return joinPath(split.dir, prefix);
}
