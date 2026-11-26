/**
 * Типы недавних файлов, зеркалящие Rust `storage::recent_files`
 * (вкладка «Недавние файлы» Directory Hotlist, `Ctrl+D`).
 */
import type { BookmarkTarget } from "@/types/bookmarks";
import type { PanelSource } from "@/types/panel";

/** Действие над файлом, приведшее к записи. */
export type RecentFileAction = "opened" | "edited" | "deleted" | "moved";

/**
 * Одна запись недавнего файла: цель (та же форма, что {@link BookmarkTarget})
 * + действие + момент последнего доступа (unix-время, секунды). Зеркалит Rust
 * `RecentFileEntry` (camelCase + flatten target).
 */
export type RecentFileEntry =
  | {
      readonly kind: "local";
      readonly path: string;
      readonly action: RecentFileAction;
      readonly accessedAt: number;
    }
  | {
      readonly kind: "remote";
      readonly alias: string;
      readonly path: string;
      readonly action: RecentFileAction;
      readonly accessedAt: number;
    };

/** Строит {@link BookmarkTarget} из записи недавнего файла (для backend-вызовов). */
export function targetOfRecentFile(entry: RecentFileEntry): BookmarkTarget {
  return entry.kind === "remote"
    ? { kind: "remote", alias: entry.alias, path: entry.path }
    : { kind: "local", path: entry.path };
}

/** Источник панели, соответствующий записи недавнего файла. */
export function sourceOfRecentFile(entry: RecentFileEntry): PanelSource {
  return entry.kind === "remote" ? { kind: "remote", alias: entry.alias } : { kind: "local" };
}

/** Type guard для {@link RecentFileEntry}, приходящего с backend. */
export function isRecentFileEntry(value: unknown): value is RecentFileEntry {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const v = value as Record<string, unknown>;
  const kindOk = v.kind === "local" || v.kind === "remote";
  const aliasOk = v.kind === "remote" ? typeof v.alias === "string" : true;
  return (
    kindOk &&
    typeof v.path === "string" &&
    (v.action === "opened" ||
      v.action === "edited" ||
      v.action === "deleted" ||
      v.action === "moved") &&
    typeof v.accessedAt === "number" &&
    aliasOk
  );
}
