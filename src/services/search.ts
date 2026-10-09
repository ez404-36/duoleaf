/**
 * Сервис поиска: запускает `search_start`, слушает события стриминга
 * (`search://hit` / `search://done`) и предоставляет отмену (Фаза 5, задача 12).
 */
import { listen } from "@tauri-apps/api/event";
import { invokeCommand } from "./command";
import type { PanelSource } from "@/types/panel";
import type { SearchDoneEvent, SearchHit, SearchQuery } from "@/types/search";
import { isSearchDoneEvent, isSearchHitEvent } from "@/types/search";

let counter = 0;

/** Генерирует уникальный id операции поиска в пределах сессии. */
function makeSearchId(): string {
  counter += 1;
  return `search-${Date.now().toString()}-${counter.toString()}`;
}

/** Колбэки потребителя стрима результатов. */
export interface SearchHandlers {
  /** Батч найденных совпадений. */
  readonly onHits: (hits: readonly SearchHit[]) => void;
  /** Завершение поиска (успех/отмена/лимит). */
  readonly onDone: (done: SearchDoneEvent) => void;
}

/** Управление активным поиском. */
export interface SearchHandle {
  /** Отменяет поиск (backend прекращает обход). */
  readonly cancel: () => Promise<void>;
}

/** Источник панели → спецификация источника поиска для backend. */
function searchSource(source: PanelSource): Record<string, unknown> {
  if (source.kind === "device") {
    throw new Error("поиск в папке телефона не поддерживается");
  }
  if (source.kind === "mtp") {
    throw new Error("поиск в MTP-хранилище пока не поддерживается");
  }
  return source.kind === "local"
    ? { kind: "local" }
    : { kind: "remote", alias: source.alias, trustUnknown: true, user: source.user ?? null };
}

/**
 * Запускает поиск. Подписывается на события до вызова `search_start`, чтобы не
 * потерять ранние батчи; отписывается по завершении. Возвращает handle с
 * отменой. События фильтруются по id операции.
 */
export async function startSearch(
  source: PanelSource,
  query: SearchQuery,
  handlers: SearchHandlers,
): Promise<SearchHandle> {
  const id = makeSearchId();

  const unlistenHit = await listen("search://hit", (event) => {
    const payload = event.payload;
    if (isSearchHitEvent(payload) && payload.id === id) {
      handlers.onHits(payload.hits);
    }
  });

  const unlistenDone = await listen("search://done", (event) => {
    const payload = event.payload;
    if (isSearchDoneEvent(payload) && payload.id === id) {
      unlistenHit();
      unlistenDone();
      handlers.onDone(payload);
    }
  });

  try {
    await invokeCommand("search_start", { id, source: searchSource(source), query });
  } catch (e) {
    unlistenHit();
    unlistenDone();
    // `invokeCommand` уже нормализовал реджект в `FsError` (несёт код и
    // params) — повторная обёртка в `new Error(String(e))` стёрла бы их.
    throw e;
  }

  return {
    cancel: async () => {
      await invokeCommand("search_cancel", { id });
    },
  };
}
