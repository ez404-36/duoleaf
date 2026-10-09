import type { JSX, ReactNode } from "react";
import { Button, type ButtonProps } from "./Button";
import styles from "./IconButton.module.css";

export interface IconButtonProps
  extends Omit<ButtonProps, "aria-label" | "children" | "fullWidth"> {
  /** Доступное имя; иконка всегда декоративна. */
  readonly label: string;
  /** Содержимое иконки (SVG или декоративный глиф). */
  readonly children: ReactNode;
  /** Устойчивое pressed-состояние для переключателей в toolbar. */
  readonly active?: boolean;
}

/** Кнопка только с иконкой: единые размер, focus-ring и состояния ui-kit. */
export function IconButton({
  label,
  children,
  active = false,
  variant = "ghost",
  className,
  ...rest
}: IconButtonProps): JSX.Element {
  return (
    <Button
      {...rest}
      variant={variant}
      aria-label={label}
      aria-pressed={active}
      className={`${styles.iconButton} ${active ? styles.active : ""} ${
        className ?? ""
      }`.trim()}
    >
      {children}
    </Button>
  );
}
