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
import type { ThemePreference } from "@/settings/settingsStore";
import { SettingsProvider } from "@/settings/SettingsProvider";
import { ToastProvider } from "@/toast/ToastProvider";

export interface ProviderOptions {
  readonly locale?: Locale;
  readonly theme?: ThemePreference;
  /** Начальный режим отображения записей (по умолчанию — плоский список). */
  readonly viewMode?: ViewMode;
}

/** Оборачивает `ui` в провайдеры настроек и toast для теста. */
export function renderWithProviders(
  ui: ReactElement,
  options?: ProviderOptions & Omit<RenderOptions, "wrapper">,
): RenderResult {
  const { locale = "ru", theme = "light", viewMode = "list", ...renderOptions } = options ?? {};
  function Wrapper({ children }: { children: ReactNode }): ReactElement {
    return (
      <SettingsProvider initialLocale={locale} initialTheme={theme} initialViewMode={viewMode}>
        <ToastProvider>{children}</ToastProvider>
      </SettingsProvider>
    );
  }
  return render(ui, { wrapper: Wrapper, ...renderOptions });
}
