import type { JSX } from "react";
import { useEffect } from "react";
import type { ViewContent } from "@/types/fsView";
import styles from "./FileViewer.module.css";

export interface FileViewerProps {
  /** Имя открытого файла (в заголовке). */
  readonly name: string;
  /** Содержимое или `null`, пока грузится. */
  readonly content: ViewContent | null;
  /** Ошибка загрузки, если есть. */
  readonly error?: string | null;
  /** Закрытие просмотрщика. */
  readonly onClose: () => void;
}

/**
 * Просмотрщик F3 (read-only): текст, изображения, hex-превью бинарных,
 * уведомление о превышении лимита. Кастомный overlay (не нативный `<dialog>`).
 */
export function FileViewer({ name, content, error, onClose }: FileViewerProps): JSX.Element {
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
        aria-label={`Просмотр ${name}`}
        data-testid="file-viewer"
        onClick={(e) => e.stopPropagation()}
      >
        <header className={styles.header}>
          <span>{name}</span>
          <button type="button" className={styles.close} onClick={onClose}>
            Закрыть
          </button>
        </header>
        <div className={styles.body}>{renderBody(content, error ?? null)}</div>
      </div>
    </div>
  );
}

function renderBody(content: ViewContent | null, error: string | null): JSX.Element {
  if (error !== null) {
    return (
      <div className={styles.notice} role="alert">
        {error}
      </div>
    );
  }
  if (content === null) {
    return <div className={styles.loading}>Загрузка…</div>;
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
          alt="Просмотр изображения"
        />
      );
    case "binary":
      return (
        <div>
          <p className={styles.notice}>Бинарный файл ({content.size} байт). Hex-превью:</p>
          <pre className={styles.hex} data-testid="viewer-hex">
            {content.hexPreview}
          </pre>
        </div>
      );
    case "toolarge":
      return (
        <div className={styles.notice} data-testid="viewer-toolarge">
          Файл слишком большой для просмотра ({content.size} байт, лимит {content.limit}).
        </div>
      );
  }
}
