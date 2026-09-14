/**
 * Сервис фонового подсчёта размера директории: запускает `dir_size_start`,
 * слушает события стриминга (`dirSize://progress` / `dirSize://done`) и
 * предоставляет отмену (диалог свойств — фоновый подсчёт размера папки).
 * Паттерн зеркалит `services/search`.
 */
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { PanelSource } from "@/types/panel";
import type { DirSizeDoneEvent, DirSizeProgressEvent } from "@/types/dirSize";
import { isDirSizeDoneEvent, isDirSizeProgressEvent } from "@/types/dirSize";

let counter = 0;

/** Генерирует уникальный id операции подсчёта в пределах сессии. */
function makeDirSizeId(): string {
  counter += 1;
  return `dirsize-${Date.now().toString()}-${counter.toString()}`;
}

/** Колбэки потребителя стрима подсчёта. */
export interface DirSizeHandlers {
  /** Промежуточный прогресс обхода. */
  readonly onProgress: (progress: DirSizeProgressEvent) => void;
  /** Завершение подсчёта (успех/отмена). */
  readonly onDone: (done: DirSizeDoneEvent) => void;
}

/** Управление активным подсчётом размера. */
export interface DirSizeHandle {
  /** Отменяет подсчёт (backend прекращает обход). */
  readonly cancel: () => Promise<void>;
}

/** Источник панели → спецификация источника подсчёта для backend. */
function dirSizeSource(source: PanelSource): Record<string, unknown> {
  if (source.kind === "device") {
    throw new Error("подсчёт размера папки телефона не поддерживается");
  }
  if (source.kind === "mtp") {
    throw new Error("подсчёт размера в MTP-хранилище пока не поддерживается");
  }
  return source.kind === "local"
    ? { kind: "local" }
    : { kind: "remote", alias: source.alias, trustUnknown: true, user: source.user ?? null };
}

/**
 * Запускает фоновый подсчёт размера директории. Подписывается на события до
 * вызова `dir_size_start`, чтобы не потерять ранний прогресс; отписывается по
 * завершении. События фильтруются по id операции.
 */
export async function startDirSize(
  source: PanelSource,
  path: string,
  handlers: DirSizeHandlers,
): Promise<DirSizeHandle> {
  const id = makeDirSizeId();

  const unlistenProgress = await listen("dirSize://progress", (event) => {
    const payload = event.payload;
    if (isDirSizeProgressEvent(payload) && payload.id === id) {
      handlers.onProgress(payload);
    }
  });

  const unlistenDone = await listen("dirSize://done", (event) => {
    const payload = event.payload;
    if (isDirSizeDoneEvent(payload) && payload.id === id) {
      unlistenProgress();
      unlistenDone();
      handlers.onDone(payload);
    }
  });

  try {
    await invoke("dir_size_start", { id, source: dirSizeSource(source), path });
  } catch (e) {
    unlistenProgress();
    unlistenDone();
    throw e instanceof Error ? e : new Error(String(e));
  }

  return {
    cancel: async () => {
      await invoke("dir_size_cancel", { id });
    },
  };
}
