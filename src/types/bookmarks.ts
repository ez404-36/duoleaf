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
}

/** Строит цель закладки из источника панели и пути. */
export function targetOf(source: PanelSource, path: string): BookmarkTarget {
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

/** Type guard для {@link Bookmark}, приходящего с backend. */
export function isBookmark(value: unknown): value is Bookmark {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const v = value as Record<string, unknown>;
  const kindOk = v.kind === "local" || v.kind === "remote";
  const aliasOk = v.kind === "remote" ? typeof v.alias === "string" : true;
  return (
    typeof v.id === "string" &&
    typeof v.name === "string" &&
    kindOk &&
    typeof v.path === "string" &&
    aliasOk
  );
}
