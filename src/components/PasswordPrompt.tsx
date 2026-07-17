import type { JSX } from "react";
import { useEffect, useRef, useState } from "react";
import { useSettings } from "@/settings/useSettings";
import styles from "./PasswordPrompt.module.css";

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

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") {
        onCancel();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  const canSubmit = value !== "" && !busy;

  const submit = (): void => {
    if (canSubmit) {
      onSubmit(value);
    }
  };

  return (
    <div className={styles.overlay} role="presentation" onClick={onCancel}>
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-label={t("passwordPrompt.title", { host })}
        data-testid="password-prompt"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className={styles.title}>{t("passwordPrompt.title", { host })}</h2>
        <p className={styles.hint}>{t("passwordPrompt.hint")}</p>

        {error !== null && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}

        <input
          ref={inputRef}
          className={styles.input}
          type="password"
          value={value}
          autoComplete="off"
          aria-label={t("passwordPrompt.inputLabel")}
          data-testid="password-prompt-input"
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
            data-testid="password-prompt-cancel"
            disabled={busy}
            onClick={onCancel}
          >
            {t("dialog.cancel")}
          </button>
          <button
            type="button"
            className={styles.primary}
            disabled={!canSubmit}
            data-testid="password-prompt-submit"
            onClick={submit}
          >
            {busy ? t("passwordPrompt.connecting") : t("passwordPrompt.connect")}
          </button>
        </div>
      </div>
    </div>
  );
}
