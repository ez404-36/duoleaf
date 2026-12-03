import type { JSX } from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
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
   * Дополнительный декоративный текст в конце пункта (без скобок), напр.
   * состав групповой цели «2 папки, 1 файл». Рендерится курсивом в скобках
   * после основного текста и исключается из доступного имени пункта.
   */
  readonly detail?: string | undefined;
  /**
   * Декоративная иконка действия, если для пункта есть однозначный визуальный
   * символ. `undefined` — пункт остаётся текстовым: не нужно добавлять
   * неоднозначную иконку ради «одинаковости».
   */
  readonly icon?: JSX.Element;
  /** Действие по клику. Меню закрывается после вызова. */
  readonly onSelect?: () => void;
  /**
   * Вложенные пункты. Родитель становится раскрывающимся: он не закрывает
   * меню, а показывает отдельную плавающую плашку справа.
   */
  readonly children?: readonly ContextMenuItem[];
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
  /** Отдельная fixed-плашка раскрытого подменю (DOM — вне корня меню). */
  const submenuRef = useRef<HTMLDivElement>(null);
  /** Кнопка-родитель, по которой раскрыли текущее подменю. */
  const submenuButtonRef = useRef<HTMLButtonElement>(null);
  /** Ключ единственного раскрытого подменю; `null` — все свернуты. */
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  /** Финальные viewport-координаты плавающей плашки. */
  const [submenuPos, setSubmenuPos] = useState<{ left: number; top: number; side: "right" | "left" }>({
    left: 0,
    top: 0,
    side: "right",
  });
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

  // Подменю — отдельная fixed-плашка: она не влияет на размер корневого меню
  // и ставится рядом с кнопкой-родителем. Если справа нет места, открываем
  // влево; по вертикали всегда удерживаем плашку в viewport.
  useLayoutEffect(() => {
    const button = submenuButtonRef.current;
    const submenu = submenuRef.current;
    if (expandedKey === null || button === null || submenu === null) {
      return;
    }

    const buttonRect = button.getBoundingClientRect();
    const submenuRect = submenu.getBoundingClientRect();
    const gap = 6;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const fitsRight = buttonRect.right + gap + submenuRect.width <= vw - VIEWPORT_EDGE_PADDING;
    const rawLeft = fitsRight
      ? buttonRect.right + gap
      : buttonRect.left - gap - submenuRect.width;
    const rawTop = buttonRect.top;
    const left = Math.max(
      VIEWPORT_EDGE_PADDING,
      Math.min(rawLeft, vw - VIEWPORT_EDGE_PADDING - submenuRect.width),
    );
    const top = Math.max(
      VIEWPORT_EDGE_PADDING,
      Math.min(rawTop, vh - VIEWPORT_EDGE_PADDING - submenuRect.height),
    );
    setSubmenuPos({ left, top, side: fitsRight ? "right" : "left" });
  }, [expandedKey]);

  useEffect(() => {
    const onDocPointer = (e: PointerEvent): void => {
      const target = e.target as Node;
      const insideRoot = rootRef.current !== null && rootRef.current.contains(target);
      const insideSubmenu = submenuRef.current !== null && submenuRef.current.contains(target);
      if (!insideRoot && !insideSubmenu) {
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
      {items.map((item) => {
        if (isSeparator(item)) {
          return (
            <div
              key={item.key}
              role="separator"
              className={styles.separator}
              data-testid={`context-menu-separator-${item.key}`}
            />
          );
        }

        const hasSubmenu = item.children !== undefined && item.children.length > 0;
        const expanded = hasSubmenu && expandedKey === item.key;
        return (
          <div key={item.key} className={styles.itemGroup} data-menu-key={item.key}>
            <button
              type="button"
              role="menuitem"
              className={item.danger === true ? `${styles.item} ${styles.danger}` : styles.item}
              data-testid={`context-menu-${item.key}`}
              aria-label={item.detail !== undefined ? item.label : undefined}
              disabled={item.disabled === true}
              aria-disabled={item.disabled === true}
              {...(hasSubmenu
                ? { "aria-expanded": expanded, "aria-haspopup": "true" as const }
                : {})}
              onClick={(e) => {
                if (hasSubmenu) {
                  submenuButtonRef.current = e.currentTarget;
                  setExpandedKey(expanded ? null : item.key);
                  return;
                }
                item.onSelect?.();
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
              {item.detail !== undefined && (
                <span className={styles.itemDetail} aria-hidden="true">
                  {" "}({item.detail})
                </span>
              )}
              {hasSubmenu && (
                <span className={styles.submenuChevron} aria-hidden="true">
                  ▸
                </span>
              )}
            </button>
            {expanded &&
              item.children !== undefined &&
              createPortal(
                <div
                  ref={submenuRef}
                  className={styles.submenu}
                  role="menu"
                  aria-label={item.label}
                  data-side={submenuPos.side}
                  style={{ left: submenuPos.left, top: submenuPos.top }}
                >
                  {item.children.map((child) => (
                    <button
                      key={child.key}
                      type="button"
                      role="menuitem"
                      className={styles.submenuItem}
                      data-testid={`context-menu-${child.key}`}
                      disabled={child.disabled === true}
                      aria-disabled={child.disabled === true}
                      onClick={() => {
                        child.onSelect?.();
                        onClose();
                      }}
                    >
                      {child.label}
                    </button>
                  ))}
                </div>,
                document.body,
              )}
          </div>
        );
      })}
    </div>
  );
}
