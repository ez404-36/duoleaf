import type { JSX } from "react";
import { useCallback, useEffect, useState } from "react";
import type { PanelSource } from "@/types/panel";
import type { ArchiveSource } from "@/services/archive";
import {
  createArchive as defaultCreate,
  extractArchive as defaultExtract,
  isSupportedArchiveName,
} from "@/services/archive";
import { FsError, toFsError } from "@/types/fsError";
import { fsErrorText } from "@/lib/fsErrorText";
import { useSettings } from "@/settings/useSettings";
import styles from "./ArchiveDialog.module.css";

/** Режим диалога: упаковка выбранных записей или распаковка архива. */
export type ArchiveMode =
  | { readonly kind: "create"; readonly sources: readonly ArchiveSource[] }
  | { readonly kind: "extract"; readonly archivePath: string; readonly archiveName: string };

/** Инъекция зависимостей — для тестируемости без Tauri. */
export interface ArchiveDialogDeps {
  readonly create: (
    source: PanelSource,
    dest: string,
    sources: readonly ArchiveSource[],
  ) => Promise<void>;
  readonly extract: (source: PanelSource, src: string, destDir: string) => Promise<void>;
}

const defaultDeps: ArchiveDialogDeps = {
  create: defaultCreate,
  extract: defaultExtract,
};

export interface ArchiveDialogProps {
  /** Источник активной панели (local/remote). */
  readonly source: PanelSource;
  /** Текущая директория панели (куда создавать архив / распаковывать). */
  readonly dir: string;
  /** Режим (создание/распаковка). */
  readonly mode: ArchiveMode;
  /** Успешное завершение (для перезагрузки панели). */
  readonly onDone: () => void;
  /** Закрытие диалога. */
  readonly onClose: () => void;
  /** Переопределение зависимостей (тесты). */
  readonly deps?: ArchiveDialogDeps;
}

/** Соединяет POSIX-путь с именем (локально в диалоге, без внешних зависимостей). */
function join(base: string, name: string): string {
  if (base === "" || base === "/") {
    return `/${name.replace(/^\/+/, "")}`;
  }
  return `${base.replace(/\/+$/, "")}/${name.replace(/^\/+/, "")}`;
}

/**
 * Диалог архивации: создание zip/tar/tar.gz из выделенных записей или
 * распаковка выбранного архива в текущую директорию. Кастомный overlay.
 */
export function ArchiveDialog({
  source,
  dir,
  mode,
  onDone,
  onClose,
  deps = defaultDeps,
}: ArchiveDialogProps): JSX.Element {
  const { t } = useSettings();
  const [archiveName, setArchiveName] = useState(
    mode.kind === "create" ? "archive.zip" : "",
  );
  const [busy, setBusy] = useState(false);
  // Ошибка хранится как `FsError` (код + params), а не как готовая строка:
  // перевод должен следовать смене локали, а не фиксироваться на момент сбоя.
  const [error, setError] = useState<FsError | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const run = useCallback(async () => {
    setError(null);
    setBusy(true);
    try {
      if (mode.kind === "create") {
        if (!isSupportedArchiveName(archiveName)) {
          // Клиентская предпроверка формата отдаёт тот же код, что и backend
          // (`ArchiveError::UnknownFormat`) — одна причина отказа не должна
          // иметь двух разных формулировок в зависимости от того, кто её
          // обнаружил раньше.
          throw new FsError("archiveUnknownFormat", `неподдерживаемый формат: ${archiveName}`, {
            name: archiveName,
          });
        }
        await deps.create(source, join(dir, archiveName), mode.sources);
      } else {
        await deps.extract(source, mode.archivePath, dir);
      }
      onDone();
      onClose();
    } catch (e) {
      setError(toFsError(e));
    } finally {
      setBusy(false);
    }
  }, [deps, source, dir, mode, archiveName, onDone, onClose]);

  return (
    <div className={styles.overlay} role="presentation" onClick={onClose}>
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-label={mode.kind === "create" ? t("archive.createTitle", { count: mode.sources.length }) : t("archive.extractTitle")}
        data-testid="archive-dialog"
        onClick={(e) => e.stopPropagation()}
      >
        {mode.kind === "create" ? (
          <>
            <h2 className={styles.title}>
              {t("archive.createTitle", { count: mode.sources.length })}
            </h2>
            <label className={styles.field}>
              <span className={styles.label}>{t("archive.name")}</span>
              <input
                className={styles.input}
                type="text"
                value={archiveName}
                aria-label={t("archive.name")}
                data-testid="archive-name"
                onChange={(e) => setArchiveName(e.target.value)}
              />
            </label>
            <p className={styles.hint}>{t("archive.formats")}</p>
          </>
        ) : (
          <>
            <h2 className={styles.title}>{t("archive.extractTitle")}</h2>
            <p className={styles.hint} data-testid="archive-extract-name">
              {mode.archiveName} → {dir}
            </p>
          </>
        )}

        {source.kind === "remote" && (
          <p className={styles.warning} data-testid="archive-remote-warning">
            {t("archive.remoteWarning")}
          </p>
        )}

        {error !== null && (
          <p className={styles.error} role="alert">
            {fsErrorText(error, t)}
          </p>
        )}

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.primary}
            disabled={busy}
            onClick={() => void run()}
            data-testid="archive-run"
          >
            {mode.kind === "create" ? t("archive.create") : t("archive.extract")}
          </button>
          <button
            type="button"
            className={styles.button}
            disabled={busy}
            onClick={onClose}
            data-testid="archive-close"
          >
            {t("action.cancel")}
          </button>
        </div>
      </div>
    </div>
  );
}
