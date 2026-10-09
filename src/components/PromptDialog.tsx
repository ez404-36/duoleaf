import type { JSX } from "react";
import { useEffect, useRef, useState } from "react";
import { useSettings } from "@/settings/useSettings";
import { Button } from "@/ui/Button";
import { Dialog } from "@/ui/Dialog";
import { TextField } from "@/ui/TextField";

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
    <Dialog
      title={title}
      ariaLabel={title}
      onClose={onCancel}
      testId="prompt-dialog"
      initialFocusRef={inputRef}
      footer={
        <>
          <Button testId="prompt-cancel" onClick={onCancel}>
            {t("dialog.cancel")}
          </Button>
          <Button
            variant="primary"
            disabled={!canSubmit}
            testId="prompt-submit"
            onClick={submit}
          >
            {confirmLabel ?? t("dialog.ok")}
          </Button>
        </>
      }
    >
      <TextField
        inputRef={inputRef}
        label={t("dialog.prompt.label")}
        testId="prompt-field"
        inputTestId="prompt-input"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            submit();
          }
        }}
      />
    </Dialog>
  );
}
