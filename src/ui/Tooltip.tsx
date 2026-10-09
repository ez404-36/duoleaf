import type { FocusEvent, JSX, KeyboardEvent, MouseEvent, ReactNode } from "react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import styles from "./Tooltip.module.css";

/** Задержка показа тултипа при наведении (мс) — не мигает на пролёте мыши. */
const SHOW_DELAY_MS = 400;

/** Отступ от края viewport при сдвиге тултипа, чтобы не прилипал к границе. */
const VIEWPORT_EDGE_PADDING = 8;

export interface TooltipProps {
  /** Текст пояснения (уже локализован). */
  readonly label: string;
  /**
   * Опциональный шорткат кнопки (напр. «Ctrl+D»): отображается строкой ниже
   * описания в моноширинном «kbd»-стиле. Передаётся вызывающим компонентом
   * (для icon-кнопок с привязанным действием — берётся первая назначенная
   * комбинация через `formatCombo`).
   */
  readonly shortcut?: string;
  /**
   * Разрешить перенос длинного текста на несколько строк. По умолчанию тултип
   * однострочный (`nowrap`) — он рассчитан на короткие подписи icon-кнопок, где
   * перенос выглядел бы рвано. Для пояснительных подсказок (help-иконка рядом с
   * заголовком) нужен `true`, иначе длинная фраза растянет тултип на всю ширину
   * окна и упрётся в защиту от переполнения viewport.
   */
  readonly multiline?: boolean;
  /** Триггер (обычно кнопка). Оборачивается в `<span>`, события ловятся на нём. */
  readonly children: ReactNode;
}

/**
 * Кастомный тултип (замена нативного `title`, запрещённого UI-конвенциями,
 * см. docs/ui-conventions.md). Показывается по наведению (с задержкой) или по
 * фокусу клавиатуры; скрывается по уходу мыши/blur/Escape. Позиционируется
 * под триггером, не перехватывает события указателя (`pointer-events: none`).
 *
 * **Защита от переполнения viewport**: тултип центрируется под триггером, но
 * если выступает за левый/правый край (напр. кнопка ★ у левого края полосы),
 * сдвигается так, чтобы остаться в видимой области с отступом (см.
 * {@link VIEWPORT_EDGE_PADDING}). Сдвиг вычисляется в `useLayoutEffect` после
 * появления тултипа через измерение `getBoundingClientRect` триггера и
 * тултипа — это «бесплатное» позиционирование без внешних библиотек
 * (Popper/floating-ui не подключены).
 *
 * Реализовано через делегирование событий на оборачивающий `<span>` (React
 * синтетические `onMouseEnter`/`onFocus`/`onBlur` корректно всплывают до него
 * от вложенного триггера), а не через `cloneElement` — это позволяет обернуть
 * произвольный `children` без риска некорректной передачи `ref` триггера.
 */
export function Tooltip({
  label,
  shortcut,
  multiline = false,
  children,
}: TooltipProps): JSX.Element {
  const [visible, setVisible] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const wrapperRef = useRef<HTMLSpanElement | null>(null);
  const tooltipRef = useRef<HTMLSpanElement | null>(null);
  // Сдвиг тултипа по X (px) для удержания внутри viewport. Хранится отдельно
  // от visible, чтобы пересчитываться при каждом появлении (resize/scroll).
  const [shiftX, setShiftX] = useState(0);
  const id = useId();

  useEffect(() => {
    return () => clearTimeout(timerRef.current);
  }, []);

  // После появления тултипа измеряем позиции и считаем сдвиг, чтобы тултип не
  // выходил за viewport. useLayoutEffect — до отрисовки, без моргания.
  useLayoutEffect(() => {
    if (!visible) {
      return;
    }
    const wrapper = wrapperRef.current;
    const tooltip = tooltipRef.current;
    if (wrapper === null || tooltip === null) {
      return;
    }
    const wrapperRect = wrapper.getBoundingClientRect();
    const tooltipRect = tooltip.getBoundingClientRect();
    // Тултип центрирован CSS (`left:50%; translateX(-50%)`). Без сдвига его
    // центр совпадает с центром триггера. Считаем overflow каждого края.
    const tooltipHalf = tooltipRect.width / 2;
    const center = wrapperRect.left + wrapperRect.width / 2;
    const leftEdge = center - tooltipHalf;
    const rightEdge = center + tooltipHalf;
    const vw = window.innerWidth;
    if (leftEdge < VIEWPORT_EDGE_PADDING) {
      // Левый край вышел — сдвигаем вправо на дефицит + padding.
      setShiftX(VIEWPORT_EDGE_PADDING - leftEdge);
    } else if (rightEdge > vw - VIEWPORT_EDGE_PADDING) {
      // Правый край вышел — сдвигаем влево.
      setShiftX(vw - VIEWPORT_EDGE_PADDING - rightEdge);
    } else {
      setShiftX(0);
    }
  }, [visible]);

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
      ref={wrapperRef}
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
        <span
          ref={tooltipRef}
          role="tooltip"
          id={id}
          className={multiline ? `${styles.tooltip} ${styles.tooltipMultiline}` : styles.tooltip}
          data-testid="tooltip"
          style={{ "--tooltip-shift": `${shiftX}px` } as CSSProperties}
        >
          <span className={multiline ? styles.labelMultiline : styles.label}>{label}</span>
          {shortcut !== undefined && shortcut !== "" && (
            <span className={styles.shortcut}>{shortcut}</span>
          )}
        </span>
      )}
    </span>
  );
}
