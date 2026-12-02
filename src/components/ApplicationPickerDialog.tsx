import type { JSX } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSettings } from "@/settings/useSettings";
import {
  listSystemApplications,
  openPathWithApplication,
  type SystemApplication,
} from "@/services/applications";
import { Button } from "@/ui/Button";
import { Dialog } from "@/ui/Dialog";
import { TextField } from "@/ui/TextField";
import OtherIcon from "@/assets/icons/other.svg?react";
import styles from "./ApplicationPickerDialog.module.css";

/** Инъекция сервисов реестра приложений (тесты и DI). */
export interface ApplicationPickerDeps {
  readonly list: () => Promise<SystemApplication[]>;
  readonly open: (path: string, applicationId: string) => Promise<void>;
}

const defaultDeps: ApplicationPickerDeps = {
  list: listSystemApplications,
  open: openPathWithApplication,
};

export interface ApplicationPickerDialogProps {
  /** Путь, который будет передан выбранному приложению. */
  readonly targetPath: string;
  /** Имя цели в заголовке: пользователь видит, что именно открывает. */
  readonly targetName: string;
  /** Сообщение об ошибке запуска показывается владелец диалога. */
  readonly onError: (error: unknown) => void;
  readonly onClose: () => void;
  readonly deps?: ApplicationPickerDeps;
}

type LoadState = "loading" | "loaded" | "error";

/**
 * Модальный выбор приложения с фильтром по названию. Список всегда читается
 * заново при открытии: freshly installed/uninstalled приложения не требуют
 * перезапуска Duoleaf.
 */
export function ApplicationPickerDialog({
  targetPath,
  targetName,
  onError,
  onClose,
  deps = defaultDeps,
}: ApplicationPickerDialogProps): JSX.Element {
  const { t } = useSettings();
  const [applications, setApplications] = useState<SystemApplication[]>([]);
  const [status, setStatus] = useState<LoadState>("loading");
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    deps
      .list()
      .then((items) => {
        if (cancelled) {
          return;
        }
        setApplications(items);
        setStatus("loaded");
      })
      .catch(() => {
        if (cancelled) {
          return;
        }
        setApplications([]);
        setStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, [deps]);

  const visibleApplications = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    if (normalizedQuery === "") {
      return applications;
    }
    return applications.filter((application) =>
      application.name.toLowerCase().includes(normalizedQuery),
    );
  }, [applications, query]);

  const select = useCallback(
    (application: SystemApplication) => {
      // Диалог закрываем сразу: пользовательский выбор уже сделан, а возможная
      // ошибка запуска приходит через общий toast-слой владельца.
      onClose();
      deps.open(targetPath, application.id).catch(onError);
    },
    [deps, onClose, onError, targetPath],
  );

  return (
    <Dialog
      ariaLabel={t("applicationPicker.ariaLabel")}
      title={t("applicationPicker.title", { name: targetName })}
      width="md"
      testId="application-picker-dialog"
      showCloseButton
      closeButtonLabel={t("viewer.close")}
      onClose={onClose}
      initialFocusRef={searchRef}
      footer={
        <Button variant="secondary" testId="application-picker-cancel" onClick={onClose}>
          {t("viewer.close")}
        </Button>
      }
    >
      <div className={styles.body}>
        <TextField
          label={t("applicationPicker.searchLabel")}
          placeholder={t("applicationPicker.searchPlaceholder")}
          value={query}
          inputRef={searchRef}
          inputTestId="application-picker-search"
          testId="application-picker-search-field"
          onChange={(event) => setQuery(event.target.value)}
        />

        <div className={styles.list} role="listbox" aria-label={t("applicationPicker.listLabel")}>
          {status === "loading" && (
            <p className={styles.notice} data-testid="application-picker-loading">
              {t("viewer.loading")}
            </p>
          )}
          {status === "error" && (
            <p className={`${styles.notice} ${styles.error}`} data-testid="application-picker-error">
              {t("applicationPicker.loadError")}
            </p>
          )}
          {status === "loaded" && visibleApplications.length === 0 && (
            <p className={styles.notice} data-testid="application-picker-empty">
              {t("applicationPicker.empty")}
            </p>
          )}
          {status === "loaded" &&
            visibleApplications.map((application) => (
              <button
                key={application.id}
                type="button"
                role="option"
                aria-selected={false}
                className={styles.item}
                data-testid={`application-picker-item-${application.id}`}
                onClick={() => select(application)}
              >
                <span className={styles.itemIcon} aria-hidden="true">
                  {application.icon ? (
                    <img
                      className={styles.systemIcon}
                      src={application.icon}
                      alt=""
                      decoding="async"
                      loading="lazy"
                      data-testid={`application-picker-icon-${application.id}`}
                    />
                  ) : (
                    <span
                      className={styles.fallbackIcon}
                      data-testid={`application-picker-fallback-${application.id}`}
                    >
                      <OtherIcon />
                    </span>
                  )}
                </span>
                {application.name}
              </button>
            ))}
        </div>
      </div>
    </Dialog>
  );
}
