import type { FocusEvent, JSX, KeyboardEvent, MouseEvent, ReactNode } from "react";
import { useEffect, useId, useRef, useState } from "react";
import styles from "./Tooltip.module.css";

/** Задержка показа тултипа при наведении (мс) — не мигает на пролёте мыши. */
const SHOW_DELAY_MS = 400;

export interface TooltipProps {
  /** Текст пояснения (уже локализован). */
  readonly label: string;
  /** Триггер (обычно кнопка). Оборачивается в `<span>`, события ловятся на нём. */
  readonly children: ReactNode;
}

/**
 * Кастомный тултип (замена нативного `title`, запрещённого UI-конвенциями,
 * см. docs/ui-conventions.md). Показывается по наведению (с задержкой) или по
 * фокусу клавиатурой; скрывается по уходу мыши/blur/Escape. Позиционируется
 * под триггером, не перехватывает события указателя (`pointer-events: none`).
 *
 * Реализовано через делегирование событий на оборачивающий `<span>` (React
 * синтетические `onMouseEnter`/`onFocus`/`onBlur` корректно всплывают до него
 * от вложенного триггера), а не через `cloneElement` — это позволяет обернуть
 * произвольный `children` без риска некорректной передачи `ref` триггера.
 */
export function Tooltip({ label, children }: TooltipProps): JSX.Element {
  const [visible, setVisible] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const id = useId();

  useEffect(() => {
    return () => clearTimeout(timerRef.current);
  }, []);

  const show = (): void => {
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setVisible(true), SHOW_DELAY_MS);
  };

  const hide = (): void => {
    clearTimeout(timerRef.current);
    setVisible(false);
  };

  const onMouseEnter = (_e: MouseEvent<HTMLSpanElement>): void => show();
  const onMouseLeave = (_e: MouseEvent<HTMLSpanElement>): void => hide();
  const onFocus = (_e: FocusEvent<HTMLSpanElement>): void => show();
  const onBlur = (_e: FocusEvent<HTMLSpanElement>): void => hide();
  const onKeyDown = (e: KeyboardEvent<HTMLSpanElement>): void => {
    if (e.key === "Escape") {
      hide();
    }
  };

  return (
    <span
      className={styles.root}
      aria-describedby={visible ? id : undefined}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onFocus={onFocus}
      onBlur={onBlur}
      onKeyDown={onKeyDown}
    >
      {children}
      {visible && (
        <span role="tooltip" id={id} className={styles.tooltip} data-testid="tooltip">
          {label}
        </span>
      )}
    </span>
  );
}
