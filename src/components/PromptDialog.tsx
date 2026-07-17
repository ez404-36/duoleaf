import type { JSX } from "react";
import { useEffect, useRef, useState } from "react";
import { useSettings } from "@/settings/useSettings";
import styles from "./PromptDialog.module.css";

export interface PromptDialogProps {
  /** Заголовок диалога (уже локализованный текст). */
  readonly title: string;
  /** Начальное значение поля. */
  readonly initialValue?: string;
  /** Метка кнопки подтверждения (по умолчанию — `dialog.ok`). */
  readonly confirmLabel?: string;
  /** Подтверждение с введённым значением. */
  readonly onSubmit: (value: string) => void;
  /** Отмена/закрытие. */
  readonly onCancel: () => void;
}

/**
 * Кастомный prompt-диалог (замена нативного `window.prompt`): overlay с полем
 * ввода. Enter = submit, Escape / клик по оверлею = cancel; клик по диалогу не
 * закрывает. Пустое значение блокирует submit. Фокус — на поле при монтировании
 * (текст выделяется — удобно для переименования).
 */
export function PromptDialog({
  title,
  initialValue = "",
  confirmLabel,
  onSubmit,
  onCancel,
}: PromptDialogProps): JSX.Element {
  const { t } = useSettings();
  const [value, setValue] = useState(initialValue);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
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

  const trimmed = value.trim();
  const canSubmit = trimmed !== "";

  const submit = (): void => {
    if (canSubmit) {
      onSubmit(trimmed);
    }
  };

  return (
    <div className={styles.overlay} role="presentation" onClick={onCancel}>
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid="prompt-dialog"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className={styles.title}>{title}</h2>
        <input
          ref={inputRef}
          className={styles.input}
          type="text"
          value={value}
          aria-label={t("dialog.prompt.label")}
          data-testid="prompt-input"
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              submit();
            }
          }}
        />
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.button}
            data-testid="prompt-cancel"
            onClick={onCancel}
          >
            {t("dialog.cancel")}
          </button>
          <button
            type="button"
            className={styles.primary}
            disabled={!canSubmit}
            data-testid="prompt-submit"
            onClick={submit}
          >
            {confirmLabel ?? t("dialog.ok")}
          </button>
        </div>
      </div>
    </div>
  );
}
