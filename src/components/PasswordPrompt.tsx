import type { JSX } from "react";
import { useEffect, useRef, useState } from "react";
import { useSettings } from "@/settings/useSettings";
import { Button } from "@/ui/Button";
import { Dialog } from "@/ui/Dialog";
import { TextField } from "@/ui/TextField";

export interface PasswordPromptProps {
  /** Alias хоста, для которого запрашивается пароль. */
  readonly host: string;
  /** Пользователь ввёл пароль и подтвердил. */
  readonly onSubmit: (password: string) => void;
  /** Отмена/закрытие без ввода. */
  readonly onCancel: () => void;
  /** Идёт повторное подключение с сохранённым паролем. */
  readonly busy?: boolean;
  /** Ошибка предыдущей попытки (напр. неверный пароль) — показывается inline. */
  readonly error?: string | null;
}

/**
 * Кастомный диалог ввода пароля SSH-хоста.
 *
 * Показывается, когда {@link ConnectResult.needsPassword} — цепочка
 * аутентификации `agent → key-file → password` не нашла рабочего метода
 * (пароля нет в keychain, ключ/agent отклонены сервером). Введённый пароль
 * сохраняется в системном keychain (`ssh_set_password`) перед повторным
 * подключением — так же, как `HostKeyPrompt` сохраняет host-key в
 * `known_hosts`, чтобы следующее подключение больше не требовало ввода.
 *
 * Escape / клик по оверлею = отмена; клик по диалогу не закрывает.
 */
export function PasswordPrompt({
  host,
  onSubmit,
  onCancel,
  busy = false,
  error = null,
}: PasswordPromptProps): JSX.Element {
  const { t } = useSettings();
  const [value, setValue] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const canSubmit = value !== "" && !busy;

  const submit = (): void => {
    if (canSubmit) {
      onSubmit(value);
    }
  };

  return (
    <Dialog
      title={t("passwordPrompt.title", { host })}
      ariaLabel={t("passwordPrompt.title", { host })}
      onClose={onCancel}
      testId="password-prompt"
      initialFocusRef={inputRef}
      footer={
        <>
          <Button
            disabled={busy}
            testId="password-prompt-cancel"
            onClick={onCancel}
          >
            {t("dialog.cancel")}
          </Button>
          <Button
            variant="primary"
            disabled={!canSubmit}
            testId="password-prompt-submit"
            onClick={submit}
          >
            {busy ? t("passwordPrompt.connecting") : t("passwordPrompt.connect")}
          </Button>
        </>
      }
    >
      <p>{t("passwordPrompt.hint")}</p>
      <TextField
            inputRef={inputRef}
        label={t("passwordPrompt.inputLabel")}
        testId="password-prompt-field"
        inputTestId="password-prompt-input"
        type="password"
        value={value}
        autoComplete="off"
        error={error ?? undefined}
        disabled={busy}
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
