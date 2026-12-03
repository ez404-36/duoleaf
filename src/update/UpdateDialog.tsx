import { useEffect, useRef, type JSX } from "react";
import { Dialog } from "@/ui/Dialog";
import { Button } from "@/ui/Button";
import { useSettings } from "@/settings/useSettings";
import { useAppVersion } from "./useAppVersion";
import {
  closeUpdateDialog,
  installUpdate,
  useUpdateStore,
} from "./updateStore";
import { openReleasePage } from "./releases";
import styles from "./UpdateDialog.module.css";

/**
 * Диалог установки найденного обновления. Данные берёт из глобального
 * update-store, поэтому один и тот же найденный релиз доступен и из
 * авто-проверки, и из настроек. До появления обновления компонент не рендерится.
 */
export function UpdateDialog(): JSX.Element | null {
  const { t } = useSettings();
  const { info, isDialogOpen, phase, downloadProgress, error } = useUpdateStore();
  const laterButtonRef = useRef<HTMLButtonElement | null>(null);
  const currentVersion = useAppVersion(isDialogOpen);

  useEffect(() => {
    if (isDialogOpen) {
      laterButtonRef.current?.focus();
    }
  }, [isDialogOpen]);

  if (!isDialogOpen || info === null) {
    return null;
  }

  const busy = phase === "checking" || phase === "downloading" || phase === "installing";
  const progressPercent = Math.round(downloadProgress * 100);
  const installLabel =
    phase === "checking"
      ? t("update.checking")
      : phase === "downloading"
        ? t("update.downloading", { percent: progressPercent })
        : phase === "installing"
          ? t("update.installing")
          : error !== null
            ? t("update.retry")
            : t("update.install");

  return (
    <Dialog
      ariaLabel={t("update.title")}
      title={t("update.title")}
      onClose={closeUpdateDialog}
      testId="update-dialog"
      width="sm"
      footer={
        <>
          <Button
            buttonRef={laterButtonRef}
            disabled={busy}
            onClick={closeUpdateDialog}
            testId="update-later"
          >
            {t("update.later")}
          </Button>
          <Button
            variant="primary"
            disabled={busy}
            onClick={() => void installUpdate()}
            testId="update-install"
          >
            {installLabel}
          </Button>
        </>
      }
    >
      <p className={styles.version} data-testid="update-version">
        {currentVersion === null ? "—" : `v${currentVersion}`} → v{info.version}
      </p>

      {info.body !== "" && (
        <>
          <h3 className={styles.notesTitle}>{t("update.releaseNotes")}</h3>
          <pre className={styles.notes} data-testid="update-notes">{info.body}</pre>
        </>
      )}

      <Button
        variant="ghost"
        size="sm"
        onClick={() => void openReleasePage(info.version)}
        testId="update-open-release"
      >
        {t("update.openReleasePage")}
      </Button>

      {(phase === "downloading" || phase === "installing") && (
        <div className={styles.progress}>
          <div
            aria-hidden="true"
            className={styles.progressBar}
            role="presentation"
          >
            <div className={styles.progressFill} style={{ width: `${progressPercent}%` }} />
          </div>
          <span className={styles.progressLabel} data-testid="update-progress">
            {phase === "installing"
              ? t("update.installing")
              : t("update.downloading", { percent: progressPercent })}
          </span>
        </div>
      )}

      {error !== null && (
        <p className={styles.error} role="alert" data-testid="update-error">
          {t("update.error")}: {error}
        </p>
      )}
    </Dialog>
  );
}
