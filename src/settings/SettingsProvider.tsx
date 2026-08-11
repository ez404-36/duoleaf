import type { JSX, ReactNode } from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Locale, MessageKey, TranslateParams } from "@/i18n";
import { translate } from "@/i18n";
import type { ViewMode } from "@/lib/viewMode";
import type { KeyCombo, Keymap } from "@/lib/keymap";
import { DEFAULT_KEYMAP } from "@/lib/keymap";
import type { PanelAction } from "@/lib/panelShortcuts";
import { DEFAULT_FBAR_ACTIONS, reorderFbarActions, toggleFbarAction } from "@/lib/functionKeyBar";
import { SettingsContext } from "./SettingsContext";
import type { SettingsContextValue } from "./SettingsContext";
import type { ThemePreference } from "./settingsStore";
import {
  loadFunctionKeyBarActions,
  loadKeymap,
  loadSettings,
  saveFoldersFirst,
  saveFunctionKeyBarActions,
  saveKeymap,
  saveLocale,
  saveRestoreTabsOnStartup,
  saveShowFunctionKeyBar,
  saveShowHidden,
  saveTheme,
  saveViewMode,
} from "./settingsStore";
import { clearAllPanelSessions } from "./sessionStore";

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
  /** Переопределение начальной видимости F-bar (тесты). */
  readonly initialShowFunctionKeyBar?: boolean;
  /** Переопределение начального списка действий F-bar (тесты). */
  readonly initialFunctionKeyBarActions?: readonly PanelAction[];
  /** Переопределение начальной настройки сохранения вкладок (тесты). */
  readonly initialRestoreTabsOnStartup?: boolean;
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
  initialShowFunctionKeyBar,
  initialFunctionKeyBarActions,
  initialRestoreTabsOnStartup,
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

  const [showFunctionKeyBar, setShowFunctionKeyBarState] = useState<boolean>(() => {
    if (initialShowFunctionKeyBar !== undefined) {
      return initialShowFunctionKeyBar;
    }
    return loadSettings(storage, globalThis.navigator?.language).showFunctionKeyBar;
  });

  const [functionKeyBarActions, setFunctionKeyBarActionsState] = useState<
    readonly PanelAction[]
  >(() => {
    if (initialFunctionKeyBarActions !== undefined) {
      return initialFunctionKeyBarActions;
    }
    return loadFunctionKeyBarActions(storage);
  });

  const [restoreTabsOnStartup, setRestoreTabsOnStartupState] = useState<boolean>(() => {
    if (initialRestoreTabsOnStartup !== undefined) {
      return initialRestoreTabsOnStartup;
    }
    return loadSettings(storage, globalThis.navigator?.language).restoreTabsOnStartup;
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

  const setShowFunctionKeyBar = useCallback(
    (next: boolean) => {
      setShowFunctionKeyBarState(next);
      saveShowFunctionKeyBar(storage, next);
    },
    [storage],
  );

  const toggleFunctionKeyBarAction = useCallback(
    (action: PanelAction) => {
      setFunctionKeyBarActionsState((prev) => {
        const next = toggleFbarAction(prev, action);
        saveFunctionKeyBarActions(storage, next);
        return next;
      });
    },
    [storage],
  );

  const reorderFunctionKeyBarActions = useCallback(
    (from: number, to: number) => {
      setFunctionKeyBarActionsState((prev) => {
        const next = reorderFbarActions(prev, from, to);
        saveFunctionKeyBarActions(storage, next);
        return next;
      });
    },
    [storage],
  );

  const resetFunctionKeyBarActions = useCallback(() => {
    setFunctionKeyBarActionsState(DEFAULT_FBAR_ACTIONS);
    saveFunctionKeyBarActions(storage, DEFAULT_FBAR_ACTIONS);
  }, [storage]);

  // Выключение немедленно стирает уже сохранённые сессии вкладок ОБЕИХ
  // панелей — нет смысла держать в localStorage данные, пользоваться которыми
  // пользователь только что запретил (та же логика, что «удалить пароль из
  // keychain при отвязке хоста» в других местах проекта).
  const setRestoreTabsOnStartup = useCallback(
    (next: boolean) => {
      setRestoreTabsOnStartupState(next);
      saveRestoreTabsOnStartup(storage, next);
      if (!next) {
        clearAllPanelSessions(storage);
      }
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
      showFunctionKeyBar,
      setShowFunctionKeyBar,
      functionKeyBarActions,
      toggleFunctionKeyBarAction,
      reorderFunctionKeyBarActions,
      resetFunctionKeyBarActions,
      restoreTabsOnStartup,
      setRestoreTabsOnStartup,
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
      showFunctionKeyBar,
      setShowFunctionKeyBar,
      functionKeyBarActions,
      toggleFunctionKeyBarAction,
      reorderFunctionKeyBarActions,
      resetFunctionKeyBarActions,
      restoreTabsOnStartup,
      setRestoreTabsOnStartup,
    ],
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}
