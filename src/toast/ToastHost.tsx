import type { JSX } from "react";
import { useSettings } from "@/settings/useSettings";
import type { Toast } from "./ToastContext";
import styles from "./ToastHost.module.css";

export interface ToastHostProps {
  readonly toasts: readonly Toast[];
  readonly onDismiss: (id: string) => void;
}

/** Объединяет CSS-классы, отбрасывая пустые/undefined. */
function cx(...classes: Array<string | undefined | false>): string {
  return classes.filter((c): c is string => Boolean(c)).join(" ");
}

const VARIANT_CLASS = {
  info: undefined,
  success: "success",
  warning: "warning",
  error: "error",
} as const;

/**
 * Хост уведомлений: кастомный стек тостов в углу окна (не нативные alert).
 * Каждый тост имеет вид (info/success/warning/error) и кнопку закрытия.
 */
export function ToastHost({ toasts, onDismiss }: ToastHostProps): JSX.Element | null {
  const { t } = useSettings();
  if (toasts.length === 0) {
    return null;
  }
  return (
    <div className={styles.host} data-testid="toast-host" aria-live="polite">
      {toasts.map((toast) => {
        const variantKey = VARIANT_CLASS[toast.variant];
        return (
          <div
            key={toast.id}
            className={cx(styles.toast, variantKey && styles[variantKey])}
            role={toast.variant === "error" ? "alert" : "status"}
            data-testid={`toast-${toast.variant}`}
          >
            <span className={styles.message}>{toast.message}</span>
            <button
              type="button"
              className={styles.dismiss}
              aria-label={t("toast.dismiss")}
              data-testid={`toast-dismiss-${toast.id}`}
              onClick={() => onDismiss(toast.id)}
            >
              ×
            </button>
          </div>
        );
      })}
    </div>
  );
}
