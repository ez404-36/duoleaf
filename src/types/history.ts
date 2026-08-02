/**
 * Типы истории посещённых директорий, зеркалящие Rust `storage::history`
 * (Directory Hotlist, `Ctrl+D`).
 */
import type { BookmarkTarget } from "@/types/bookmarks";
import type { PanelSource } from "@/types/panel";

/**
 * Одна запись истории: цель посещения (та же форма, что {@link BookmarkTarget})
 * + момент последнего посещения (unix-время, секунды). Зеркалит Rust
 * `HistoryEntry` (camelCase + flatten target).
 */
export type HistoryEntry =
  | { readonly kind: "local"; readonly path: string; readonly visitedAt: number }
  | {
      readonly kind: "remote";
      readonly alias: string;
      readonly path: string;
      readonly visitedAt: number;
    };

/** Строит {@link BookmarkTarget} из записи истории (для навигации/backend-вызовов). */
export function targetOfHistoryEntry(entry: HistoryEntry): BookmarkTarget {
  return entry.kind === "remote"
    ? { kind: "remote", alias: entry.alias, path: entry.path }
    : { kind: "local", path: entry.path };
}

/** Источник панели, соответствующий записи истории (для навигации). */
export function sourceOfHistoryEntry(entry: HistoryEntry): PanelSource {
  return entry.kind === "remote" ? { kind: "remote", alias: entry.alias } : { kind: "local" };
}

/** Type guard для {@link HistoryEntry}, приходящего с backend. */
export function isHistoryEntry(value: unknown): value is HistoryEntry {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const v = value as Record<string, unknown>;
  const kindOk = v.kind === "local" || v.kind === "remote";
  const aliasOk = v.kind === "remote" ? typeof v.alias === "string" : true;
  return (
    kindOk &&
    typeof v.path === "string" &&
    typeof v.visitedAt === "number" &&
    aliasOk
  );
}
