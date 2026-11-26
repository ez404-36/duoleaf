import type { JSX } from "react";
import { useEffect } from "react";
import { AppShell } from "@/components/AppShell";
import { SettingsProvider } from "@/settings/SettingsProvider";
import { ToastProvider } from "@/toast/ToastProvider";

/**
 * Корень приложения: провайдеры настроек (язык/тема) и toast-слоя оборачивают
 * app-shell. SettingsProvider — снаружи, т.к. ToastHost использует `t()`.
 */
export function App(): JSX.Element {
  useEffect(() => {
    // Системное меню WebView (Back/Forward/Reload) запрещено UI-конвенциями.
    // Подавляем его на уровне приложения: ПКМ по фону или необработанной
    // области не должен превращаться в браузерное меню навигации. Кастомные
    // `ContextMenu` продолжают открываться собственными обработчиками.
    const suppressSystemContextMenu = (event: MouseEvent): void => {
      event.preventDefault();
    };

    document.addEventListener("contextmenu", suppressSystemContextMenu);
    return () => {
      document.removeEventListener("contextmenu", suppressSystemContextMenu);
    };
  }, []);

  return (
    <SettingsProvider>
      <ToastProvider>
        <AppShell />
      </ToastProvider>
    </SettingsProvider>
  );
}
