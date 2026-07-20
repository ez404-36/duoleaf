import type { JSX } from "react";
import styles from "./ToggleSwitch.module.css";

export interface ToggleSwitchProps {
  /** Текущее состояние переключателя. */
  readonly checked: boolean;
  /** Вызывается с новым состоянием при клике/переключении клавиатурой. */
  readonly onChange: (checked: boolean) => void;
  /** Видимая подпись рядом с переключателем. */
  readonly label: string;
  /** `data-testid` корневого `<label>` (сам input получает суффикс `-input`). */
  readonly testId?: string;
}

/**
 * Переключатель on/off (визуально — switch, семантически — `role="switch"`
 * на нативном чекбоксе). Общий компонент для булевых настроек — первое
 * применение в {@link SettingsDialog}, где таких настроек становится
 * несколько (скрытые файлы, порядок папок и т.д.).
 */
export function ToggleSwitch({ checked, onChange, label, testId }: ToggleSwitchProps): JSX.Element {
  return (
    <label className={styles.root} data-testid={testId}>
      <input
        type="checkbox"
        role="switch"
        className={styles.input}
        checked={checked}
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
