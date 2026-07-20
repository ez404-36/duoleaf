import type { JSX } from "react";
import { useEffect, useRef } from "react";
import { useSettings } from "@/settings/useSettings";
import styles from "./ConfirmDialog.module.css";

/** Объединяет CSS-классы, отбрасывая пустые/undefined. */
function cx(...classes: Array<string | undefined | false>): string {
  return classes.filter((c): c is string => Boolean(c)).join(" ");
}

export interface ConfirmDialogProps {
  /** Текст вопроса (уже локализованный). */
  readonly message: string;
  /** Подтверждение действия. */
  readonly onConfirm: () => void;
  /** Отмена/закрытие. */
  readonly onCancel: () => void;
  /** Опасное действие (удаление) — акцент кнопки в danger-цвет. */
  readonly danger?: boolean;
  /** Метка кнопки подтверждения (по умолчанию — `dialog.ok`). */
  readonly confirmLabel?: string;
  /** Метка кнопки отмены (по умолчанию — `dialog.cancel`). */
  readonly cancelLabel?: string;
  /**
   * Опциональная третья («вторичная») кнопка между «Отмена» и подтверждением.
   * Нужна для трёхисходных вопросов, напр. «Сохранить перед закрытием?»
   * (Да = confirm, Нет = secondary, Escape/оверлей = cancel). Если не задана —
   * диалог остаётся двухкнопочным.
   */
  readonly secondaryLabel?: string;
  /** Обработчик вторичной кнопки (обязателен вместе с {@link secondaryLabel}). */
  readonly onSecondary?: () => void;
}

/**
 * Кастомный confirm-диалог (замена нативного `window.confirm`). Escape / клик по
 * оверлею = cancel; клик по диалогу не закрывает. Фокус — на кнопке
 * подтверждения при монтировании. Для опасных действий — `danger`-вариант.
 * Опционально показывает третью «вторичную» кнопку (трёхисходный вопрос).
 */
export function ConfirmDialog({
  message,
  onConfirm,
  onCancel,
  danger = false,
  confirmLabel,
  cancelLabel,
  secondaryLabel,
  onSecondary,
}: ConfirmDialogProps): JSX.Element {
  const { t } = useSettings();
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    confirmRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") {
        onCancel();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  return (
    <div className={styles.overlay} role="presentation" onClick={onCancel}>
      <div
        className={styles.dialog}
        role="alertdialog"
        aria-modal="true"
        aria-label={message}
        data-testid="confirm-dialog"
        onClick={(e) => e.stopPropagation()}
      >
        <p className={styles.message}>{message}</p>
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.button}
            data-testid="confirm-cancel"
            onClick={onCancel}
          >
            {cancelLabel ?? t("dialog.cancel")}
          </button>
          {secondaryLabel !== undefined && onSecondary !== undefined && (
            <button
              type="button"
              className={styles.button}
              data-testid="confirm-secondary"
              onClick={onSecondary}
            >
              {secondaryLabel}
            </button>
          )}
          <button
            ref={confirmRef}
            type="button"
            className={cx(styles.primary, danger && styles.danger)}
            data-testid="confirm-ok"
            onClick={onConfirm}
          >
            {confirmLabel ?? t("dialog.ok")}
          </button>
        </div>
      </div>
    </div>
  );
}
