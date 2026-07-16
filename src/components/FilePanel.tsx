import type { JSX } from "react";
import type { FileEntry } from "@/types/sftp";
import type { PanelController } from "@/hooks/usePanel";
import type { SortKey } from "@/lib/fileSort";
import { formatMtime, formatPermissions, formatSize } from "@/lib/fileSort";
import { describeSource } from "@/types/panel";
import styles from "./FilePanel.module.css";

/** Объединяет CSS-классы, отбрасывая пустые/undefined. */
function cx(...classes: Array<string | undefined | false>): string {
  return classes.filter((c): c is string => Boolean(c)).join(" ");
}

export interface FilePanelProps {
  /** Контроллер состояния панели. */
  readonly panel: PanelController;
  /** Активна ли панель (для подсветки). */
  readonly active: boolean;
  /** Панель получила фокус (клик по любой её части). */
  readonly onActivate: () => void;
  /** Двойной клик/Enter по файлу (не директории) — напр. открыть F3. */
  readonly onOpenFile?: (entry: FileEntry) => void;
}

const COLUMNS: ReadonlyArray<{ key: SortKey; label: string }> = [
  { key: "name", label: "Имя" },
  { key: "size", label: "Размер" },
  { key: "kind", label: "Права" },
  { key: "mtime", label: "Изменён" },
];

export function FilePanel({ panel, active, onActivate, onOpenFile }: FilePanelProps): JSX.Element {
  const activate = (): void => {
    if (!active) {
      onActivate();
    }
  };

  const onRowClick = (entry: FileEntry): void => {
    activate();
    panel.setCursor(entry.name);
    panel.toggleSelected(entry.name);
  };

  const onRowDouble = (entry: FileEntry): void => {
    if (entry.kind === "directory") {
      void panel.navigateInto(entry);
    } else {
      onOpenFile?.(entry);
    }
  };

  return (
    <section
      className={cx(styles.panel, active && styles.active)}
      data-testid={`file-panel-${panel.source.kind}`}
      aria-label={`Панель: ${describeSource(panel.source)}`}
      onClick={activate}
    >
      <div className={styles.header}>
        <span className={styles.pathText} data-testid="panel-path">
          {panel.path}
        </span>
      </div>
      <div className={styles.columns}>
        {COLUMNS.map((col) => (
          <button
            key={col.key}
            type="button"
            className={styles.colButton}
            onClick={(e) => {
              e.stopPropagation();
              panel.setSort(col.key);
            }}
          >
            {col.label}
            {panel.sort.key === col.key ? (panel.sort.dir === "asc" ? " ↑" : " ↓") : ""}
          </button>
        ))}
      </div>

      {panel.error !== null && (
        <div className={styles.error} role="alert">
          {panel.error}
        </div>
      )}

      {panel.loading && panel.entries.length === 0 ? (
        <div className={styles.loading}>Загрузка…</div>
      ) : panel.sortedEntries.length === 0 && panel.error === null ? (
        <div className={styles.empty}>Директория пуста.</div>
      ) : (
        <ul className={styles.list}>
          {panel.sortedEntries.map((entry) => {
            const isDir = entry.kind === "directory";
            return (
              <li
                key={entry.name}
                className={cx(
                  styles.row,
                  panel.cursor === entry.name && styles.cursorRow,
                  panel.selected.has(entry.name) && styles.selectedRow,
                )}
                data-testid={`panel-row-${entry.name}`}
                aria-selected={panel.selected.has(entry.name)}
                onClick={(e) => {
                  e.stopPropagation();
                  onRowClick(entry);
                }}
                onDoubleClick={() => onRowDouble(entry)}
              >
                <span className={cx(styles.name, isDir && styles.dirName)}>
                  {isDir ? "/" : ""}
                  {entry.name}
                </span>
                <span className={styles.mono}>{formatSize(entry.size, isDir)}</span>
                <span className={styles.mono}>{formatPermissions(entry.permissions)}</span>
                <span className={styles.mono}>{formatMtime(entry.mtime)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
