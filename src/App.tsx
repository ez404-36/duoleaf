import type { JSX } from "react";
import { AppShell } from "@/components/AppShell";
import { SettingsProvider } from "@/settings/SettingsProvider";
import { ToastProvider } from "@/toast/ToastProvider";

/**
 * Корень приложения: провайдеры настроек (язык/тема) и toast-слоя оборачивают
 * app-shell. SettingsProvider — снаружи, т.к. ToastHost использует `t()`.
 */
export function App(): JSX.Element {
  return (
    <SettingsProvider>
      <ToastProvider>
        <AppShell />
      </ToastProvider>
    </SettingsProvider>
  );
}
