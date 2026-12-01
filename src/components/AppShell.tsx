import type { JSX } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { DuoleafLinkStatus } from "@/types/duoleafLink";
import {
  fetchDuoleafLinkStatus,
  listenDuoleafLinkEvents,
  startDuoleafLink,
  stopDuoleafLink,
} from "@/services/duoleafLink";
import { loadDuoleafLinkSettings } from "@/settings/settingsStore";
import { ToggleSwitch } from "@/ui/ToggleSwitch";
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
  const [duoleafStatus, setDuoleafStatus] = useState<DuoleafLinkStatus | null>(null);
  const [duoleafStatusReady, setDuoleafStatusReady] = useState(false);
  const [duoleafBusy, setDuoleafBusy] = useState(false);
  const duoleafTargetRef = useRef<string>("/");
  const duoleafAutostartRef = useRef(false);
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

  // Header-переключатель должен отражать канал, запущенный ранее или из
  // диалога. Отдельный status-запрос + event-sync без тостов: их показывает
  // диалог, а заголовку нужна только running-карта статуса.
  useEffect(() => {
    let cancelled = false;
    void fetchDuoleafLinkStatus()
      .then((status) => {
        if (!cancelled) {
          setDuoleafStatus(status);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) {
          setDuoleafStatusReady(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let disposed = false;
    void listenDuoleafLinkEvents((event) => {
      if (event.kind !== "stopped") {
        return;
      }
      setDuoleafStatus((prev) =>
        prev === null
          ? prev
          : { ...prev, running: false, port: null, endpoints: [], root: null, tvPairingCode: null },
      );
    })
      .then((off) => {
        if (disposed) {
          off();
        } else {
          unlisten = off;
        }
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const toggleDuoleafLink = async (): Promise<void> => {
    setDuoleafBusy(true);
    try {
      if (duoleafStatus?.running) {
        await stopDuoleafLink();
        setDuoleafStatus(await fetchDuoleafLinkStatus());
        return;
      }
      const settings = loadDuoleafLinkSettings(globalThis.localStorage);
      const root = settings.root ?? duoleafTargetRef.current ?? "/";
      const status = await startDuoleafLink(root, settings.port ?? undefined);
      setDuoleafStatus(status);
    } catch (error) {
      show(error instanceof Error ? error.message : String(error), { variant: "error" });
    } finally {
      setDuoleafBusy(false);
    }
  };

  // Autostart как в proc_mix: конфигурация персистится, но запуск происходит
  // после того, как frontend и стартовый путь панелей готовы.
  useEffect(() => {
    if (
      initialPath === null ||
      !duoleafStatusReady ||
      duoleafAutostartRef.current ||
      duoleafStatus?.running ||
      duoleafBusy
    ) {
      return;
    }
    const settings = loadDuoleafLinkSettings(globalThis.localStorage);
    if (!settings.autostart) {
      return;
    }
    duoleafAutostartRef.current = true;
    const root = settings.root ?? duoleafTargetRef.current ?? initialPath;
    void startDuoleafLink(root, settings.port ?? undefined)
      .then(setDuoleafStatus)
      .catch((error) => {
        show(error instanceof Error ? error.message : String(error), { variant: "error" });
      })
  }, [duoleafBusy, duoleafStatus, duoleafStatusReady, initialPath, show]);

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
        <div className={styles.linkControl}>
          <div
            role="button"
            tabIndex={0}
            className={`${styles.linkIndicator} ${duoleafStatus?.running ? styles.linkIndicatorRunning : ""}`}
            data-testid="open-duoleaf-link"
            onClick={() => setDuoleafLinkOpen(true)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                setDuoleafLinkOpen(true);
              }
            }}
          >
            {t("duoleafLink.open")}
          </div>
          <span
            className={`${styles.linkToggle} ${duoleafStatus?.running ? styles.linkToggleRunning : ""}`}
          >
            <ToggleSwitch
              checked={duoleafStatus?.running ?? false}
              onChange={() => void toggleDuoleafLink()}
              disabled={duoleafBusy || !duoleafStatusReady}
              testId="duoleaf-link-toggle"
              label={duoleafStatus?.running ? t("duoleafLink.stop") : t("duoleafLink.start")}
              hideLabel
            />
          </span>
        </div>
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
            duoleafLinkTargetRef={duoleafTargetRef}
            onDuoleafLinkStatusChanged={setDuoleafStatus}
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
