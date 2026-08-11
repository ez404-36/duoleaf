/**
 * Контекст настроек + локализации (Фаза 6, задача 14).
 *
 * Вынесен в отдельный файл (не компонент), чтобы не нарушать
 * `react-refresh/only-export-components`.
 */
import { createContext } from "react";
import type { Locale, MessageKey, TranslateParams } from "@/i18n";
import type { ViewMode } from "@/lib/viewMode";
import type { KeyCombo, Keymap } from "@/lib/keymap";
import type { PanelAction } from "@/lib/panelShortcuts";
import type { ThemePreference } from "./settingsStore";

/** Значение контекста настроек. */
export interface SettingsContextValue {
  /** Текущая локаль интерфейса. */
  readonly locale: Locale;
  /** Текущая тема (light/dark). */
  readonly theme: ThemePreference;
  /** Режим отображения записей ФС — общий для обеих панелей. */
  readonly viewMode: ViewMode;
  /** Показывать ли скрытые файлы/папки (имя начинается с `.`). */
  readonly showHidden: boolean;
  /** Группировать ли папки выше файлов при сортировке. */
  readonly foldersFirst: boolean;
  /** Переводит ключ в текущей локали с подстановкой параметров. */
  readonly t: (key: MessageKey, params?: TranslateParams) => string;
  /** Меняет и сохраняет локаль. */
  readonly setLocale: (locale: Locale) => void;
  /** Меняет и сохраняет предпочтение темы. */
  readonly setTheme: (theme: ThemePreference) => void;
  /** Меняет и сохраняет режим отображения. */
  readonly setViewMode: (viewMode: ViewMode) => void;
  /** Меняет и сохраняет настройку показа скрытых файлов. */
  readonly setShowHidden: (showHidden: boolean) => void;
  /** Меняет и сохраняет настройку группировки папок выше файлов. */
  readonly setFoldersFirst: (foldersFirst: boolean) => void;
  /** Настраиваемая раскладка горячих клавиш панели. */
  readonly keymap: Keymap;
  /** Заменяет и сохраняет список комбинаций конкретного действия. */
  readonly setActionCombos: (action: PanelAction, combos: readonly KeyCombo[]) => void;
  /** Сбрасывает комбинации одного действия к дефолту (построчный сброс). */
  readonly resetActionKeymap: (action: PanelAction) => void;
  /** Сбрасывает всю раскладку горячих клавиш к дефолту (глобальный сброс). */
  readonly resetKeymap: () => void;
  /** Показывать ли строку функциональных клавиш (F-bar) внизу менеджера. */
  readonly showFunctionKeyBar: boolean;
  /** Меняет и сохраняет видимость F-bar. */
  readonly setShowFunctionKeyBar: (show: boolean) => void;
  /**
   * Настраиваемый список действий, отображаемых кнопками F-bar. Порядок
   * массива = порядок кнопок в панели (настраивается пользователем).
   */
  readonly functionKeyBarActions: readonly PanelAction[];
  /**
   * Переключает действие в списке F-bar (добавляет/убирает), уважая лимиты.
   * Добавленное действие приписывается в конец, порядок остальных сохраняется.
   */
  readonly toggleFunctionKeyBarAction: (action: PanelAction) => void;
  /** Переставляет действие F-bar с позиции `from` на позицию `to`. */
  readonly reorderFunctionKeyBarActions: (from: number, to: number) => void;
  /** Сбрасывает список действий F-bar к дефолту (набор и порядок). */
  readonly resetFunctionKeyBarActions: () => void;
  /**
   * Сохранять ли открытые вкладки панелей между перезапусками (см.
   * `settings/sessionStore`). Выключено по умолчанию (opt-in).
   */
  readonly restoreTabsOnStartup: boolean;
  /**
   * Меняет и сохраняет настройку. Выключение немедленно стирает уже
   * сохранённые сессии вкладок ОБЕИХ панелей (нет смысла держать в
   * `localStorage` данные, которыми пользователь только что запретил
   * пользоваться).
   */
  readonly setRestoreTabsOnStartup: (value: boolean) => void;
}

export const SettingsContext = createContext<SettingsContextValue | null>(null);
