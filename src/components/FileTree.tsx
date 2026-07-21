import type { JSX } from "react";
import type { FileEntry } from "@/types/sftp";
import type { RowHandlers } from "@/lib/panelRowHandlers";
import type { SortState } from "@/lib/fileSort";
import { filterHidden, sortEntries } from "@/lib/fileSort";
import { joinPath } from "@/lib/fsPath";
import { useSettings } from "@/settings/useSettings";
import type { FileTreeController } from "@/hooks/useFileTree";
import { FileTypeIcon } from "./fileIcon";
import styles from "./FileTree.module.css";

/** Объединяет CSS-классы, отбрасывая пустые/undefined. */
function cx(...classes: Array<string | undefined | false>): string {
  return classes.filter((c): c is string => Boolean(c)).join(" ");
}

export interface FileTreeProps {
  /** Записи корневой директории (уже отфильтрованы и отсортированы). */
  readonly rootEntries: readonly FileEntry[];
  /** Абсолютный путь корневой директории панели. */
  readonly rootPath: string;
  /** Состояние сортировки — применяется к детям для консистентного порядка. */
  readonly sort: SortState;
  /** Контроллер разворачивания/ленивой загрузки узлов ({@link useFileTree}). */
  readonly tree: FileTreeController;
  /** Имя записи под курсором (подсветка) — сопоставляется по basename. */
  readonly cursor: string | null;
  /** Множество выделенных имён (по basename). */
  readonly selected: ReadonlySet<string>;
  /** Имена корневых записей, помеченных как «вырезанные» (cut) — затемняются. */
  readonly cutNames?: ReadonlySet<string>;
  /** Общие обработчики взаимодействия (клик/двойной/ПКМ/DnD). */
  readonly handlers: RowHandlers;
  /** Суффикс для `data-testid` контейнера (сторона панели). */
  readonly idSuffix: string;
}

/** Плоский узел дерева для рендера (запись + путь + глубина). */
interface FlatNode {
  readonly entry: FileEntry;
  readonly path: string;
  readonly depth: number;
}

/**
 * Разворачивает дерево в плоский список видимых узлов (DFS). Дети берутся из
 * контроллера дерева и сортируются тем же `sort`, что и корень. Разворачиваются
 * только развёрнутые директории с уже загруженными детьми.
 */
function flatten(
  rootEntries: readonly FileEntry[],
  rootPath: string,
  sort: SortState,
  tree: FileTreeController,
  showHidden: boolean,
  foldersFirst: boolean,
): FlatNode[] {
  const out: FlatNode[] = [];
  const walk = (entries: readonly FileEntry[], parentPath: string, depth: number): void => {
    for (const entry of entries) {
      const path = joinPath(parentPath, entry.name);
      out.push({ entry, path, depth });
      if (entry.kind === "directory" && tree.isExpanded(path)) {
        const state = tree.nodeState(path);
        if (state?.children != null) {
          const children = sortEntries(filterHidden(state.children, showHidden), sort, foldersFirst);
          walk(children, path, depth + 1);
        }
      }
    }
  };
  walk(rootEntries, rootPath, 0);
  return out;
}

/**
 * Режим «дерево»: разворачиваемая иерархия директорий с ленивой загрузкой
 * поддиректорий. Двойной клик по файлу открывает его (через общие
 * {@link RowHandlers}), по директории — разворачивает/сворачивает узел (чтобы
 * дерево не «схлопывалось» навигацией). Выделение, ПКМ и DnD — общие с другими
 * режимами.
 */
export function FileTree({
  rootEntries,
  rootPath,
  sort,
  tree,
  cursor,
  selected,
  cutNames,
  handlers,
  idSuffix,
}: FileTreeProps): JSX.Element {
  const { t, showHidden, foldersFirst } = useSettings();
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
  // rootEntries приходят уже отфильтрованными/отсортированными (panel.sortedEntries);
  // showHidden/foldersFirst нужны здесь только для лениво загруженных детей.
  const nodes = flatten(rootEntries, rootPath, sort, tree, showHidden, foldersFirst);

  return (
    <ul className={styles.tree} data-testid={`panel-tree-${idSuffix}`} onClick={onEmptyClick}>
      {nodes.map(({ entry, path, depth }) => {
        const isDir = entry.kind === "directory";
        const isDropDir = dndEnabled && isDir;
        const expanded = isDir && tree.isExpanded(path);
        const state = isDir ? tree.nodeState(path) : undefined;
        return (
          <li
            key={path}
            className={cx(
              styles.row,
              cursor === entry.name && styles.cursorRow,
              selected.has(entry.name) && styles.selectedRow,
              // Затемняем только корневые cut-записи (cutNames — по basename
              // корня cut-директории; глубокие узлы не должны совпадать случайно).
              depth === 0 && cutNames?.has(entry.name) === true && styles.cutRow,
            )}
            style={{ paddingLeft: `calc(var(--space-4) + ${depth} * var(--space-4))` }}
            data-testid={`panel-tree-row-${entry.name}`}
            aria-selected={selected.has(entry.name)}
            aria-expanded={isDir ? expanded : undefined}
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
            onDoubleClick={() => {
              if (isDir) {
                tree.toggle(path);
              } else {
                onDouble(entry);
              }
            }}
            onAuxClick={(e) => onAuxClick(entry, e)}
            onContextMenu={(e) => onContextMenu(entry, e)}
          >
            {isDir ? (
              <button
                type="button"
                className={styles.twisty}
                aria-label={t(expanded ? "tree.collapse" : "tree.expand", { name: entry.name })}
                data-testid={`panel-tree-twisty-${entry.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  tree.toggle(path);
                }}
              >
                <span aria-hidden="true">{expanded ? "▾" : "▸"}</span>
              </button>
            ) : (
              <span className={styles.twistySpacer} aria-hidden="true" />
            )}
            <span className={styles.icon}>
              <FileTypeIcon entry={entry} />
            </span>
            <span className={cx(styles.name, isDir && styles.dirName)}>{entry.name}</span>
            {state?.loading === true && <span className={styles.hint}>…</span>}
            {state?.error != null && (
              <span className={styles.error} role="alert">
                {state.error}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
