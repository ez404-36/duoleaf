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

/** Предпочтение темы. `system` следует настройке ОС. */
export type ThemePreference = "light" | "dark" | "system";

/** Разрешённая тема, применяемая к `data-theme`. */
export type ResolvedTheme = "light" | "dark";

/** Пользовательские настройки. */
export interface Settings {
  readonly locale: Locale;
  readonly theme: ThemePreference;
  /** Режим отображения записей ФС — общий для обеих панелей. */
  readonly viewMode: ViewMode;
}

const LOCALE_KEY = "duoleaf.locale";
const THEME_KEY = "duoleaf.theme";
const VIEW_MODE_KEY = "duoleaf.viewMode";

const THEME_VALUES: readonly ThemePreference[] = ["light", "dark", "system"];

/** Валидна ли строка как локаль. */
function isLocale(value: string | null): value is Locale {
  return value !== null && (LOCALES as readonly string[]).includes(value);
}

/** Валидна ли строка как предпочтение темы. */
function isThemePreference(value: string | null): value is ThemePreference {
  return value !== null && (THEME_VALUES as readonly string[]).includes(value);
}

/** Локаль по умолчанию на основе языка браузера (`ru` при русском, иначе `en`). */
export function defaultLocale(navigatorLanguage: string | undefined): Locale {
  return navigatorLanguage?.toLowerCase().startsWith("ru") ? "ru" : "en";
}

/**
 * Читает настройки из хранилища. Некорректные/отсутствующие значения
 * заменяются дефолтами (локаль — по языку браузера, тема — `system`).
 */
export function loadSettings(
  storage: Storage | undefined,
  navigatorLanguage: string | undefined,
): Settings {
  let locale = defaultLocale(navigatorLanguage);
  let theme: ThemePreference = "system";
  let viewMode: ViewMode = DEFAULT_VIEW_MODE;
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
  }
  return { locale, theme, viewMode };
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

/**
 * Разрешает предпочтение темы в конкретную тему. Для `system` использует
 * `prefersDark` (обычно из `matchMedia("(prefers-color-scheme: dark)")`).
 */
export function resolveTheme(theme: ThemePreference, prefersDark: boolean): ResolvedTheme {
  if (theme === "system") {
    return prefersDark ? "dark" : "light";
  }
  return theme;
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
