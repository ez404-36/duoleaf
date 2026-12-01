/**
 * Хранилище пользовательских настроек: язык и тема (Фаза 6, задача 14).
 *
 * Персистентность — `localStorage` (простое и без зависимостей). Логика чистая
 * (принимает `Storage`/`matchMedia` через аргументы, где нужно) — тестируется
 * без React и без реального окружения браузера.
 */
import type { Locale } from "@/i18n";
import { LOCALES } from "@/i18n";
import type { ViewMode } from "@/lib/viewMode";
import { DEFAULT_VIEW_MODE, isViewMode } from "@/lib/viewMode";
import type { Keymap } from "@/lib/keymap";
import { DEFAULT_KEYMAP, parseKeymap } from "@/lib/keymap";
import type { PanelAction } from "@/lib/panelShortcuts";
import { DEFAULT_FBAR_ACTIONS, parseFbarActions } from "@/lib/functionKeyBar";

/** Предпочтение темы. */
export type ThemePreference = "light" | "dark";

/** Пользовательские настройки. */
export interface Settings {
  readonly locale: Locale;
  readonly theme: ThemePreference;
  /** Режим отображения записей ФС — общий для обеих панелей. */
  readonly viewMode: ViewMode;
  /** Показывать ли скрытые файлы/папки (имя начинается с `.`). */
  readonly showHidden: boolean;
  /** Группировать ли папки выше файлов при сортировке. */
  readonly foldersFirst: boolean;
  /** Настраиваемая раскладка горячих клавиш панели. */
  readonly keymap: Keymap;
  /** Показывать ли строку функциональных клавиш (F-bar) внизу менеджера. */
  readonly showFunctionKeyBar: boolean;
  /** Настраиваемый список действий, отображаемых кнопками F-bar. */
  readonly functionKeyBarActions: readonly PanelAction[];
  /**
   * Сохранять ли открытые вкладки панелей (путь/источник/pinned каждой) между
   * перезапусками приложения — см. `settings/sessionStore`. Выключено по
   * умолчанию (opt-in): без явного согласия пользователь не должен получать
   * неожиданные TOFU/парольные промпты remote-хостов сразу при старте.
   */
  readonly restoreTabsOnStartup: boolean;
}

const LOCALE_KEY = "duoleaf.locale";
const THEME_KEY = "duoleaf.theme";
const VIEW_MODE_KEY = "duoleaf.viewMode";
const SHOW_HIDDEN_KEY = "duoleaf.showHidden";
const FOLDERS_FIRST_KEY = "duoleaf.foldersFirst";
const KEYMAP_KEY = "duoleaf.keymap";
const SHOW_FBAR_KEY = "duoleaf.showFunctionKeyBar";
const FBAR_ACTIONS_KEY = "duoleaf.functionKeyBarActions";
const RESTORE_TABS_KEY = "duoleaf.restoreTabsOnStartup";
const LINK_TARGET_KEY = "duoleaf.link.target";
const LINK_TARGET_HISTORY_KEY = "duoleaf.link.targetHistory";
const LINK_SETTINGS_KEY = "duoleaf.link.settings";

/** Вместимость истории целей приёма Duoleaf Link (новые пути — в начале). */
export const DUOLEAF_LINK_TARGET_HISTORY_LIMIT = 10;

/** Сохраняемая конфигурация Duoleaf Link (без секретов — токен только в QR). */
export interface DuoleafLinkSettings {
  /** `null` — ОС выбирает свободный порт. */
  readonly port: number | null;
  /** Запускать канал при старте приложения, если сохранен root. */
  readonly autostart: boolean;
  /** Последняя применённая цель автостарта (абсолютный local-путь). */
  readonly root: string | null;
}

export const DEFAULT_DUOLEAF_LINK_SETTINGS: DuoleafLinkSettings = {
  port: 46000,
  autostart: false,
  root: null,
};

const THEME_VALUES: readonly ThemePreference[] = ["light", "dark"];

/** Валидна ли строка как локаль. */
function isLocale(value: string | null): value is Locale {
  return value !== null && (LOCALES as readonly string[]).includes(value);
}

/** Валидна ли строка как предпочтение темы. */
function isThemePreference(value: string | null): value is ThemePreference {
  return value !== null && (THEME_VALUES as readonly string[]).includes(value);
}

