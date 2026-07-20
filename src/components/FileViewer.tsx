import type { JSX } from "react";
import { useEffect } from "react";
import type { ViewContent } from "@/types/fsView";
import { useSettings } from "@/settings/useSettings";
import type { MessageKey, TranslateParams } from "@/i18n";
import styles from "./FileViewer.module.css";

/** Тип функции перевода из контекста настроек (см. `SettingsContextValue.t`). */
type Translate = (key: MessageKey, params?: TranslateParams) => string;

export interface FileViewerProps {
  /** Имя открытого файла (в заголовке). */
  readonly name: string;
  /** Содержимое или `null`, пока грузится. */
  readonly content: ViewContent | null;
  /** Ошибка загрузки, если есть. */
  readonly error?: string | null;
  /** Закрытие просмотрщика. */
  readonly onClose: () => void;
  /**
   * Переключение в режим редактирования (F3 → F4). Необязателен: кнопка
   * «Редактировать» показывается только когда колбэк задан (менеджер передаёт
   * его лишь для редактируемого файла — текст + local-источник).
   */
  readonly onEdit?: () => void;
}

/**
 * Просмотрщик F3 (read-only): текст, изображения, hex-превью бинарных,
 * уведомление о превышении лимита. Кастомный overlay (не нативный `<dialog>`).
 * Для редактируемых файлов (текст + local) показывает кнопку «Редактировать» —
 * переключение в {@link FileEditor} на том же файле (`onEdit`).
 */
export function FileViewer({
  name,
  content,
  error,
  onClose,
  onEdit,
}: FileViewerProps): JSX.Element {
  const { t } = useSettings();
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className={styles.overlay} role="presentation" onClick={onClose}>
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-label={t("viewer.title", { name })}
        data-testid="file-viewer"
        onClick={(e) => e.stopPropagation()}
      >
        <header className={styles.header}>
          <span className={styles.name}>{name}</span>
          <div className={styles.actions}>
            {onEdit !== undefined && (
              <button
                type="button"
                className={styles.edit}
                data-testid="viewer-edit"
                onClick={onEdit}
              >
                {t("viewer.edit")}
              </button>
            )}
            <button
              type="button"
              className={styles.close}
              data-testid="viewer-close"
              onClick={onClose}
            >
              {t("viewer.close")}
            </button>
          </div>
        </header>
        <div className={styles.body}>{renderBody(content, error ?? null, t)}</div>
      </div>
    </div>
  );
}

function renderBody(
  content: ViewContent | null,
  error: string | null,
  t: Translate,
): JSX.Element {
  if (error !== null) {
    return (
      <div className={styles.notice} role="alert">
        {error}
      </div>
    );
  }
  if (content === null) {
    return <div className={styles.loading}>{t("viewer.loading")}</div>;
  }
  switch (content.kind) {
    case "text":
      return (
        <pre className={styles.text} data-testid="viewer-text">
          {content.text}
        </pre>
      );
    case "image":
      return (
        <img
          className={styles.image}
          data-testid="viewer-image"
          src={`data:${content.mime};base64,${content.base64}`}
          alt={t("viewer.imageAlt")}
        />
      );
    case "binary":
      return (
        <div>
          <p className={styles.notice}>{t("viewer.binary", { size: content.size })}</p>
          <pre className={styles.hex} data-testid="viewer-hex">
            {content.hexPreview}
          </pre>
        </div>
      );
    case "toolarge":
      return (
        <div className={styles.notice} data-testid="viewer-toolarge">
          {t("viewer.tooLarge", { size: content.size, limit: content.limit })}
        </div>
      );
  }
}
