/**
 * Хранилище автообновления Duoleaf.
 *
 * Хранит обновление, полученное из Tauri updater, отдельно от React-дерева:
 * и авто-проверка в app-shell, и ручная проверка в настройках работают с одним
 * и тем же pending-объектом. Подписка сделана через `useSyncExternalStore`,
 * чтобы не добавлять отдельную зависимость state-менеджера ради одной фичи.
 */
import { useSyncExternalStore } from "react";
import { check, type DownloadEvent, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";

/** Метаданные найденного обновления, безопасные для отображения в UI. */
export interface UpdateInfo {
  readonly version: string;
  readonly body: string;
  readonly date: string | null;
}

export type UpdatePhase = "idle" | "checking" | "downloading" | "installing";

export type UpdateCheckResult =
  | { status: "available" }
  | { status: "up-to-date" }
  | { status: "error"; message: string }
  | { status: "busy" };

export interface UpdateState {
  readonly info: UpdateInfo | null;
  readonly phase: UpdatePhase;
  /** Нормализованный прогресс загрузки: 0…1. */
  readonly downloadProgress: number;
  readonly error: string | null;
  readonly isDialogOpen: boolean;
}

interface Store {
  state: UpdateState;
  pendingUpdate: Update | null;
  listeners: Set<() => void>;
}

const store: Store = {
  state: {
    info: null,
    phase: "idle",
    downloadProgress: 0,
    error: null,
    isDialogOpen: false,
  },
  pendingUpdate: null,
  listeners: new Set(),
};

function setState(patch: Partial<UpdateState>): void {
  store.state = { ...store.state, ...patch };
  for (const listener of store.listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  store.listeners.add(listener);
  return () => {
    store.listeners.delete(listener);
  };
}

function getState(): UpdateState {
  return store.state;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function saveUpdate(update: Update, additionalState: Partial<UpdateState> = {}): void {
  store.pendingUpdate = update;
  setState({
    info: {
      version: update.version,
      body: update.body ?? "",
      date: update.date ?? null,
    },
    error: null,
    ...additionalState,
  });
}

/** Проверяет наличие обновления. Повторный вызов во время активной фазы запрещён. */
export async function checkForUpdate(): Promise<UpdateCheckResult> {
  if (store.state.phase !== "idle") {
    return { status: "busy" };
  }

  setState({ phase: "checking", error: null });
  try {
    const update = await check();
    if (update === null) {
      store.pendingUpdate = null;
      setState({ info: null, phase: "idle" });
      return { status: "up-to-date" };
    }
    saveUpdate(update, { phase: "idle" });
    return { status: "available" };
  } catch (error: unknown) {
    const message = errorText(error);
    const releaseMissing = message.includes("Could not fetch a valid release");
    store.pendingUpdate = null;
    setState({
      phase: "idle",
      info: null,
      error: releaseMissing ? null : message,
    });
    return releaseMissing ? { status: "up-to-date" } : { status: "error", message };
  }
}

/** Скачивает найденное обновление и перезапускает приложение. */
export async function installUpdate(): Promise<void> {
  const { phase } = store.state;
  if (phase === "downloading" || phase === "installing") {
    return;
  }

  // Хэндл Update одноразовый: после ошибки или смены релиза нужна свежая
  // проверка, иначе можно попытаться установить уже невалидный ресурс.
  if (store.pendingUpdate === null || store.state.error !== null) {
    setState({ phase: "checking", downloadProgress: 0, error: null });
    try {
      const update = await check();
      if (update === null) {
        store.pendingUpdate = null;
        setState({ phase: "idle", info: null, error: null });
        return;
      }
      saveUpdate(update, { phase: "idle" });
    } catch (error: unknown) {
      setState({ phase: "idle", error: errorText(error) });
      return;
    }
  }

  const update = store.pendingUpdate;
  if (update === null) {
    return;
  }

  setState({ phase: "downloading", downloadProgress: 0, error: null });
  try {
    let contentLength = 0;
    let downloaded = 0;
    await update.downloadAndInstall((progress: DownloadEvent) => {
      if (progress.event === "Started") {
        contentLength = progress.data.contentLength ?? 0;
        return;
      }
      if (progress.event === "Progress") {
        downloaded += progress.data.chunkLength;
        if (contentLength > 0) {
          setState({ downloadProgress: Math.min(downloaded / contentLength, 1) });
        }
      }
    });
    setState({ phase: "installing" });
    await relaunch();
  } catch (error: unknown) {
    // Update остаётся явно невалидным после неудачи: следующая установка
    // сначала выполнит повторную проверку.
    store.pendingUpdate = null;
    setState({ phase: "idle", error: errorText(error) });
  }
}

export function openUpdateDialog(): void {
  setState({ isDialogOpen: true });
}

export function closeUpdateDialog(): void {
  setState({ isDialogOpen: false });
}

/** React-хук над беззависимостным store автообновления. */
export function useUpdateStore(): UpdateState {
  return useSyncExternalStore(subscribe, getState, getState);
}

/** Сбрасывает store между тестами; в production UI не используется. */
export function resetUpdateStore(): void {
  store.pendingUpdate = null;
  setState({
    info: null,
    phase: "idle",
    downloadProgress: 0,
    error: null,
    isDialogOpen: false,
  });
}
