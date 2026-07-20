import type { JSX } from "react";
import { useEffect, useRef, useState } from "react";
import styles from "./Select.module.css";

/** Один пункт кастомного select. */
export interface SelectOption<T extends string> {
  readonly value: T;
  readonly label: string;
}

export interface SelectProps<T extends string> {
  /** Текущее выбранное значение. */
  readonly value: T;
  /** Список опций (значение + локализованная подпись). */
  readonly options: readonly SelectOption<T>[];
  /** Выбор опции пользователем. */
  readonly onChange: (value: T) => void;
  /** `aria-label` триггера и попапа (уже локализован). */
  readonly ariaLabel: string;
  /** `data-testid` триггера; опции получают суффикс `-option-<value>`. */
  readonly testId?: string;
}

/** Объединяет CSS-классы, отбрасывая пустые/undefined. */
function cx(...classes: Array<string | undefined | false>): string {
  return classes.filter((c): c is string => Boolean(c)).join(" ");
}

/**
 * Кастомный select (popover-выбор одного значения из списка) — замена
 * нативному `<select>`, запрещённому UI-конвенциями: нативные `<option>` не
 * подчиняются токенам темы приложения (рендерятся системным UI), из-за чего в
 * тёмной теме список опций мог оставаться светлым, а текущее значение —
 * нечитаемым. Паттерн — popover как у `ColumnMenu`/`HostSelector`: триггер
 * показывает подпись текущего значения, клик открывает список, Escape/клик
 * вне закрывают.
 */
export function Select<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  testId,
}: SelectProps<T>): JSX.Element {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onDocPointer = (e: PointerEvent): void => {
      if (rootRef.current !== null && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onDocPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDocPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const current = options.find((o) => o.value === value);

  return (
    <div ref={rootRef} className={styles.root} data-testid={testId}>
      <button
        type="button"
        className={styles.trigger}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        data-testid={testId !== undefined ? `${testId}-trigger` : undefined}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
      >
        <span className={styles.value}>{current?.label ?? ""}</span>
        <span className={styles.chevron} aria-hidden="true">
          ▾
        </span>
      </button>
      {open && (
        <div className={styles.menu} role="listbox" aria-label={ariaLabel}>
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              role="option"
              aria-selected={option.value === value}
              className={cx(styles.item, option.value === value && styles.itemActive)}
              data-testid={testId !== undefined ? `${testId}-option-${option.value}` : undefined}
              onClick={(e) => {
                e.stopPropagation();
                onChange(option.value);
                setOpen(false);
              }}
            >
              {option.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
