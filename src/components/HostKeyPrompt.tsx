import type { JSX } from "react";
import { useRef } from "react";
import type { HostKeyDecision } from "@/types/hostKey";
import { isKeyChanged } from "@/types/hostKey";
import { Button } from "@/ui/Button";
import { Dialog } from "@/ui/Dialog";
import styles from "./HostKeyPrompt.module.css";

export interface HostKeyPromptProps {
  /** Alias/адрес хоста, к которому идёт подключение. */
  readonly host: string;
  /** Решение по host-key (unknown/changed требует подтверждения). */
  readonly decision: HostKeyDecision;
  /** Пользователь подтвердил доверие ключу. */
  readonly onConfirm: () => void;
  /** Пользователь отклонил подключение. */
  readonly onReject: () => void;
}

/**
 * Кастомный TOFU-модал подтверждения host-key.
 *
 * Показывается только для решений, требующих подтверждения (`unknown`/
 * `changed`). Для `trusted` не рендерится. При смене ключа выводится
 * предупреждение о возможной MITM-атаке.
 */
export function HostKeyPrompt({
  host,
  decision,
  onConfirm,
  onReject,
}: HostKeyPromptProps): JSX.Element | null {
  const confirmRef = useRef<HTMLButtonElement>(null);

  if (decision.decision === "trusted") {
    return null;
  }

  const changed = isKeyChanged(decision);

  return (
    <Dialog
      role="alertdialog"
      ariaLabel="Подтверждение ключа хоста"
      title={changed ? "Ключ хоста изменился!" : "Неизвестный хост"}
      titleTone={changed ? "danger" : "default"}
      width="md"
      onClose={onReject}
      testId="host-key-prompt"
      initialFocusRef={confirmRef}
      footer={
        <>
          <Button onClick={onReject}>Отклонить</Button>
          <Button
            buttonRef={confirmRef}
            variant={changed ? "danger" : "primary"}
            onClick={onConfirm}
          >
            {changed ? "Всё равно подключиться" : "Доверять и подключиться"}
          </Button>
        </>
      }
    >
      {decision.decision === "changed" ? (
        <p>
          Ключ хоста <span className={styles.host}>{host}</span> отличается от
          ранее сохранённого (тип <code>{decision.knownKeyType}</code>). Это может
          означать атаку «человек посередине». Продолжайте только если вы уверены.
        </p>
      ) : (
        <p>
          Подлинность хоста <span className={styles.host}>{host}</span> не может
          быть подтверждена. Проверьте отпечаток ключа перед подключением.
        </p>
      )}
      <code className={styles.fingerprint} data-testid="host-key-fingerprint">
        {decision.fingerprint}
      </code>
    </Dialog>
  );
}
