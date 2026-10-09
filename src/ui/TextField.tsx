import type { InputHTMLAttributes, JSX, Ref } from "react";
import { useId } from "react";
import styles from "./TextField.module.css";

export interface TextFieldProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, "className" | "id"> {
  /** Видимая подпись поля; она же делает поле доступным по имени. */
  readonly label: string;
  /** Дополнительная подсказка: формат, ограничения, сочетания клавиш. */
  readonly description?: string | undefined;
  /** Текст ошибки. Значение одновременно помечает поле `aria-invalid`. */
  readonly error?: string | undefined;
  /** Класс-модификатор для раскладки. */
  readonly className?: string | undefined;
  /** Стабильный тестовый идентификатор корневого поля. */
  readonly testId?: string | undefined;
  /** Тестовый идентификатор именно input; полезен, когда тестируется ввод. */
  readonly inputTestId?: string | undefined;
  /** Ref на нативный input: фокус, выделение, программный скролл. */
  readonly inputRef?: Ref<HTMLInputElement>;
}

/** Объединяет CSS-классы, отбрасывая пустые/undefined. */
function cx(...classes: Array<string | false | undefined>): string {
  return classes.filter(Boolean).join(" ");
}

/**
 * Текстовое поле с явной подписью и статусами. Компонент принадлежит
 * ui-kit: он отвечает за a11y-связи и визуальные состояния, а экран —
 * только за значение и валидацию.
 */
export function TextField({
  label,
  description,
  error,
  className,
  testId,
  inputTestId,
  inputRef,
  ...inputProps
}: TextFieldProps): JSX.Element {
  const autoId = useId();
  const inputId = `duoleaf-field-${autoId}`;
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;

  return (
    <div className={cx(styles.field, className)} data-testid={testId}>
      <label className={styles.label} htmlFor={inputId}>
        {label}
      </label>
      <input
        {...inputProps}
        id={inputId}
        ref={inputRef}
        className={cx(styles.input, error !== undefined && styles.inputInvalid)}
        data-testid={inputTestId}
        aria-invalid={error !== undefined}
        aria-describedby={
          error !== undefined ? errorId : description !== undefined ? hintId : undefined
        }
      />
      {description !== undefined && error === undefined && (
        <span className={styles.hint} id={hintId}>
          {description}
        </span>
      )}
      {error !== undefined && (
        <span className={styles.error} id={errorId} role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
