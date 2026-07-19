/**
 * Контекст настроек + локализации (Фаза 6, задача 14).
 *
 * Вынесен в отдельный файл (не компонент), чтобы не нарушать
 * `react-refresh/only-export-components`.
 */
import { createContext } from "react";
import type { Locale, MessageKey, TranslateParams } from "@/i18n";
import type { ViewMode } from "@/lib/viewMode";
import type { ResolvedTheme, ThemePreference } from "./settingsStore";

/** Значение контекста настроек. */
export interface SettingsContextValue {
  /** Текущая локаль интерфейса. */
  readonly locale: Locale;
  /** Предпочтение темы (light/dark/system). */
  readonly theme: ThemePreference;
  /** Разрешённая (применённая) тема. */
  readonly resolvedTheme: ResolvedTheme;
  /** Режим отображения записей ФС — общий для обеих панелей. */
  readonly viewMode: ViewMode;
  /** Переводит ключ в текущей локали с подстановкой параметров. */
  readonly t: (key: MessageKey, params?: TranslateParams) => string;
  /** Меняет и сохраняет локаль. */
  readonly setLocale: (locale: Locale) => void;
  /** Меняет и сохраняет предпочтение темы. */
  readonly setTheme: (theme: ThemePreference) => void;
  /** Меняет и сохраняет режим отображения. */
  readonly setViewMode: (viewMode: ViewMode) => void;
}

export const SettingsContext = createContext<SettingsContextValue | null>(null);
