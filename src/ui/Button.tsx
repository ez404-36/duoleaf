import type { ComponentPropsWithoutRef, JSX, Ref } from "react";
import styles from "./Button.module.css";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

export type ButtonSize = "sm" | "md";

export interface ButtonProps
  extends Omit<ComponentPropsWithoutRef<"button">, "className"> {
  /** Визуальный вес: одно основное действие на экран не должно теряться. */
  readonly variant?: ButtonVariant;
  /** Плотный размер — для панелей и тулбаров; обычный — для диалогов. */
  readonly size?: ButtonSize;
  /** Растянуть по ширине контейнера (формы и мобильные состояния). */
  readonly fullWidth?: boolean;
  /** Класс-модификатор для раскладки; визуальные состояния задаёт ui-kit. */
  readonly className?: string | undefined;
  /** Стабильный тестовый идентификатор. */
  readonly testId?: string | undefined;
  /** Ref на нативную кнопку: стартовый фокус диалога и императивные действия. */
  readonly buttonRef?: Ref<HTMLButtonElement>;
}

/**
 * Базовая кнопка Duoleaf. Заменяет локальные `.button` из модулей экранов:
 * состояния, радиусы, фокус и transition задаются здесь, а потребителю
 * остаётся только раскладка.
 */
export function Button({
  buttonRef,
  variant = "secondary",
  size = "md",
  fullWidth = false,
  className,
  type = "button",
  testId,
  children,
  ...rest
}: ButtonProps): JSX.Element {
  const classes = [styles.button, styles[variant], styles[size]];

  if (fullWidth) {
    classes.push(styles.fullWidth);
  }
  if (className !== undefined) {
    classes.push(className);
  }

  return (
    <button
      {...rest}
      ref={buttonRef}
      type={type}
      className={classes.filter(Boolean).join(" ")}
      data-testid={testId}
    >
      {children}
    </button>
  );
}
