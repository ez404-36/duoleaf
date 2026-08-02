/**
 * Обёртка над Tauri-командами недавних файлов (вкладка «Недавние файлы»
 * Directory Hotlist, `Ctrl+D`). Валидирует данные на границе.
 */
import { invoke } from "@tauri-apps/api/core";
import type { BookmarkTarget } from "@/types/bookmarks";
import type { RecentFileAction, RecentFileEntry } from "@/types/recentFiles";
import { isRecentFileEntry } from "@/types/recentFiles";

/** Возвращает все недавние файлы most-recent-first. */
export async function listRecentFiles(): Promise<RecentFileEntry[]> {
  const raw = await invoke("recent_files_list");
  if (!Array.isArray(raw) || !raw.every(isRecentFileEntry)) {
    throw new Error("recent_files_list вернул данные неожиданного формата");
  }
  return raw;
}

/** Регистрирует доступ к `target` с действием `action` (текущий момент). */
export async function pushRecentFile(
  target: BookmarkTarget,
  action: RecentFileAction,
): Promise<void> {
  await invoke("recent_files_push", { target, action });
}
