/**
 * Обёртка над Tauri-командами закладок. Валидирует данные на границе.
 */
import { invoke } from "@tauri-apps/api/core";
import type { Bookmark, BookmarkTarget } from "@/types/bookmarks";
import { isBookmark } from "@/types/bookmarks";

/** Возвращает все закладки в порядке добавления. */
export async function listBookmarks(): Promise<Bookmark[]> {
  const raw = await invoke("bookmarks_list");
  if (!Array.isArray(raw) || !raw.every(isBookmark)) {
    throw new Error("bookmarks_list вернул данные неожиданного формата");
  }
  return raw;
}

/** Добавляет закладку. Возвращает id (существующий при дубликате). */
export async function addBookmark(
  target: BookmarkTarget,
  name?: string,
  entryKind: "directory" | "file" = "directory",
): Promise<string> {
  const result = await invoke("bookmarks_add", {
    target,
    name: name ?? null,
    entryKind,
  });
  if (typeof result !== "string") {
    throw new Error("bookmarks_add вернул данные неожиданного формата");
  }
  return result;
}

/** Удаляет закладку по id. Возвращает `true`, если запись была. */
export async function removeBookmark(id: string): Promise<boolean> {
  const result = await invoke("bookmarks_remove", { id });
  return result === true;
}
