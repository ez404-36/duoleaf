import type { JSX } from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import styles from "./ContextMenu.module.css";

/** Отступ от края viewport при сдвиге меню, чтобы не прилипало к границе. */
const VIEWPORT_EDGE_PADDING = 4;

/** Один пункт контекстного меню. */
export interface ContextMenuItem {
  /** Уникальный ключ (используется в `data-testid`). */
  readonly key: string;
  /** Текст пункта (уже локализован). */
  readonly label: string;
  /**
   * Декоративная иконка действия, если для пункта есть однозначный визуальный
   * символ. `undefined` — пункт остаётся текстовым: не нужно добавлять
   * неоднозначную иконку ради «одинаковости».
   */
  readonly icon?: JSX.Element;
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

/** Горизонтальный разделитель между смысловыми группами меню. */
export interface ContextMenuSeparator {
  /** Уникальный ключ (используется в `data-testid`). */
  readonly key: string;
  /** Discriminant: объект не является кликабельным пунктом. */
  readonly separator: true;
}

/** Элемент контекстного меню: действие или горизонтальный разделитель. */
export type ContextMenuEntry = ContextMenuItem | ContextMenuSeparator;

function isSeparator(item: ContextMenuEntry): item is ContextMenuSeparator {
  return "separator" in item && item.separator === true;
}

export interface ContextMenuProps {
  /** Экранные координаты открытия (обычно `e.clientX`/`e.clientY` ПКМ-клика). */
  readonly x: number;
  readonly y: number;
  /** Пункты меню сверху вниз. */
  readonly items: readonly ContextMenuEntry[];
  /** Закрытие меню (Escape, клик вне, клик по пункту). */
  readonly onClose: () => void;
}

/**
 * Кастомное контекстное меню (замена системного, запрещённого
 * UI-конвенциями). Позиционируется абсолютно в переданных координатах, с
 * коррекцией, если меню не помещается у правого/нижнего края viewport (см.
 * {@link VIEWPORT_EDGE_PADDING}) — аналогично защите от переполнения в
 * {@link Tooltip}. Escape и клик вне меню закрывают его; клик по пункту
 * выполняет действие и закрывает меню. Пункт с `disabled: true` не кликабелен
 * (нативный `disabled`-атрибут кнопки) — действие не выполняется, меню
 * остаётся открытым.
 */
export function ContextMenu({ x, y, items, onClose }: ContextMenuProps): JSX.Element {
  const rootRef = useRef<HTMLDivElement>(null);
  // Скорректированные координаты, удерживающие меню внутри viewport.
  // Изначально равны переданным — до измерения меню рендерится в них, затем
  // useLayoutEffect может сдвинуть до первой отрисовки на экране (без моргания).
  const [pos, setPos] = useState({ left: x, top: y });

  useLayoutEffect(() => {
    const menu = rootRef.current;
    if (menu === null) {
      setPos({ left: x, top: y });
      return;
    }
    const rect = menu.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = x;
    let top = y;
    if (left + rect.width > vw - VIEWPORT_EDGE_PADDING) {
      left = Math.max(VIEWPORT_EDGE_PADDING, vw - VIEWPORT_EDGE_PADDING - rect.width);
    }
    if (top + rect.height > vh - VIEWPORT_EDGE_PADDING) {
      top = Math.max(VIEWPORT_EDGE_PADDING, vh - VIEWPORT_EDGE_PADDING - rect.height);
    }
    setPos({ left, top });
  }, [x, y]);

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
      style={{ left: pos.left, top: pos.top }}
      onClick={(e) => e.stopPropagation()}
    >
      {items.map((item) =>
        isSeparator(item) ? (
          <div
            key={item.key}
            role="separator"
            className={styles.separator}
            data-testid={`context-menu-separator-${item.key}`}
          />
        ) : (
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
            {item.icon !== undefined && (
              <span
                className={styles.itemIcon}
                aria-hidden="true"
                data-testid={`context-menu-icon-${item.key}`}
              >
                {item.icon}
              </span>
            )}
            {item.label}
          </button>
        ),
      )}
    </div>
  );
}
