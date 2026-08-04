/**
 * Персистентность сессии вкладок панели («Сохранять открытые вкладки после
 * перезапуска», `settings.restoreTabsOnStartup`).
 *
 * Хранилище — `localStorage`, **отдельный ключ на каждую панель**
 * (`duoleaf.session.left` / `duoleaf.session.right`) — левая и правая панель
 * персистятся независимо, тот же принцип, что у `panelColumns` (per source).
 * Один ключ на панель хранит ВЕСЬ список её вкладок (всех источников/хостов
 * сразу — `usePanelTabs` держит один плоский список для всех групп «хост +
 * диск», см. модульную документацию `usePanelTabs`), а не по записи на
 * вкладку/хост.
 *
 * На вкладку сохраняются только `source` (local/remote+alias+user) + `path` +
 * `pinned` — сортировка/фильтр/выделение/история НЕ персистятся (то же самое
 * уже происходит с любой «свежей» вкладкой при обычном перезапуске без этой
 * настройки). Активная вкладка — индекс в сохранённом списке, а не id (id
 * генерируются заново при восстановлении, `usePanelTabs.nextIdRef` не хранит
 * состояние между запусками).
 *
 * Логика чистая (принимает `Storage`) — тестируется без реального браузера.
 */
import type { PanelId, PanelSource } from "@/types/panel";
import { isPanelSource } from "@/types/panel";

/** Одна сохранённая вкладка панели. */
export interface SavedTab {
  readonly source: PanelSource;
  readonly path: string;
  readonly pinned: boolean;
}

/** Сохранённая сессия вкладок одной панели. */
export interface SavedPanelSession {
  readonly tabs: readonly SavedTab[];
  /** Индекс активной вкладки в {@link tabs} (не id — id не персистятся). */
  readonly activeIndex: number;
}

function storageKey(side: PanelId): string {
  return `duoleaf.session.${side}`;
}

function isSavedTab(value: unknown): value is SavedTab {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const v = value as Record<string, unknown>;
  return isPanelSource(v.source) && typeof v.path === "string" && typeof v.pinned === "boolean";
}

/**
 * Разбирает и валидирует сохранённую сессию из произвольного значения.
 * Невалидная форма/пустой список вкладок → `null` (нет сохранённой сессии —
 * вызывающий использует обычный стартовый путь). `activeIndex` вне диапазона
 * — деградирует к `0` (первая вкладка), а не отбрасывает всю сессию.
 */
function parseSession(value: unknown): SavedPanelSession | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const v = value as Record<string, unknown>;
  if (!Array.isArray(v.tabs)) {
    return null;
  }
  const tabs = v.tabs.filter(isSavedTab);
  if (tabs.length === 0) {
    return null;
  }
  const rawIndex = v.activeIndex;
  const activeIndex =
    typeof rawIndex === "number" && Number.isInteger(rawIndex) && rawIndex >= 0 &&
    rawIndex < tabs.length
      ? rawIndex
      : 0;
  return { tabs, activeIndex };
}

/**
 * Читает сохранённую сессию вкладок панели `side`. Отсутствие ключа, битый
 * JSON, недоступное хранилище или невалидная форма — `null` (никогда не
 * бросает).
 */
export function loadPanelSession(
  storage: Storage | undefined,
  side: PanelId,
): SavedPanelSession | null {
  if (storage === undefined) {
    return null;
  }
  let raw: string | null;
  try {
    raw = storage.getItem(storageKey(side));
  } catch {
    return null;
  }
  if (raw === null) {
    return null;
  }
  try {
    return parseSession(JSON.parse(raw));
  } catch {
    return null;
  }
}

/** Сохраняет сессию вкладок панели `side` (тихо игнорирует сбой записи). */
export function savePanelSession(
  storage: Storage | undefined,
  side: PanelId,
  session: SavedPanelSession,
): void {
  if (storage === undefined) {
    return;
  }
  try {
    storage.setItem(storageKey(side), JSON.stringify(session));
  } catch {
    // Запись может быть недоступна (quota/приватный режим) — игнорируем.
  }
}

/** Удаляет сохранённую сессию панели `side` (тихо игнорирует сбой). */
export function clearPanelSession(storage: Storage | undefined, side: PanelId): void {
  if (storage === undefined) {
    return;
  }
  try {
    storage.removeItem(storageKey(side));
  } catch {
    // Недоступное хранилище — игнорируем, как и везде в settingsStore.
  }
}

/** Удаляет сохранённые сессии ОБЕИХ панелей (выключение настройки в UI). */
export function clearAllPanelSessions(storage: Storage | undefined): void {
  clearPanelSession(storage, "left");
  clearPanelSession(storage, "right");
}
