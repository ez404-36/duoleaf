import type { JSX, KeyboardEvent, ReactNode, RefObject } from "react";
import { useEffect, useRef } from "react";
import CloseIcon from "@/assets/icons/close.svg?react";
import styles from "./Dialog.module.css";

export type DialogRole = "dialog" | "alertdialog";

export type DialogWidth = "sm" | "md" | "lg";

export type DialogTitleTone = "default" | "danger";

export interface DialogProps {
  /** Закрытие по Escape, клику по оверлею или явному действию в `footer`. */
  readonly onClose: () => void;
  /** Доступное имя диалога; используется, если заголовок не передан. */
  readonly ariaLabel: string;
  /** Видимый заголовок. Его `id` становится `aria-labelledby`. */
  readonly title?: string;
  /** Семантический тон заголовка: danger — подтверждение безопасностного риска. */
  readonly titleTone?: DialogTitleTone;
  /** Содержимое между заголовком и футером. */
  readonly children: ReactNode;
  /** Футер действий; кнопки передаются компонентом `Button`. */
  readonly footer?: ReactNode;
  /** `dialog` для ввода, `alertdialog` для подтверждений и безопасности. */
  readonly role?: DialogRole;
  /** Ширина: `sm` — короткие вопросы и ввод, `md` — юридические/security-диалоги,
   * `lg` — ряды из нескольких действий (drop-выбор и т.п.). */
  readonly width?: DialogWidth;
  /** Стабильный тестовый идентификатор контейнера диалога. */
  readonly testId: string;
  /** Элемент, который получает фокус при открытии; иначе фокусируется диалог. */
  readonly initialFocusRef?: RefObject<HTMLElement | null>;
  /** Кнопка-крестик закрытия в правом верхнем углу (для модалов выбора). */
  readonly showCloseButton?: boolean;
  /** aria-label крестика (локализация на стороне вызывающего). */
  readonly closeButtonLabel?: string;
}

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

/**
 * Базовый модальный диалог ui-kit. Централизует scrim, Escape, клик по оверлею,
 * начальный фокус и цикл Tab по доступным элементам. Экранная логика остаётся
 * снаружи: Dialog не знает, что он подтверждает или какой input содержит.
 */
export function Dialog({
  onClose,
  ariaLabel,
  title,
  titleTone = "default",
  children,
  footer,
  role = "dialog",
  width = "sm",
  testId,
  initialFocusRef,
  showCloseButton = false,
  closeButtonLabel = "Закрыть",
}: DialogProps): JSX.Element {
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = `duoleaf-dialog-title-${testId}`;

  useEffect(() => {
    if (initialFocusRef?.current !== null && initialFocusRef?.current !== undefined) {
      initialFocusRef.current.focus();
      return;
    }
    dialogRef.current?.focus();
  }, [initialFocusRef]);

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent): void => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const trapTabKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== "Tab") {
      return;
    }
    const focusable = Array.from(
      dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR) ?? [],
    ).filter((element) => element.tabIndex >= 0);
    if (focusable.length === 0) {
      return;
    }

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (first === undefined || last === undefined) {
      return;
    }
    if (event.shiftKey && (active === first || active === dialogRef.current)) {
      event.preventDefault();
      last.focus();
      return;
    }
    if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div className={styles.overlay} role="presentation" onClick={onClose}>
      <div
        ref={dialogRef}
        className={`${styles.dialog} ${styles[width]}`}
        role={role}
        aria-modal="true"
        aria-labelledby={title === undefined ? undefined : titleId}
        aria-label={title === undefined ? ariaLabel : undefined}
        tabIndex={-1}
        data-testid={testId}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={trapTabKey}
      >
        {title !== undefined && (
          <h2
            className={
              titleTone === "danger" ? `${styles.title} ${styles.titleDanger}` : styles.title
            }
            id={titleId}
          >
            {title}
          </h2>
        )}
        {showCloseButton && (
          <button
            type="button"
            className={styles.closeButton}
            aria-label={closeButtonLabel}
            data-testid={`${testId}-close`}
            onClick={onClose}
          >
            <CloseIcon aria-hidden="true" />
          </button>
        )}
        <div className={styles.body}>{children}</div>
        {footer !== undefined && <div className={styles.footer}>{footer}</div>}
      </div>
    </div>
  );
}
