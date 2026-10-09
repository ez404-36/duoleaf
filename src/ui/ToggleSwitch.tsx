import type { JSX } from "react";
import styles from "./ToggleSwitch.module.css";

export interface ToggleSwitchProps {
  /** Текущее состояние переключателя. */
  readonly checked: boolean;
  /** Вызывается с новым состоянием при клике/переключении клавиатурой. */
  readonly onChange: (checked: boolean) => void;
  /** Видимая подпись рядом с переключателем. */
  readonly label: string;
  /** Блокирует взаимодействие и делает переключатель visually disabled. */
  readonly disabled?: boolean;
  /** `data-testid` корневого `<label>` (сам input получает суффикс `-input`). */
  readonly testId?: string;
}

/**
 * Переключатель on/off (визуально — switch, семантически — `role="switch"`
 * на нативном чекбоксе). Часть ui-kit: управление состоянием остаётся
 * нативным, а визуал состояния задан одним набором токенов.
 */
export function ToggleSwitch({
  checked,
  onChange,
  label,
  disabled = false,
  testId,
}: ToggleSwitchProps): JSX.Element {
  return (
    <label
      className={disabled ? `${styles.root} ${styles.disabled}` : styles.root}
      data-testid={testId}
    >
      <input
        type="checkbox"
        role="switch"
        className={styles.input}
        checked={checked}
        disabled={disabled}
        aria-checked={checked}
        data-testid={testId !== undefined ? `${testId}-input` : undefined}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className={styles.track} aria-hidden="true">
        <span className={styles.thumb} />
      </span>
      <span className={styles.label}>{label}</span>
    </label>
  );
}
