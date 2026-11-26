import type { JSX, MouseEvent as ReactMouseEvent } from "react";
import type { FileEntry } from "@/types/sftp";
import type { RowHandlers } from "@/lib/panelRowHandlers";
import { FileTypeIcon } from "./fileIcon";
import styles from "./FileTiles.module.css";

/** Объединяет CSS-классы, отбрасывая пустые/undefined. */
function cx(...classes: Array<string | undefined | false>): string {
  return classes.filter((c): c is string => Boolean(c)).join(" ");
}

export interface FileTilesProps {
  /** Записи в порядке отображения (уже отфильтрованы и отсортированы). */
  readonly entries: readonly FileEntry[];
  /** Имя записи под курсором (подсветка). */
  readonly cursor: string | null;
  /** Множество выделенных имён. */
  readonly selected: ReadonlySet<string>;
  /** Имена записей, помеченных как «вырезанные» (cut) — затемняются. */
  readonly cutNames?: ReadonlySet<string>;
  /** Размер плиток: маленькие или большие. */
  readonly size: "small" | "large";
  /** Общие обработчики взаимодействия (клик/двойной/ПКМ/DnD). */
  readonly handlers: RowHandlers;
  /** ПКМ по пустому фону сетки (не по плитке): меню директории панели. */
  readonly onBackgroundContextMenu?: ((event: ReactMouseEvent) => void) | undefined;
  /** Суффикс для `data-testid` контейнера (сторона панели). */
  readonly idSuffix: string;
}

/**
 * Режим «плитки»: сетка записей (иконка + имя). Размер плиток —
 * `small`/`large`. Выделение, двойной клик, контекстное меню и DnD работают
 * через общие {@link RowHandlers} (то же поведение, что и в списке/дереве).
 */
export function FileTiles({
  entries,
  cursor,
  selected,
  cutNames,
  size,
  handlers,
  onBackgroundContextMenu,
  idSuffix,
}: FileTilesProps): JSX.Element {
  const {
    onClick,
    onDouble,
    onAuxClick,
    onContextMenu,
    onDragStart,
    dndEnabled,
    allowDrop,
    onDropOnDir,
    onEmptyClick,
  } = handlers;
  return (
    <div
      className={cx(styles.grid, size === "large" ? styles.large : styles.small)}
      data-testid={`panel-tiles-${idSuffix}`}
      role="list"
      onClick={onEmptyClick}
      onContextMenu={onBackgroundContextMenu}
    >
      {entries.map((entry) => {
        const isDir = entry.kind === "directory";
        const isDropDir = dndEnabled && isDir;
        return (
          <div
            key={entry.name}
            role="listitem"
            className={cx(
              styles.tile,
              cursor === entry.name && styles.cursorTile,
              selected.has(entry.name) && styles.selectedTile,
              cutNames?.has(entry.name) === true && styles.cutTile,
            )}
            data-testid={`panel-tile-${entry.name}`}
            aria-selected={selected.has(entry.name)}
            draggable={dndEnabled}
            onDragStart={dndEnabled ? (e) => onDragStart(entry, e) : undefined}
            onDragOver={
              isDropDir
                ? (e) => {
                    if (allowDrop(e)) {
                      e.stopPropagation();
                    }
                  }
                : undefined
            }
            onDrop={isDropDir ? (e) => onDropOnDir(entry, e) : undefined}
            onClick={(e) => {
              e.stopPropagation();
              onClick(entry, e);
            }}
            onDoubleClick={() => onDouble(entry)}
            onAuxClick={(e) => onAuxClick(entry, e)}
            onContextMenu={(e) => onContextMenu(entry, e)}
          >
            <span className={styles.icon}>
              <FileTypeIcon entry={entry} />
            </span>
            <span className={cx(styles.name, isDir && styles.dirName)}>{entry.name}</span>
          </div>
        );
      })}
    </div>
  );
}
