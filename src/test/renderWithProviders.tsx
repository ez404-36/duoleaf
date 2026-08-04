/**
 * Тестовый рендер с провайдерами настроек и toast-слоя.
 *
 * Используется компонентными тестами, которые зависят от `useSettings`/
 * `useToast`. По умолчанию локаль — `ru` (совпадает с ассертами на русский
 * текст в существующих тестах), тема — `light` (детерминированно).
 */
import type { ReactElement, ReactNode } from "react";
import { render } from "@testing-library/react";
import type { RenderOptions, RenderResult } from "@testing-library/react";
import type { Locale } from "@/i18n";
import type { ViewMode } from "@/lib/viewMode";
import type { Keymap } from "@/lib/keymap";
import type { PanelAction } from "@/lib/panelShortcuts";
import type { ThemePreference } from "@/settings/settingsStore";
import { SettingsProvider } from "@/settings/SettingsProvider";
import { ToastProvider } from "@/toast/ToastProvider";

export interface ProviderOptions {
  readonly locale?: Locale;
  readonly theme?: ThemePreference;
  /** Начальный режим отображения записей (по умолчанию — плоский список). */
  readonly viewMode?: ViewMode;
  /** Начальный показ скрытых файлов (по умолчанию — выключен). */
  readonly showHidden?: boolean;
  /** Начальная группировка папок выше файлов (по умолчанию — включена). */
  readonly foldersFirst?: boolean;
  /** Начальная раскладка горячих клавиш (по умолчанию — дефолтная). */
  readonly keymap?: Keymap;
  /** Начальная видимость F-bar (по умолчанию — включена). */
  readonly showFunctionKeyBar?: boolean;
  /** Начальный список действий F-bar (по умолчанию — дефолтный). */
  readonly functionKeyBarActions?: readonly PanelAction[];
  /** Начальная настройка сохранения вкладок после перезапуска (по умолчанию — выключена). */
  readonly restoreTabsOnStartup?: boolean;
}

/** Оборачивает `ui` в провайдеры настроек и toast для теста. */
export function renderWithProviders(
  ui: ReactElement,
  options?: ProviderOptions & Omit<RenderOptions, "wrapper">,
): RenderResult {
  const {
    locale = "ru",
    theme = "light",
    viewMode = "list",
    showHidden = false,
    foldersFirst = true,
    keymap,
    showFunctionKeyBar,
    functionKeyBarActions,
    restoreTabsOnStartup,
    ...renderOptions
  } = options ?? {};
  function Wrapper({ children }: { children: ReactNode }): ReactElement {
    return (
      <SettingsProvider
        initialLocale={locale}
        initialTheme={theme}
        initialViewMode={viewMode}
        initialShowHidden={showHidden}
        initialFoldersFirst={foldersFirst}
        {...(keymap !== undefined ? { initialKeymap: keymap } : {})}
        {...(showFunctionKeyBar !== undefined
          ? { initialShowFunctionKeyBar: showFunctionKeyBar }
          : {})}
        {...(functionKeyBarActions !== undefined
          ? { initialFunctionKeyBarActions: functionKeyBarActions }
          : {})}
        {...(restoreTabsOnStartup !== undefined
          ? { initialRestoreTabsOnStartup: restoreTabsOnStartup }
          : {})}
      >
        <ToastProvider>{children}</ToastProvider>
      </SettingsProvider>
    );
  }
  return render(ui, { wrapper: Wrapper, ...renderOptions });
}
