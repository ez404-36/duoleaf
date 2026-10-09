import type { JSX } from "react";
import { useRef } from "react";
import { useSettings } from "@/settings/useSettings";
import { Button } from "@/ui/Button";
import { Dialog } from "@/ui/Dialog";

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

  return (
    <Dialog
      role="alertdialog"
      ariaLabel={message}
      onClose={onCancel}
      testId="confirm-dialog"
      initialFocusRef={confirmRef}
      footer={
        <>
          <Button testId="confirm-cancel" onClick={onCancel}>
            {cancelLabel ?? t("dialog.cancel")}
          </Button>
          {secondaryLabel !== undefined && onSecondary !== undefined && (
            <Button testId="confirm-secondary" onClick={onSecondary}>
              {secondaryLabel}
            </Button>
          )}
          <Button
            buttonRef={confirmRef}
            variant={danger ? "danger" : "primary"}
            testId="confirm-ok"
            onClick={onConfirm}
          >
            {confirmLabel ?? t("dialog.ok")}
          </Button>
        </>
      }
    >
      <p>{message}</p>
    </Dialog>
  );
}
