import type { JSX } from "react";
import { useEffect, useRef } from "react";
import styles from "./ContextMenu.module.css";

/** Один пункт контекстного меню. */
export interface ContextMenuItem {
  /** Уникальный ключ (используется в `data-testid`). */
  readonly key: string;
  /** Текст пункта (уже локализован). */
  readonly label: string;
  /** Действие по клику. Меню закрывается после вызова. */
  readonly onSelect: () => void;
  /** Опасное действие (безвозвратное удаление) — акцент в danger-цвет. */
  readonly danger?: boolean;
  /**
   * Пункт недоступен (напр. нет права записи в родительскую директорию для
   * удаления/переименования). Кнопка получает нативный `disabled`, поэтому
   * `onSelect` не вызывается и меню не закрывается по клику.
   */
  readonly disabled?: boolean;
}

export interface ContextMenuProps {
  /** Экранные координаты открытия (обычно `e.clientX`/`e.clientY` ПКМ-клика). */
  readonly x: number;
  readonly y: number;
  /** Пункты меню сверху вниз. */
  readonly items: readonly ContextMenuItem[];
  /** Закрытие меню (Escape, клик вне, клик по пункту). */
  readonly onClose: () => void;
}

/**
 * Кастомное контекстное меню (замена системного, запрещённого
 * UI-конвенциями). Позиционируется абсолютно в переданных координатах.
 * Escape и клик вне меню закрывают его; клик по пункту выполняет действие и
 * закрывает меню. Пункт с `disabled: true` не кликабелен (нативный
 * `disabled`-атрибут кнопки) — действие не выполняется, меню остаётся открытым.
 */
export function ContextMenu({ x, y, items, onClose }: ContextMenuProps): JSX.Element {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocPointer = (e: PointerEvent): void => {
      if (rootRef.current !== null && !rootRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    // pointerdown вместо click — закрывает раньше, чем сработает клик по
    // строке панели под меню (та же конвенция, что ColumnMenu).
    document.addEventListener("pointerdown", onDocPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDocPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  return (
    <div
      ref={rootRef}
      className={styles.menu}
      role="menu"
      data-testid="context-menu"
      style={{ left: x, top: y }}
      onClick={(e) => e.stopPropagation()}
    >
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          role="menuitem"
          className={item.danger === true ? `${styles.item} ${styles.danger}` : styles.item}
          data-testid={`context-menu-${item.key}`}
          disabled={item.disabled === true}
          aria-disabled={item.disabled === true}
          onClick={() => {
            item.onSelect();
            onClose();
          }}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
