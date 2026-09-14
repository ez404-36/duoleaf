/**
 * Чистая логика фильтрации списков Directory Hotlist (`Ctrl+D`): закладки и
 * история посещённых путей сужаются одним и тем же текстовым полем
 * (регистронезависимо) и общим каскадным фильтром «хост → диск» (см.
 * {@link HotlistHostFilter}/{@link HotlistDiskFilter}). Закладки — только по
 * имени (см. {@link filterBookmarksForHotlist}); история — по имени (basename)
 * или полному пути (нет пользовательского имени, см.
 * {@link filterHistoryForHotlist}). IO здесь нет — тестируется без окружения
 * (тот же принцип, что и `lib/fileSort.filterEntries`).
 */
import type { Bookmark, BookmarkTarget } from "@/types/bookmarks";
import { sourceOfTarget } from "@/types/bookmarks";
import type { HistoryEntry } from "@/types/history";
import { targetOfHistoryEntry } from "@/types/history";
import type { RecentFileEntry } from "@/types/recentFiles";
import { targetOfRecentFile } from "@/types/recentFiles";
import type { MountPoint } from "@/services/fs";
import type { PanelSource } from "@/types/panel";
import { baseName } from "@/lib/fsPath";
import { findDiskForPath } from "@/lib/diskRoot";

/**
 * Фильтр по хосту: `"all"` (дефолт, без фильтрации) или конкретный источник
 * (local либо remote по alias). Значение селекта в UI — кодируется строкой
 * (см. {@link encodeHostFilter}/{@link decodeHostFilter}), т.к. `Select`
 * работает со строковыми value.
 */
export type HotlistHostFilter = "all" | PanelSource;

/**
 * Фильтр по диску: значение `DISK_FILTER_ALL` (дефолт, без фильтрации) или
 * путь конкретной точки монтирования (`MountPoint.path`). Применим только
 * когда {@link HotlistHostFilter} — `{ kind: "local" }` (у remote-источника
 * нет понятия «диск» — SFTP видит единственную ФС сервера). Тип — просто
 * `string` (не литеральный юнион с `"all"`): `MountPoint.path` тоже строка,
 * так что различить их на уровне типов невозможно — сравнение идёт по
 * значению константы {@link DISK_FILTER_ALL}.
 */
export type HotlistDiskFilter = string;

/** Значение {@link HotlistDiskFilter}, означающее «без фильтрации по диску». */
export const DISK_FILTER_ALL = "all";

const HOST_FILTER_ALL = "all";
const HOST_FILTER_LOCAL = "local";
const HOST_FILTER_DEVICE = "device";
const HOST_FILTER_REMOTE_PREFIX = "remote:";

/** Кодирует {@link HotlistHostFilter} в строковое value для `Select`. */
export function encodeHostFilter(filter: HotlistHostFilter): string {
  if (filter === HOST_FILTER_ALL) {
    return HOST_FILTER_ALL;
  }
  if (filter.kind === "local") {
    return HOST_FILTER_LOCAL;
  }
  if (filter.kind === "device") {
    return HOST_FILTER_DEVICE;
  }
  if (filter.kind === "mtp") {
    return "mtp";
  }
  return `${HOST_FILTER_REMOTE_PREFIX}${filter.alias}`;
}

/** Декодирует строковое value `Select` обратно в {@link HotlistHostFilter}. */
export function decodeHostFilter(value: string): HotlistHostFilter {
  if (value === HOST_FILTER_ALL) {
    return HOST_FILTER_ALL;
  }
  if (value === HOST_FILTER_LOCAL) {
    return { kind: "local" };
  }
  if (value === HOST_FILTER_DEVICE) {
    return { kind: "device" };
  }
  if (value === "mtp") {
    return { kind: "mtp", deviceId: "", storageId: 0 };
  }
  if (value.startsWith(HOST_FILTER_REMOTE_PREFIX)) {
    return { kind: "remote", alias: value.slice(HOST_FILTER_REMOTE_PREFIX.length) };
  }
  return HOST_FILTER_ALL;
}

/** Совпадает ли источник цели (закладки/истории) с выбранным фильтром хоста. */
function matchesHostFilter(target: BookmarkTarget, hostFilter: HotlistHostFilter): boolean {
  if (hostFilter === HOST_FILTER_ALL) {
    return true;
  }
  const source = sourceOfTarget(target);
  if (hostFilter.kind === "local") {
    return source.kind === "local";
  }
  if (hostFilter.kind === "device") {
    return source.kind === "device";
  }
  if (hostFilter.kind === "mtp") {
    return source.kind === "mtp";
  }
  return source.kind === "remote" && source.alias === hostFilter.alias;
}

/**
 * Совпадает ли путь цели с выбранным фильтром диска. Диск применим только к
 * local-целям — remote-цель проходит фильтр, только если диск не выбран
 * (`"all"`), т.к. диск для remote не определён по построению.
 */
function matchesDiskFilter(
  target: BookmarkTarget,
  diskFilter: HotlistDiskFilter,
  disks: readonly MountPoint[],
): boolean {
  if (diskFilter === DISK_FILTER_ALL) {
    return true;
  }
  if (target.kind !== "local") {
    return false;
  }
  return findDiskForPath(disks, target.path)?.path === diskFilter;
}

/**
 * Отображаемое имя записи истории — basename пути (для корня — сам путь).
 * Переиспользует {@link baseName} из `lib/fsPath` (не дублирует POSIX/Windows
 * разбор пути) — local-пути на Windows используют `\` и букву диска
 * (`C:\Users\foo`), которые наивный POSIX-only парсинг по `/` не распознаёт.
 */