/** Парсит булеву настройку из хранилища (`"true"`/`"false"`), либо `null`. */
function parseBoolean(value: string | null): boolean | null {
  if (value === "true") {
    return true;
  }
  if (value === "false") {
    return false;
  }
  return null;
}

/** Локаль по умолчанию на основе языка браузера (`ru` при русском, иначе `en`). */
export function defaultLocale(navigatorLanguage: string | undefined): Locale {
  return navigatorLanguage?.toLowerCase().startsWith("ru") ? "ru" : "en";
}

/**
 * Читает настройки из хранилища. Некорректные/отсутствующие значения
 * заменяются дефолтами (локаль — по языку браузера, тема — `light`).
 */
export function loadSettings(
  storage: Storage | undefined,
  navigatorLanguage: string | undefined,
): Settings {
  let locale = defaultLocale(navigatorLanguage);
  let theme: ThemePreference = "light";
  let viewMode: ViewMode = DEFAULT_VIEW_MODE;
  let showHidden = false;
  let foldersFirst = true;
  let keymap: Keymap = DEFAULT_KEYMAP;
  let showFunctionKeyBar = true;
  let functionKeyBarActions: readonly PanelAction[] = DEFAULT_FBAR_ACTIONS;
  let restoreTabsOnStartup = false;
  if (storage !== undefined) {
    const storedLocale = safeGet(storage, LOCALE_KEY);
    if (isLocale(storedLocale)) {
      locale = storedLocale;
    }
    const storedTheme = safeGet(storage, THEME_KEY);
    if (isThemePreference(storedTheme)) {
      theme = storedTheme;
    }
    const storedViewMode = safeGet(storage, VIEW_MODE_KEY);
    if (isViewMode(storedViewMode)) {
      viewMode = storedViewMode;
    }
    const storedShowHidden = parseBoolean(safeGet(storage, SHOW_HIDDEN_KEY));
    if (storedShowHidden !== null) {
      showHidden = storedShowHidden;
    }
    const storedFoldersFirst = parseBoolean(safeGet(storage, FOLDERS_FIRST_KEY));
    if (storedFoldersFirst !== null) {
      foldersFirst = storedFoldersFirst;
    }
    keymap = loadKeymap(storage);
    const storedShowFbar = parseBoolean(safeGet(storage, SHOW_FBAR_KEY));
    if (storedShowFbar !== null) {
      showFunctionKeyBar = storedShowFbar;
    }
    functionKeyBarActions = loadFunctionKeyBarActions(storage);
    const storedRestoreTabs = parseBoolean(safeGet(storage, RESTORE_TABS_KEY));
    if (storedRestoreTabs !== null) {
      restoreTabsOnStartup = storedRestoreTabs;
    }
  }
  return {
    locale,
    theme,
    viewMode,
    showHidden,
    foldersFirst,
    keymap,
    showFunctionKeyBar,
    functionKeyBarActions,
    restoreTabsOnStartup,
  };
}

/**
 * Читает раскладку горячих клавиш из хранилища. Битый JSON, отсутствие ключа и
 * некорректная форма деградируют к дефолту через {@link parseKeymap} (валидация
 * на границе + доливка недостающих действий из `DEFAULT_KEYMAP`). Никогда не
 * бросает.
 */
export function loadKeymap(storage: Storage | undefined): Keymap {
  const raw = storage === undefined ? null : safeGet(storage, KEYMAP_KEY);
  if (raw === null) {
    return DEFAULT_KEYMAP;
  }
  try {
    return parseKeymap(JSON.parse(raw));
  } catch {
    // Битый JSON в хранилище — деградируем к дефолту, а не роняем приложение.
    return DEFAULT_KEYMAP;
  }
}

/** Сохраняет раскладку горячих клавиш в хранилище (тихо игнорирует сбой записи). */
export function saveKeymap(storage: Storage | undefined, keymap: Keymap): void {
  safeSet(storage, KEYMAP_KEY, JSON.stringify(keymap));
}

/**
 * Читает список действий F-bar из хранилища. Битый JSON, отсутствие ключа и
 * некорректная форма деградируют к {@link DEFAULT_FBAR_ACTIONS} через
 * {@link parseFbarActions} (валидация на границе). Никогда не бросает.
 */
