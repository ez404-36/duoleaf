import type { JSX, ReactNode } from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Locale, MessageKey, TranslateParams } from "@/i18n";
import { translate } from "@/i18n";
import type { ViewMode } from "@/lib/viewMode";
import { SettingsContext } from "./SettingsContext";
import type { SettingsContextValue } from "./SettingsContext";
import type { ThemePreference } from "./settingsStore";
import {
  loadSettings,
  resolveTheme,
  saveFoldersFirst,
  saveLocale,
  saveShowHidden,
  saveTheme,
  saveViewMode,
} from "./settingsStore";

export interface SettingsProviderProps {
  readonly children: ReactNode;
  /** Переопределение начальных настроек (тесты). */
  readonly initialLocale?: Locale;
  /** Переопределение начальной темы (тесты). */
  readonly initialTheme?: ThemePreference;
  /** Переопределение начального режима отображения (тесты). */
  readonly initialViewMode?: ViewMode;
  /** Переопределение начального показа скрытых файлов (тесты). */
  readonly initialShowHidden?: boolean;
  /** Переопределение начальной группировки папок выше файлов (тесты). */
  readonly initialFoldersFirst?: boolean;
}

/** Безопасно возвращает `localStorage` (или `undefined` вне браузера). */
function getStorage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

/** Медиа-запрос тёмной системной темы (или `null`, если недоступен). */
function darkMediaQuery(): MediaQueryList | null {
  if (typeof globalThis.matchMedia !== "function") {
    return null;
  }
  return globalThis.matchMedia("(prefers-color-scheme: dark)");
}

/**
 * Провайдер настроек: держит язык/тему, применяет `data-theme` к `<html>`,
 * подписывается на системную тему при `system`, персистит изменения в
 * localStorage. Даёт `t()` для локализации через контекст.
 */
export function SettingsProvider({
  children,
  initialLocale,
  initialTheme,
  initialViewMode,
  initialShowHidden,
  initialFoldersFirst,
}: SettingsProviderProps): JSX.Element {
  const storage = getStorage();

  const [locale, setLocaleState] = useState<Locale>(() => {
    if (initialLocale !== undefined) {
      return initialLocale;
    }
    return loadSettings(storage, globalThis.navigator?.language).locale;
  });

  const [theme, setThemeState] = useState<ThemePreference>(() => {
    if (initialTheme !== undefined) {
      return initialTheme;
    }
    return loadSettings(storage, globalThis.navigator?.language).theme;
  });

  const [viewMode, setViewModeState] = useState<ViewMode>(() => {
    if (initialViewMode !== undefined) {
      return initialViewMode;
    }
    return loadSettings(storage, globalThis.navigator?.language).viewMode;
  });

  const [showHidden, setShowHiddenState] = useState<boolean>(() => {
    if (initialShowHidden !== undefined) {
      return initialShowHidden;
    }
    return loadSettings(storage, globalThis.navigator?.language).showHidden;
  });

  const [foldersFirst, setFoldersFirstState] = useState<boolean>(() => {
    if (initialFoldersFirst !== undefined) {
      return initialFoldersFirst;
    }
    return loadSettings(storage, globalThis.navigator?.language).foldersFirst;
  });

  const [prefersDark, setPrefersDark] = useState<boolean>(
    () => darkMediaQuery()?.matches ?? false,
  );

  // Подписка на системную тему — актуально при theme === "system".
  useEffect(() => {
    const mq = darkMediaQuery();
    if (mq === null) {
      return;
    }
    const onChange = (e: MediaQueryListEvent): void => setPrefersDark(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const resolvedTheme = useMemo(
    () => resolveTheme(theme, prefersDark),
    [theme, prefersDark],
  );

  // Применяем разрешённую тему к корню документа.
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", resolvedTheme);
  }, [resolvedTheme]);

  // Отражаем язык в атрибуте <html lang> для доступности.
  useEffect(() => {
    document.documentElement.setAttribute("lang", locale);
  }, [locale]);

  const setLocale = useCallback(
    (next: Locale) => {
      setLocaleState(next);
      saveLocale(storage, next);
    },
    [storage],
  );

  const setTheme = useCallback(
    (next: ThemePreference) => {
      setThemeState(next);
      saveTheme(storage, next);
    },
    [storage],
  );

  const setViewMode = useCallback(
    (next: ViewMode) => {
      setViewModeState(next);
      saveViewMode(storage, next);
    },
    [storage],
  );

  const setShowHidden = useCallback(
    (next: boolean) => {
      setShowHiddenState(next);
      saveShowHidden(storage, next);
    },
    [storage],
  );

  const setFoldersFirst = useCallback(
    (next: boolean) => {
      setFoldersFirstState(next);
      saveFoldersFirst(storage, next);
    },
    [storage],
  );

  const t = useCallback(
    (key: MessageKey, params?: TranslateParams) => translate(locale, key, params),
    [locale],
  );

  const value = useMemo<SettingsContextValue>(
    () => ({
      locale,
      theme,
      resolvedTheme,
      viewMode,
      showHidden,
      foldersFirst,
      t,
      setLocale,
      setTheme,
      setViewMode,
      setShowHidden,
      setFoldersFirst,
    }),
    [
      locale,
      theme,
      resolvedTheme,
      viewMode,
      showHidden,
      foldersFirst,
      t,
      setLocale,
      setTheme,
      setViewMode,
      setShowHidden,
      setFoldersFirst,
    ],
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}
