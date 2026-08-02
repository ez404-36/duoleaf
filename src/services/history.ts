/**
 * Обёртка над Tauri-командами истории посещённых директорий (Directory
 * Hotlist, `Ctrl+D`). Валидирует данные на границе.
 */
import { invoke } from "@tauri-apps/api/core";
import type { BookmarkTarget } from "@/types/bookmarks";
import type { HistoryEntry } from "@/types/history";
import { isHistoryEntry } from "@/types/history";

/** Возвращает всю историю посещений most-recent-first. */
export async function listHistory(): Promise<HistoryEntry[]> {
  const raw = await invoke("history_list");
  if (!Array.isArray(raw) || !raw.every(isHistoryEntry)) {
    throw new Error("history_list вернул данные неожиданного формата");
  }
  return raw;
}

/** Регистрирует посещение `target` (текущий момент). */
export async function pushHistory(target: BookmarkTarget): Promise<void> {
  await invoke("history_push", { target });
}
