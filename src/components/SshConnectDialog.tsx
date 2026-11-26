import type { FormEvent, JSX, KeyboardEvent } from "react";
import { useRef, useState } from "react";
import { useSettings } from "@/settings/useSettings";
import { Button } from "@/ui/Button";
import { Dialog } from "@/ui/Dialog";
import { TextField } from "@/ui/TextField";
import styles from "./SshConnectDialog.module.css";

/** Данные, введённые пользователем в диалоге SSH-подключения. */
export interface SshConnectFormData {
  readonly user: string;
  readonly hostname: string;
  readonly port?: number;
  readonly password?: string;
}

/** Ошибки валидации по полям; отсутствие — поле корректно. */
type SshConnectFormErrors = {
  readonly user?: string;
  readonly hostname?: string;
  readonly port?: string;
};

export interface SshConnectDialogProps {
  /** Подтверждение формы (после клиентской валидации). */
  readonly onSubmit: (data: SshConnectFormData) => void;
  /** Отмена/закрытие диалога. */
  readonly onCancel: () => void;
  /** Ошибка backend (сохранения хоста/пароля) — показывается inline. */
  readonly error?: string | null;
  /** Идёт подготовка хоста к подключению. */
  readonly busy?: boolean;
}

/**
 * Диалог быстрого подключения к SSH: создаёт запись в инвентаре
 * (`~/.ssh/config`) и инициирует обычное подключение панели. Пароль
 * опционален и дальше сохраняется в системный keychain по alias хоста.
 */
export function SshConnectDialog({
  onSubmit,
  onCancel,
  error = null,
  busy = false,
}: SshConnectDialogProps): JSX.Element {
  const { t } = useSettings();
  const [user, setUser] = useState("");
  const [hostname, setHostname] = useState("");
  const [port, setPort] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<SshConnectFormErrors>({});
  const userRef = useRef<HTMLInputElement>(null);

  const validate = (): SshConnectFormErrors => {
    const nextErrors: {
      user?: string;
      hostname?: string;
      port?: string;
    } = {};

    if (user.trim() === "") {
      nextErrors.user = t("sshConnect.userRequired");
    } else if (/\s|[?*]/.test(user.trim())) {
      nextErrors.user = t("sshConnect.invalidValue");
    }

    if (hostname.trim() === "") {
      nextErrors.hostname = t("sshConnect.hostRequired");
    } else if (/\s|[?*]/.test(hostname.trim())) {
      nextErrors.hostname = t("sshConnect.invalidValue");
    }

    if (port.trim() !== "") {
      const parsedPort = Number(port.trim());
      if (!/^\d+$/.test(port.trim()) || !Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
        nextErrors.port = t("sshConnect.portInvalid");
      }
    }

    return nextErrors;
  };

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (busy) {
      return;
    }
    const nextErrors = validate();
    setErrors(nextErrors);
    if (nextErrors.user !== undefined || nextErrors.hostname !== undefined || nextErrors.port !== undefined) {
      return;
    }

    const parsedPort = Number(port.trim());
    onSubmit({
      user: user.trim(),
      hostname: hostname.trim(),
      ...(port.trim() !== "" ? { port: parsedPort } : {}),
      ...(password !== "" ? { password } : {}),
    });
  };

  const fieldKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === "Enter") {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  };

  return (
    <Dialog
      title={t("sshConnect.title")}
      ariaLabel={t("sshConnect.title")}
      onClose={onCancel}
      testId="ssh-connect-dialog"
      initialFocusRef={userRef}
      footer={
        <>
          <Button disabled={busy} testId="ssh-connect-cancel" onClick={onCancel}>
            {t("dialog.cancel")}
          </Button>
          <Button
            variant="primary"
            disabled={busy}
            testId="ssh-connect-submit"
            onClick={() => userRef.current?.form?.requestSubmit()}
          >
            {busy ? t("sshConnect.connecting") : t("sshConnect.connect")}
          </Button>
        </>
      }
    >
      <form className={styles.form} onSubmit={submit} noValidate>
        {error !== null && (
          <p className={styles.error} role="alert" data-testid="ssh-connect-error">
            {error}
          </p>
        )}
        <TextField
          inputRef={userRef}
          label={t("sshConnect.user")}
          testId="ssh-connect-user-field"
          inputTestId="ssh-connect-user"
          value={user}
          autoComplete="off"
          error={errors.user}
          disabled={busy}
          onChange={(event) => setUser(event.target.value)}
          onKeyDown={fieldKeyDown}
        />
        <TextField
          label={t("sshConnect.host")}
          testId="ssh-connect-host-field"
          inputTestId="ssh-connect-host"
          value={hostname}
          autoComplete="off"
          error={errors.hostname}
          disabled={busy}
          onChange={(event) => setHostname(event.target.value)}
          onKeyDown={fieldKeyDown}
        />
        <TextField
          label={t("sshConnect.port")}
          testId="ssh-connect-port-field"
          inputTestId="ssh-connect-port"
          value={port}
          inputMode="numeric"
          autoComplete="off"
          error={errors.port}
          disabled={busy}
          onChange={(event) => setPort(event.target.value)}
          onKeyDown={fieldKeyDown}
        />
        <TextField
          label={t("sshConnect.password")}
          testId="ssh-connect-password-field"
          inputTestId="ssh-connect-password"
          type="password"
          value={password}
          autoComplete="new-password"
          disabled={busy}
          onChange={(event) => setPassword(event.target.value)}
          onKeyDown={fieldKeyDown}
        />
      </form>
    </Dialog>
  );
}
