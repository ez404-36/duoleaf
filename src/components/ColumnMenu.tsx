import type { JSX } from "react";
import { useEffect, useRef, useState } from "react";
import type { ColumnConfig, ColumnKey } from "@/lib/columns";
import { TOGGLEABLE_COLUMNS } from "@/lib/columns";
import { useSettings } from "@/settings/useSettings";
import type { MessageKey } from "@/i18n";
import { Tooltip } from "@/ui/Tooltip";
import styles from "./ColumnMenu.module.css";

export interface ColumnMenuProps {
  /** Текущая конфигурация колонок (для отметок видимости). */
  readonly config: ColumnConfig;
  /** Переключатель видимости колонки. */
  readonly onToggle: (col: Exclude<ColumnKey, "name">) => void;
}

const LABEL_KEY: Record<Exclude<ColumnKey, "name">, MessageKey> = {
  size: "column.size",
  perms: "column.perms",
  mtime: "column.mtime",
};

/**
 * Кастомное мини-меню включения/выключения колонок панели. Кнопка-триггер
 * открывает popover со списком чекбоксов. Escape и клик вне закрывают.
 * Нативный `<select>` не используется (UI-конвенции).
 */
export function ColumnMenu({ config, onToggle }: ColumnMenuProps): JSX.Element {
  const { t } = useSettings();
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

  return (
    <div ref={rootRef} className={styles.root}>
      <Tooltip label={t("column.menu.open")}>
        <button
          type="button"
          className={styles.trigger}
          aria-label={t("column.menu.open")}
          aria-haspopup="true"
          aria-expanded={open}
          data-testid="column-menu-trigger"
          onClick={(e) => {
            e.stopPropagation();
            setOpen((v) => !v);
          }}
        >
          ⋮
        </button>
      </Tooltip>
      {open && (
        <div className={styles.menu} role="menu" data-testid="column-menu">
          <span className={styles.menuTitle}>{t("column.menu.title")}</span>
          {TOGGLEABLE_COLUMNS.map((col) => {
            const key = col as Exclude<ColumnKey, "name">;
            return (
              <label key={col} className={styles.item}>
                <input
                  type="checkbox"
                  checked={config.visibility[key]}
                  data-testid={`column-toggle-${col}`}
                  onChange={(e) => {
                    e.stopPropagation();
                    onToggle(key);
                  }}
                />
                <span>{t(LABEL_KEY[key])}</span>
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}
