import type { JSX } from "react";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { Tooltip } from "./Tooltip";
import styles from "./TruncatedText.module.css";

export interface TruncatedTextProps {
  /** Полный текст; он же — содержимое тултипа при переполнении. */
  readonly children: string;
  /**
   * Классы текста (типографика/цвет). Также применяются обёртке, чтобы
   * она заняла ту же flex-позицию, что прежний обычный span.
   */
  readonly className?: string | undefined;
  /**
   * Подстрока для визуального выделения. Ищется по последнему вхождению,
   * поэтому basename подсвечивается в конце пути даже при повторах сегментов.
   */
  readonly highlight?: string | undefined;
  readonly testId?: string | undefined;
}

/**
 * Текст с ellipsis и тултипом только при реальном переполнении. Измеряет
 * фактический контент (`scrollWidth > clientWidth`), поэтому помещающийся
 * путь не получает лишнего тултипа.
 */
export function TruncatedText({
  children,
  className,
  highlight,
  testId,
}: TruncatedTextProps): JSX.Element {
  const rootRef = useRef<HTMLSpanElement | null>(null);
  const textRef = useRef<HTMLSpanElement | null>(null);
  const [truncated, setTruncated] = useState(false);

  const updateTruncated = useCallback((): void => {
    const el = textRef.current;
    if (el === null) {
      return;
    }
    setTruncated(el.scrollWidth > el.clientWidth);
  }, []);

  useLayoutEffect(() => {
    updateTruncated();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(updateTruncated);
    const root = rootRef.current;
    if (root !== null && observer !== null) {
      observer.observe(root);
    }
    // ResizeObserver не отслеживает сужение родителя во всех краевых случаях
    // layout-вложенностей; resize окна — простой fallback для диалога.
    window.addEventListener("resize", updateTruncated);

    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", updateTruncated);
    };
  }, [children, className, updateTruncated]);

  const textClassName = className === undefined ? styles.text : `${styles.text} ${className}`;
  const rootClassName = className === undefined ? styles.root : `${styles.root} ${className}`;
  const normalizedHighlight = highlight ?? "";
  const highlightIndex =
    normalizedHighlight === "" || normalizedHighlight.length > children.length
      ? -1
      : children.lastIndexOf(normalizedHighlight);
  const matchedHighlight =
    highlightIndex < 0
      ? ""
      : children.slice(highlightIndex, highlightIndex + normalizedHighlight.length);
  const text =
    highlightIndex < 0 ? (
      <span ref={textRef} className={textClassName} data-testid={testId}>
        {children}
      </span>
    ) : (
      <span ref={textRef} className={textClassName} data-testid={testId}>
        {children.slice(0, highlightIndex)}
        <span className={styles.highlight}>{matchedHighlight}</span>
        {children.slice(highlightIndex + normalizedHighlight.length)}
      </span>
    );

  return (
    <span
      ref={rootRef}
      className={rootClassName}
      data-truncated={truncated ? "true" : "false"}
    >
      {truncated ? (
        <Tooltip label={children} multiline>
          {text}
        </Tooltip>
      ) : (
        text
      )}
    </span>
  );
}
