import type { JSX, ReactNode } from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Locale, MessageKey, TranslateParams } from "@/i18n";
import { translate } from "@/i18n";
import type { ViewMode } from "@/lib/viewMode";
import type { KeyCombo, Keymap } from "@/lib/keymap";
import { DEFAULT_KEYMAP } from "@/lib/keymap";
import type { PanelAction } from "@/lib/panelShortcuts";
import { SettingsContext } from "./SettingsContext";
import type { SettingsContextValue } from "./SettingsContext";
import type { ThemePreference } from "./settingsStore";
import {
  loadKeymap,
  loadSettings,
  saveFoldersFirst,
  saveKeymap,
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
  /** Переопределение начальной раскладки горячих клавиш (тесты). */
  readonly initialKeymap?: Keymap;
}

/** Безопасно возвращает `localStorage` (или `undefined` вне браузера). */
function getStorage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

/**
 * Провайдер настроек: держит язык/тему, применяет `data-theme` к `<html>`,
 * персистит изменения в localStorage. Даёт `t()` для локализации через
 * контекст.
 */
export function SettingsProvider({
  children,
  initialLocale,
  initialTheme,
  initialViewMode,
  initialShowHidden,
  initialFoldersFirst,
  initialKeymap,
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

  const [keymap, setKeymapState] = useState<Keymap>(() => {
    if (initialKeymap !== undefined) {
      return initialKeymap;
    }
    return loadKeymap(storage);
  });

  // Применяем тему к корню документа.
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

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

  // Все мутаторы раскладки строят следующее состояние из предыдущего и тут же
  // персистят его целиком (saveKeymap хранит полный map — проще валидация и
  // сброс). Функциональная форма setState исключает гонки при частых заменах.
  const setActionCombos = useCallback(
    (action: PanelAction, combos: readonly KeyCombo[]) => {
      setKeymapState((prev) => {
        const next: Keymap = { ...prev, [action]: combos };
        saveKeymap(storage, next);
        return next;
      });
    },
    [storage],
  );

  const resetActionKeymap = useCallback(
    (action: PanelAction) => {
      setKeymapState((prev) => {
        const next: Keymap = { ...prev, [action]: DEFAULT_KEYMAP[action] };
        saveKeymap(storage, next);
        return next;
      });
    },
    [storage],
  );

  const resetKeymap = useCallback(() => {
    setKeymapState(DEFAULT_KEYMAP);
    saveKeymap(storage, DEFAULT_KEYMAP);
  }, [storage]);

  const t = useCallback(
    (key: MessageKey, params?: TranslateParams) => translate(locale, key, params),
    [locale],
  );

  const value = useMemo<SettingsContextValue>(
    () => ({
      locale,
      theme,
      viewMode,
      showHidden,
      foldersFirst,
      t,
      setLocale,
      setTheme,
      setViewMode,
      setShowHidden,
      setFoldersFirst,
      keymap,
      setActionCombos,
      resetActionKeymap,
      resetKeymap,
    }),
    [
      locale,
      theme,
      viewMode,
      showHidden,
      foldersFirst,
      t,
      setLocale,
      setTheme,
      setViewMode,
      setShowHidden,
      setFoldersFirst,
      keymap,
      setActionCombos,
      resetActionKeymap,
      resetKeymap,
    ],
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}
