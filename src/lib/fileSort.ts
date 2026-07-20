/**
 * Чистые утилиты сортировки и форматирования записей ФС для панелей.
 * Директории группируются выше файлов, если не отключено настройкой
 * `foldersFirst`.
 */
import type { FileEntry } from "@/types/sftp";

/** Ключ сортировки. */
export type SortKey = "name" | "size" | "mtime" | "perms" | "kind";
/** Направление сортировки. */
export type SortDir = "asc" | "desc";

export interface SortState {
  readonly key: SortKey;
  readonly dir: SortDir;
}

function dirRank(entry: FileEntry, foldersFirst: boolean): number {
  if (!foldersFirst) {
    return 0;
  }
  return entry.kind === "directory" ? 0 : 1;
}

function compareByKey(a: FileEntry, b: FileEntry, key: SortKey): number {
  switch (key) {
    case "name":
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
    case "size":
      return (a.size ?? 0) - (b.size ?? 0);
    case "mtime":
      return (a.mtime ?? 0) - (b.mtime ?? 0);
    case "perms":
      return (a.permissions ?? -1) - (b.permissions ?? -1);
    case "kind":
      return a.kind.localeCompare(b.kind);
  }
}

/**
 * Сортирует записи по выбранному ключу и направлению. Если `foldersFirst`
 * (по умолчанию `true`), директории группируются выше файлов независимо от
 * ключа/направления. Возвращает новый массив (не мутирует вход).
 */
export function sortEntries(
  entries: readonly FileEntry[],
  sort: SortState,
  foldersFirst = true,
): FileEntry[] {
  const copy = [...entries];
  copy.sort((a, b) => {
    const dirDiff = dirRank(a, foldersFirst) - dirRank(b, foldersFirst);
    if (dirDiff !== 0) {
      return dirDiff;
    }
    const base = compareByKey(a, b, sort.key);
    const tie = base !== 0 ? base : a.name.localeCompare(b.name);
    return sort.dir === "asc" ? tie : -tie;
  });
  return copy;
}

/**
 * Фильтрует записи по подстроке имени (регистронезависимо, как литерал — не
 * regex). Пустой/пробельный `query` возвращает исходный массив без изменений
 * (тот же порядок). Используется inline-фильтром панели: применяется к
 * `entries` до сортировки, поэтому все производные (статус-бар, счётчики,
 * выделение) честно учитывают отфильтрованный вид.
 */
export function filterEntries(entries: readonly FileEntry[], query: string): FileEntry[] {
  const needle = query.trim().toLocaleLowerCase();
  if (needle === "") {
    return [...entries];
  }
  return entries.filter((e) => e.name.toLocaleLowerCase().includes(needle));
}

/**
 * Отфильтровывает скрытые записи (имя начинается с `.`, кроме служебных `.`/
 * `..`, которые backend не отдаёт в листинге). Если `showHidden` — возвращает
 * исходный массив без изменений (тот же порядок).
 */
export function filterHidden(entries: readonly FileEntry[], showHidden: boolean): FileEntry[] {
  if (showHidden) {
    return [...entries];
  }
  return entries.filter((e) => !e.name.startsWith("."));
}

/** Переключает направление сортировки для того же ключа или задаёт новый ключ (asc). */
export function toggleSort(current: SortState, key: SortKey): SortState {
  if (current.key === key) {
    return { key, dir: current.dir === "asc" ? "desc" : "asc" };
  }
  return { key, dir: "asc" };
}

/** Форматирует размер в человекочитаемый вид. */
export function formatSize(size: number | null, isDir: boolean): string {
  if (isDir) {
    return "<DIR>";
  }
  if (size === null) {
    return "";
  }
  const units = ["Б", "Кб", "Мб", "Гб", "Тб"];
  let value = size;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const rounded = unit === 0 ? value : Math.round(value * 10) / 10;
  return `${rounded} ${units[unit]}`;
}

/** Форматирует unix-время (секунды) в локальную дату-время. */
export function formatMtime(mtime: number | null): string {
  if (mtime === null) {
    return "";
  }
  const d = new Date(mtime * 1000);
  const pad = (n: number): string => n.toString().padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Форматирует mode-биты в rwx-строку (напр. 0o755 → "rwxr-xr-x"). */
export function formatPermissions(mode: number | null): string {
  if (mode === null) {
    return "";
  }
  const bits = ["r", "w", "x"];
  let out = "";
  for (let shift = 6; shift >= 0; shift -= 3) {
    const group = (mode >> shift) & 0b111;
    for (let i = 0; i < 3; i += 1) {
      out += (group >> (2 - i)) & 1 ? bits[i] : "-";
    }
  }
  return out;
}