export function loadFunctionKeyBarActions(storage: Storage | undefined): readonly PanelAction[] {
  const raw = storage === undefined ? null : safeGet(storage, FBAR_ACTIONS_KEY);
  if (raw === null) {
    return DEFAULT_FBAR_ACTIONS;
  }
  try {
    return parseFbarActions(JSON.parse(raw));
  } catch {
    // Битый JSON в хранилище — деградируем к дефолту, а не роняем приложение.
    return DEFAULT_FBAR_ACTIONS;
  }
}

/** Сохраняет список действий F-bar в хранилище (тихо игнорирует сбой записи). */
export function saveFunctionKeyBarActions(
  storage: Storage | undefined,
  actions: readonly PanelAction[],
): void {
  safeSet(storage, FBAR_ACTIONS_KEY, JSON.stringify(actions));
}

/** Сохраняет видимость строки функциональных клавиш (F-bar) (тихо игнорирует сбой записи). */
export function saveShowFunctionKeyBar(storage: Storage | undefined, show: boolean): void {
  safeSet(storage, SHOW_FBAR_KEY, String(show));
}

/** Сохраняет локаль в хранилище (тихо игнорирует сбой записи). */
export function saveLocale(storage: Storage | undefined, locale: Locale): void {
  safeSet(storage, LOCALE_KEY, locale);
}

/** Сохраняет предпочтение темы в хранилище. */
export function saveTheme(storage: Storage | undefined, theme: ThemePreference): void {
  safeSet(storage, THEME_KEY, theme);
}

/** Сохраняет режим отображения в хранилище (тихо игнорирует сбой записи). */
export function saveViewMode(storage: Storage | undefined, viewMode: ViewMode): void {
  safeSet(storage, VIEW_MODE_KEY, viewMode);
}

/** Сохраняет настройку показа скрытых файлов (тихо игнорирует сбой записи). */
export function saveShowHidden(storage: Storage | undefined, showHidden: boolean): void {
  safeSet(storage, SHOW_HIDDEN_KEY, String(showHidden));
}

/** Сохраняет настройку группировки папок выше файлов (тихо игнорирует сбой записи). */
export function saveFoldersFirst(storage: Storage | undefined, foldersFirst: boolean): void {
  safeSet(storage, FOLDERS_FIRST_KEY, String(foldersFirst));
}

/**
 * Сохраняет настройку «Сохранять открытые вкладки после перезапуска» (тихо
 * игнорирует сбой записи). Выключение настройки НЕ стирает уже сохранённые
 * сессии вкладок само по себе — за это отвечает вызывающий код
 * (`SettingsProvider.setRestoreTabsOnStartup`, см. `settings/sessionStore`
 * `clearAllPanelSessions`), чтобы логика хранилища сессий не была размазана
 * по двум модулям.
 */
export function saveRestoreTabsOnStartup(
  storage: Storage | undefined,
  restoreTabsOnStartup: boolean,
): void {
  safeSet(storage, RESTORE_TABS_KEY, String(restoreTabsOnStartup));
}

/**
 * Последняя применённая цель приёма Duoleaf Link (диалог «Устройство»). Пустая
 * строка и прочие не-пути игнорируются при чтении — цель обязана быть
 * абсолютным путём (песочница канала — только локальная директория).
 * Деградация без `localStorage` — как у остальных настроек.
 */

/** Читает последнюю цель Duoleaf Link (`null` — не задана/некорректна). */
export function loadDuoleafLinkTarget(storage: Storage | undefined): string | null {
  if (storage === undefined) {
    return null;
  }
  const raw = safeGet(storage, LINK_TARGET_KEY);
  if (raw === null || raw.length === 0 || !raw.startsWith("/")) {
    return null;
  }
  return raw;
}

/** Сохраняет цель Duoleaf Link (тихо игнорирует сбой записи). */
export function saveDuoleafLinkTarget(storage: Storage | undefined, target: string): void {
  safeSet(storage, LINK_TARGET_KEY, target);
}

/**
 * Валиден ли путь в истории целей Duoleaf Link. История используется только
 * для локальных целей приёма, поэтому храним исключительно абсолютные строки.
 */
function isDuoleafLinkTarget(value: unknown): value is string {
  return typeof value === "string" && value.startsWith("/") && value.length > 0;
}

