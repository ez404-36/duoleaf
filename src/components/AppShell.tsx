import type { JSX } from "react";
import { useEffect, useMemo, useState } from "react";
import type { DualPanelDeps } from "./DualPanelManager";
import { DualPanelManager } from "./DualPanelManager";
import { makeDefaultPanelDeps } from "./defaultPanelDeps";
import { SettingsDialog } from "./SettingsDialog";
import { homeDir } from "@/services/fs";
import { useSettings } from "@/settings/useSettings";
import { useToast } from "@/toast/useToast";
import { Button } from "@/ui/Button";
import { IconButton } from "@/ui/IconButton";
import { Tooltip } from "@/ui/Tooltip";
import logoUrl from "@/assets/logo.svg?url";
import SettingsIcon from "@/assets/icons/settings.svg?react";
import { HotlistButton } from "./HotlistButton";
import { HistoryButton } from "./HistoryButton";
import { UpdateDialog } from "@/update/UpdateDialog";
import {
  checkForUpdate,
  openUpdateDialog,
  useUpdateStore,
} from "@/update/updateStore";
import styles from "./AppShell.module.css";

export interface AppShellProps {
  /** Инъекция зависимостей панелей (тесты подают фейки). */
  readonly deps?: DualPanelDeps;
  /** Функция получения стартового пути (по умолчанию — домашняя директория). */
  readonly getInitialPath?: () => Promise<string | null>;
}

/**
 * App-shell: заголовок с кнопкой настроек и двухпанельный менеджер. Статус-бар
 * (сводка активной панели) и строка функциональных клавиш живут внутри
 * `DualPanelManager` — там доступно состояние активной панели. Стартовый путь
 * панелей — домашняя директория пользователя. Текст — через i18n.
 */
export function AppShell({ deps, getInitialPath = homeDir }: AppShellProps): JSX.Element {
  const { t } = useSettings();
  const { show } = useToast();
  const panelDeps = useMemo(() => deps ?? makeDefaultPanelDeps(), [deps]);
  const [initialPath, setInitialPath] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [duoleafLinkOpen, setDuoleafLinkOpen] = useState(false);
  const [hotlistDialog, setHotlistDialog] = useState<"favorites" | "history" | null>(null);
  const { info: updateInfo } = useUpdateStore();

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

  // Авто-проверка обновлений — ненавязчивая: результат либо кнопка в шапке,
  // либо ничего. Ошибка сети не превращается в toast и не мешает запуску.
  useEffect(() => {
    const timer = setTimeout(() => void checkForUpdate(), 5_000);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div className={styles.shell} data-testid="app-shell">
      <header className={styles.header}>
        <img src={logoUrl} alt="" className={styles.logo} data-testid="app-logo" />
        <span className={styles.brand}>{t("app.name")}</span>
        <div className={styles.quickAccessButtons}>
          <HotlistButton onClick={() => setHotlistDialog("favorites")} />
          <HistoryButton onClick={() => setHotlistDialog("history")} />
        </div>
        <Button
          variant="secondary"
          size="sm"
          className={styles.linkButton}
          aria-label={t("duoleafLink.open")}
          testId="open-duoleaf-link"
          onClick={() => setDuoleafLinkOpen(true)}
        >
          {t("duoleafLink.open")}
        </Button>
        {updateInfo !== null && (
          <Button
            variant="primary"
            size="sm"
            className={styles.updateButton}
            aria-label={t("update.available")}
            testId="open-update"
            onClick={openUpdateDialog}
          >
            {t("update.available")}
          </Button>
        )}
        <Tooltip label={t("settings.open")}>
          <IconButton
            label={t("settings.open")}
            size="sm"
            className={styles.headerButton}
            testId="open-settings"
            onClick={() => setSettingsOpen(true)}
          >
            <SettingsIcon />
          </IconButton>
        </Tooltip>
      </header>
      <main className={styles.panels}>
        {initialPath !== null ? (
          <DualPanelManager
            deps={panelDeps}
            initialPath={initialPath}
            onError={(message) => show(message, { variant: "error" })}
            notify={(message, variant) => show(message, { variant })}
            duoleafLinkOpen={duoleafLinkOpen}
            onDuoleafLinkClose={() => setDuoleafLinkOpen(false)}
            hotlistOpen={hotlistDialog !== null}
            hotlistKind={hotlistDialog ?? "favorites"}
            onHotlistOpen={setHotlistDialog}
            onHotlistClose={() => setHotlistDialog(null)}
          />
        ) : (
          <div className={styles.panelBody}>{t("app.status.initializing")}</div>
        )}
      </main>
      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
      <UpdateDialog />
    </div>
  );
}
