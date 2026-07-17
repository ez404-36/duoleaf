import type { JSX } from "react";
import { useEffect, useMemo, useState } from "react";
import type { DualPanelDeps } from "./DualPanelManager";
import { DualPanelManager } from "./DualPanelManager";
import { makeDefaultPanelDeps } from "./defaultPanelDeps";
import { SettingsDialog } from "./SettingsDialog";
import { Tooltip } from "./Tooltip";
import { homeDir } from "@/services/fs";
import { useSettings } from "@/settings/useSettings";
import { useToast } from "@/toast/useToast";
import styles from "./AppShell.module.css";

export interface AppShellProps {
  /** Инъекция зависимостей панелей (тесты подают фейки). */
  readonly deps?: DualPanelDeps;
  /** Функция получения стартового пути (по умолчанию — домашняя директория). */
  readonly getInitialPath?: () => Promise<string | null>;
}

/**
 * App-shell: заголовок с кнопкой настроек, двухпанельный менеджер, статус-бар.
 * Стартовый путь панелей — домашняя директория пользователя. Текст — через i18n.
 */
export function AppShell({ deps, getInitialPath = homeDir }: AppShellProps): JSX.Element {
  const { t } = useSettings();
  const { show } = useToast();
  const panelDeps = useMemo(() => deps ?? makeDefaultPanelDeps(), [deps]);
  const [initialPath, setInitialPath] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void getInitialPath().then((path) => {
      if (!cancelled) {
        setInitialPath(path ?? "/");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [getInitialPath]);

  return (
    <div className={styles.shell} data-testid="app-shell">
      <header className={styles.header}>
        <span className={styles.brand}>{t("app.name")}</span>
        <Tooltip label={t("settings.open")}>
          <button
            type="button"
            className={styles.settingsButton}
            aria-label={t("settings.open")}
            data-testid="open-settings"
            onClick={() => setSettingsOpen(true)}
          >
            {t("settings.open")}
          </button>
        </Tooltip>
      </header>
      <main className={styles.panels}>
        {initialPath !== null ? (
          <DualPanelManager
            deps={panelDeps}
            initialPath={initialPath}
            onError={(message) => show(message, { variant: "error" })}
          />
        ) : (
          <div className={styles.panelBody}>{t("app.status.initializing")}</div>
        )}
      </main>
      <footer className={styles.statusBar}>{t("app.status.ready")}</footer>
      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
    </div>
  );
}