export function historyEntryLabel(entry: HistoryEntry): string {
  const base = baseName(entry.path);
  return base === "" ? "/" : base;
}

/**
 * Отображаемое имя недавнего файла — basename пути (как {@link historyEntryLabel},
 * та же реализация `baseName` из `lib/fsPath`, корректная для Windows-путей).
 */
export function recentFileLabel(entry: RecentFileEntry): string {
  const base = baseName(entry.path);
  return base === "" ? entry.path : base;
}

/** Совпадает ли `haystack` с `needle` по подстроке (регистронезависимо). */
function matches(needle: string, ...haystack: readonly string[]): boolean {
  if (needle === "") {
    return true;
  }
  const lower = needle.toLocaleLowerCase();
  return haystack.some((h) => h.toLocaleLowerCase().includes(lower));
}

/** Общие параметры каскадного фильтра «хост → диск», не зависящие от вкладки. */
export interface HotlistCascadeFilter {
  readonly host: HotlistHostFilter;
  readonly disk: HotlistDiskFilter;
  /** Точки монтирования локальной ФС — для сопоставления {@link HotlistDiskFilter}. */
  readonly disks: readonly MountPoint[];
}

/**
 * Фильтрует закладки по подстроке в имени и каскадному фильтру «хост → диск».
 * Пустой/пробельный `query` и `host: "all"` не сужают соответствующее
 * измерение (тот же порядок при полном отсутствии фильтров).
 *
 * Текстовый фильтр — только по имени (не по пути): у закладки всегда есть
 * осмысленное имя (по умолчанию — basename пути, см. Rust `default_name`,
 * либо заданное пользователем при добавлении), поэтому дополнительный
 * матчинг по полному пути избыточен и на практике не отсеивает ничего, что
 * не найдётся по имени — только шумит при вводе фрагментов пути, которых нет
 * в имени.
 */
export function filterBookmarksForHotlist(
  bookmarks: readonly Bookmark[],
  query: string,
  cascade: HotlistCascadeFilter,
): Bookmark[] {
  const needle = query.trim();
  return bookmarks.filter((b) => {
    const target = targetOfBookmarkForFilter(b);
    return (
      (needle === "" || matches(needle, b.name)) &&
      matchesHostFilter(target, cascade.host) &&
      matchesDiskFilter(target, cascade.disk, cascade.disks)
    );
  });
}

/**
 * Фильтрует записи истории по подстроке в имени (basename) или пути и
 * каскадному фильтру «хост → диск». Порядок (most-recent-first) сохраняется.
 */
export function filterHistoryForHotlist(
  history: readonly HistoryEntry[],
  query: string,
  cascade: HotlistCascadeFilter,
): HistoryEntry[] {
  const needle = query.trim();
  return history.filter((e) => {
    const target = targetOfHistoryEntry(e);
    return (
      (needle === "" || matches(needle, historyEntryLabel(e), e.path)) &&
      matchesHostFilter(target, cascade.host) &&
      matchesDiskFilter(target, cascade.disk, cascade.disks)
    );
  });
}

/**
 * Фильтрует записи недавних файлов по подстроке в имени (basename) или пути и
 * каскадному фильтру «хост → диск». Порядок (most-recent-first) сохраняется.
 * Та же логика, что {@link filterHistoryForHotlist}.
 */
export function filterRecentFilesForHotlist(
  recentFiles: readonly RecentFileEntry[],
  query: string,
  cascade: HotlistCascadeFilter,
): RecentFileEntry[] {
  const needle = query.trim();
  return recentFiles.filter((e) => {
    const target = targetOfRecentFile(e);
    return (
      (needle === "" || matches(needle, recentFileLabel(e), e.path)) &&
      matchesHostFilter(target, cascade.host) &&
      matchesDiskFilter(target, cascade.disk, cascade.disks)
    );
  });
}

/** Строит {@link BookmarkTarget} из закладки (для внутреннего матчинга фильтров). */
function targetOfBookmarkForFilter(bookmark: Bookmark): BookmarkTarget {
  return bookmark.kind === "remote" && bookmark.alias !== undefined
    ? { kind: "remote", alias: bookmark.alias, path: bookmark.path }
    : { kind: "local", path: bookmark.path };
}

/**
 * Собирает опции селекта «Хост» из фактических источников, встречающихся в
 * закладках, истории и недавних файлах (не полный SSH-инвентарь — показываем
 * только те хосты, по которым реально есть записи, иначе пустые пункты только
 * шумят). `null` (local) идёт первым, если встречается; remote-алиасы — по
 * алфавиту.
 */
export function collectHostFilterOptions(
  bookmarks: readonly Bookmark[],
  history: readonly HistoryEntry[],
  recentFiles: readonly RecentFileEntry[] = [],
): readonly PanelSource[] {
  let hasLocal = false;
  const aliases = new Set<string>();
  for (const b of bookmarks) {
    const target = targetOfBookmarkForFilter(b);
    if (target.kind === "local") {
      hasLocal = true;
    } else {
      aliases.add(target.alias);
    }
  }
  for (const e of history) {
    if (e.kind === "local") {
      hasLocal = true;
    } else {
      aliases.add(e.alias);
    }
  }
  for (const e of recentFiles) {
    if (e.kind === "local") {
      hasLocal = true;
    } else {
      aliases.add(e.alias);
    }
  }
  const options: PanelSource[] = [];
  if (hasLocal) {
    options.push({ kind: "local" });
  }
  for (const alias of [...aliases].sort((a, b) => a.localeCompare(b))) {
    options.push({ kind: "remote", alias });
  }
  return options;
}