/**
 * Разбирает сохранённую историю целей. Битый JSON, не-массивы и отдельные
 * не-пути отбрасываются; порядок пользователя сохраняется, дубли удаляются.
 */
function parseDuoleafLinkTargetHistory(value: unknown): readonly string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const targets: string[] = [];
  for (const item of value) {
    if (isDuoleafLinkTarget(item) && !targets.includes(item)) {
      targets.push(item);
    }
  }
  return targets.slice(0, DUOLEAF_LINK_TARGET_HISTORY_LIMIT);
}

/** Читает историю целей Duoleaf Link (новые пути — в начале). */
export function loadDuoleafLinkTargetHistory(storage: Storage | undefined): readonly string[] {
  if (storage === undefined) {
    return [];
  }
  const raw = safeGet(storage, LINK_TARGET_HISTORY_KEY);
  if (raw === null) {
    return [];
  }
  try {
    return parseDuoleafLinkTargetHistory(JSON.parse(raw));
  } catch {
    // Битая история не должна ломать диалог — начинаем с пустого списка.
    return [];
  }
}

/**
 * Добавляет успешно применённую цель в историю (новые пути — в начале) и
 * сохраняет её как последнюю цель. Функция сама читает текущий список, поэтому
 * вызывающему не нужно держать отдельное состояние для персистенции.
 */
export function pushDuoleafLinkTargetHistory(
  storage: Storage | undefined,
  target: string,
): void {
  if (!isDuoleafLinkTarget(target)) {
    return;
  }
  const next = [
    target,
    ...loadDuoleafLinkTargetHistory(storage).filter((item) => item !== target),
  ].slice(0, DUOLEAF_LINK_TARGET_HISTORY_LIMIT);
  saveDuoleafLinkTarget(storage, target);
  safeSet(storage, LINK_TARGET_HISTORY_KEY, JSON.stringify(next));
}

/** Валиден ли порт Duoleaf Link (`null` = авто; фиксированный — 1024–65535). */
function parseDuoleafLinkPort(value: unknown): number | null {
  if (value === null) {
    return null;
  }
  return typeof value === "number" && Number.isInteger(value) && value >= 1024 && value <= 65535
    ? value
    : null;
}

/** Разбирает сохраненную конфигурацию Duoleaf Link, заменяя битые поля. */
function parseDuoleafLinkSettings(value: unknown): DuoleafLinkSettings {
  if (typeof value !== "object" || value === null) {
    return DEFAULT_DUOLEAF_LINK_SETTINGS;
  }
  const v = value as Record<string, unknown>;
  const root =
    typeof v.root === "string" && isDuoleafLinkTarget(v.root) ? v.root : null;
  return {
    port: parseDuoleafLinkPort(v.port),
    autostart: v.autostart === true,
    root,
  };
}

/** Читает конфигурацию Duoleaf Link. */
export function loadDuoleafLinkSettings(storage: Storage | undefined): DuoleafLinkSettings {
  if (storage === undefined) {
    return DEFAULT_DUOLEAF_LINK_SETTINGS;
  }
  const raw = safeGet(storage, LINK_SETTINGS_KEY);
  if (raw === null) {
    return DEFAULT_DUOLEAF_LINK_SETTINGS;
  }
  try {
    return parseDuoleafLinkSettings(JSON.parse(raw));
  } catch {
    return DEFAULT_DUOLEAF_LINK_SETTINGS;
  }
}

/** Сохраняет конфигурацию Duoleaf Link. */
export function saveDuoleafLinkSettings(
  storage: Storage | undefined,
  settings: DuoleafLinkSettings,
): void {
  safeSet(storage, LINK_SETTINGS_KEY, JSON.stringify(parseDuoleafLinkSettings(settings)));
}

function safeGet(storage: Storage, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    // Доступ к localStorage может бросать (приватный режим и т.п.) —
    // деградируем к дефолту, а не роняем приложение.
    return null;
  }
}

function safeSet(storage: Storage | undefined, key: string, value: string): void {
  if (storage === undefined) {
    return;
  }
  try {
    storage.setItem(key, value);
  } catch {
    // Запись может быть недоступна (quota/приватный режим) — игнорируем.
  }
}
