/**
 * Типы закладок путей, зеркалящие Rust `storage::bookmarks` (Фаза 5, задача 11).
 */
import type { PanelSource } from "@/types/panel";

/** Цель закладки: локальный путь или remote-путь (зеркало `BookmarkTarget`). */
export type BookmarkTarget =
  | { readonly kind: "local"; readonly path: string }
  | { readonly kind: "remote"; readonly alias: string; readonly path: string };

/** Одна закладка (зеркало `Bookmark`, camelCase + flatten target). */
export interface Bookmark {
  readonly id: string;
  readonly name: string;
  readonly kind: "local" | "remote";
  readonly path: string;
  /** Alias хоста — только для remote-закладок. */
  readonly alias?: string;
  /**
   * Тип пути в избранном. Отсутствует в записях, сохранённых до появления
   * файлов в избранном; такие записи — каталоги (старая модель закладок).
   */
  readonly entryKind?: "directory" | "file";
}

/** Строит цель закладки из источника панели и пути. */
export function targetOf(source: PanelSource, path: string): BookmarkTarget {
  if (source.kind === "device") {
    throw new Error("закладка на папку телефона не поддерживается");
  }
  if (source.kind === "mtp") {
    throw new Error("закладки для MTP-хранилищ не поддерживаются");
  }
  return source.kind === "local"
    ? { kind: "local", path }
    : { kind: "remote", alias: source.alias, path };
}

/** Источник панели, соответствующий закладке (для навигации). */
export function sourceOfBookmark(bookmark: Bookmark): PanelSource {
  if (bookmark.kind === "remote" && bookmark.alias !== undefined) {
    return { kind: "remote", alias: bookmark.alias };
  }
  return { kind: "local" };
}

/** Источник панели, соответствующий цели закладки (для навигации). */
export function sourceOfTarget(target: BookmarkTarget): PanelSource {
  return target.kind === "remote" ? { kind: "remote", alias: target.alias } : { kind: "local" };
}

/** Совпадает ли цель закладки `bookmark` с `target` (kind + alias + path). */
export function bookmarkMatchesTarget(bookmark: Bookmark, target: BookmarkTarget): boolean {
  if (target.kind === "local") {
    return bookmark.kind === "local" && bookmark.path === target.path;
  }
  return bookmark.kind === "remote" && bookmark.alias === target.alias && bookmark.path === target.path;
}

/**
 * Ищет существующую закладку для `target` в списке `bookmarks` (или
 * `undefined`, если её нет) — используется контекстным меню записи, чтобы
 * решить, показывать «Добавить в закладки» или «Удалить из закладок».
 */
export function findBookmarkForTarget(
  bookmarks: readonly Bookmark[],
  target: BookmarkTarget,
): Bookmark | undefined {
  return bookmarks.find((b) => bookmarkMatchesTarget(b, target));
}

/** Type guard для {@link Bookmark}, приходящего с backend. */
export function isBookmark(value: unknown): value is Bookmark {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const v = value as Record<string, unknown>;
  const kindOk = v.kind === "local" || v.kind === "remote";
  const aliasOk = v.kind === "remote" ? typeof v.alias === "string" : true;
  const entryKindOk =
    v.entryKind === undefined || v.entryKind === "directory" || v.entryKind === "file";
  return (
    typeof v.id === "string" &&
    typeof v.name === "string" &&
    kindOk &&
    typeof v.path === "string" &&
    aliasOk &&
    entryKindOk
  );
}
