import type { JSX } from "react";
import { useEffect, useRef } from "react";
import type { HostKeyDecision } from "@/types/hostKey";
import { isKeyChanged } from "@/types/hostKey";
import styles from "./HostKeyPrompt.module.css";

/** Объединяет CSS-классы, отбрасывая пустые/undefined. */
function cx(...classes: Array<string | undefined | false>): string {
  return classes.filter((c): c is string => Boolean(c)).join(" ");
}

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

  useEffect(() => {
    confirmRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") {
        onReject();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onReject]);

  if (decision.decision === "trusted") {
    return null;
  }

  const changed = isKeyChanged(decision);

  return (
    <div className={styles.overlay} role="presentation" onClick={onReject}>
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-label="Подтверждение ключа хоста"
        data-testid="host-key-prompt"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className={cx(styles.title, changed && styles.warning)}>
          {changed ? "Ключ хоста изменился!" : "Неизвестный хост"}
        </h2>
        <div className={styles.body}>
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
        </div>
        <div className={styles.actions}>
          <button type="button" className={styles.button} onClick={onReject}>
            Отклонить
          </button>
          <button
            ref={confirmRef}
            type="button"
            className={cx(styles.button, changed ? styles.danger : styles.primary)}
            onClick={onConfirm}
          >
            {changed ? "Всё равно подключиться" : "Доверять и подключиться"}
          </button>
        </div>
      </div>
    </div>
  );
}
