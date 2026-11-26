import type {
  DragEvent as ReactDragEvent,
  JSX,
  MouseEvent as ReactMouseEvent,
} from "react";
import type { FileEntry } from "@/types/sftp";
import type { RowHandlers } from "@/lib/panelRowHandlers";
import type { SortState } from "@/lib/fileSort";
import { filterHidden, sortEntries } from "@/lib/fileSort";
import { joinPath, parentPath } from "@/lib/fsPath";
import { fsErrorText } from "@/lib/fsErrorText";
import { useSettings } from "@/settings/useSettings";
import type { FileTreeController } from "@/hooks/useFileTree";
import { FileTypeIcon } from "./fileIcon";
import styles from "./FileTree.module.css";

/** Объединяет CSS-классы, отбрасывая пустые/undefined. */
function cx(...classes: Array<string | undefined | false>): string {
  return classes.filter((c): c is string => Boolean(c)).join(" ");
}

export interface FileTreeProps {
  /**
   * Абсолютный путь ТЕКУЩЕЙ директории панели (`panel.path`) — не путать с
   * {@link FileTreeController.rootPath} (корень ФС источника, откуда строится
   * всё дерево). Определяет, какие узлы дерева «активны» — только записи,
   * лежащие непосредственно в этой директории, поддерживают выделение/курсор/
   * ПКМ/перетаскивание наружу (см. документацию компонента).
   */
  readonly currentPath: string;
  /** Состояние сортировки — применяется к детям каждого узла. */
  readonly sort: SortState;
  /** Контроллер разворачивания/ленивой загрузки узлов ({@link useFileTree}). */
  readonly tree: FileTreeController;
  /** Имя записи под курсором (подсветка) — только для записей текущей директории. */
  readonly cursor: string | null;
  /** Множество выделенных имён — только для записей текущей директории. */
  readonly selected: ReadonlySet<string>;
  /** Имена записей текущей директории, помеченных как «вырезанные» (cut). */
  readonly cutNames?: ReadonlySet<string>;
  /**
   * Общие обработчики взаимодействия (клик/двойной/ПКМ/DnD) — применяются
   * ТОЛЬКО к узлам, лежащим в {@link currentPath} (та же логика, что и в
   * списке/плитках). Для узлов вне текущей директории они реализуют неявный
   * контекст «путь = panel.path», который был бы неверен для остальной части
   * дерева (клик по ним — см. {@link onSelectOutside}).
   */
  readonly handlers: RowHandlers;
  /**
   * Навигация панели на произвольный путь дерева — вызывается двойным кликом
   * по узлу вне текущей директории (по директории — сразу на неё; по файлу —
   * на его родительскую директорию, чтобы сделать её текущей и уже там
   * работать с файлом как обычно). Двойной клик по узлам ВНУТРИ текущей
   * директории продолжает использовать {@link handlers.onDouble} (без
   * изменений — открытие файла/переход в поддиректорию с тем же поведением,
   * что и в списке).
   */
  readonly onNavigate: (path: string) => void;
  /**
   * Одиночный клик по узлу ВНЕ текущей директории (директория, где он
   * реально лежит) — делает `targetDir` (родитель узла) текущей директорией
   * панели и выделяет сам узел (`entry`) там, как будто пользователь только
   * что перешёл в неё и кликнул по этой записи. `targetDir` уже вычислен
   * компонентом ({@link parentPath} от абсолютного пути узла) — вызывающий
   * код не должен пересчитывать его самостоятельно.
   *
   * Модификаторы клавиатуры (Ctrl/Shift) намеренно НЕ учитываются: навигация
   * в другую директорию безусловно сбрасывает предыдущее выделение панели
   * (см. `usePanel.navigateTo`/`loadPath`), поэтому там ещё нет ни якоря
   * диапазона, ни существующего выделения, с которым можно было бы объединить
   * Shift/Ctrl-клик — оба модификатора неотличимы от обычного клика в этой
   * ситуации. Диапазонное/накопительное выделение остаётся возможным только
   * для повторных кликов ВНУТРИ уже открытой директории (через
   * {@link handlers.onClick}, когда узел уже `inCwd`).
   */
  readonly onSelectOutside: (targetDir: string, entry: FileEntry) => void;
  /**
   * Drop перетащенных записей на узел-директорию по её АБСОЛЮТНОМУ пути — в
   * отличие от {@link handlers.onDropOnDir} (неявно джойнит с `panel.path`,
   * верно только для узлов текущей директории), работает для ЛЮБОГО видимого
   * узла-директории дерева независимо от глубины/расположения.
   */
  readonly onDropAt: (path: string, e: ReactDragEvent) => void;
  /** ПКМ по пустому фону дерева (не по узлу): меню директории панели. */
  readonly onBackgroundContextMenu?: ((event: ReactMouseEvent) => void) | undefined;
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
 * Разворачивает дерево в плоский список видимых узлов (DFS), начиная от
 * корня ФС источника ({@link FileTreeController.rootPath}) — не от текущей
 * директории панели (см. документацию {@link useFileTree}). Дети берутся из
 * контроллера дерева и сортируются тем же `sort`. Разворачиваются только
 * развёрнутые директории с уже загруженными детьми.
 */
function flatten(
  tree: FileTreeController,
  sort: SortState,
  showHidden: boolean,
  foldersFirst: boolean,
): FlatNode[] {
  const out: FlatNode[] = [];
  const walk = (entries: readonly FileEntry[], parentDir: string, depth: number): void => {
    const sorted = sortEntries(filterHidden(entries, showHidden), sort, foldersFirst);
    for (const entry of sorted) {
      const path = joinPath(parentDir, entry.name);
      out.push({ entry, path, depth });
      if (entry.kind === "directory" && tree.isExpanded(path)) {
        const state = tree.nodeState(path);
        if (state?.children != null) {
          walk(state.children, path, depth + 1);
        }
      }
    }
  };
  const rootState = tree.nodeState(tree.rootPath);
  if (rootState?.children != null) {
    walk(rootState.children, tree.rootPath, 0);
  }
  return out;
}

/**
 * Режим «дерево»: разворачиваемая иерархия ВСЕЙ файловой системы источника
 * панели (от корня `/` или `C:\`/`\\server\share` — {@link useFileTree}), а
 * не только поддерева текущей директории — иначе из дерева было бы
 * невозможно перейти куда-либо за пределы текущего каталога.
 *
 * Узлы, лежащие НЕПОСРЕДСТВЕННО в текущей директории панели (`currentPath`),
 * полностью интерактивны — выделение (клик/Ctrl/Shift), контекстное меню,
 * перетаскивание НАРУЖУ и открытие/переход по двойному клику работают так же,
 * как в списке/плитках (общие {@link RowHandlers}). Остальные узлы (предки
 * текущей директории и другие развёрнутые ветви) выделяются одиночным кликом
 * ТОЖЕ (см. {@link onSelectOutside}) — клик переводит панель в директорию, где
 * реально лежит узел, и выделяет его там (без модификаторов — см. документацию
 * {@link onSelectOutside}, почему Ctrl/Shift там неотличимы от обычного
 * клика). ПКМ и перетаскивание ИЗ них по-прежнему отключены
 * (`draggable=false`) — эти операции неявно завязаны на «текущую директорию»
 * панели и были бы некорректны, пока переход ещё не случился. Двойной клик по
 * директории вне cwd делает её текущей ({@link onNavigate}), по файлу —
 * делает текущей его родительскую директорию (открыть сам файл можно будет
 * уже оттуда, как обычную запись текущей директории). Drop ЦЕЛЬЮ — можно на
 * ЛЮБОЙ видимый узел-директорию независимо от расположения ({@link onDropAt},
 * без привязки к `panel.path`).
 *
 * Узел, соответствующий самой текущей директории, подсвечивается отдельным
 * классом (`currentDirRow`) — ориентир «где я нахожусь» в полном дереве.
 */
export function FileTree({
  currentPath,
  sort,
  tree,
  cursor,
  selected,
  cutNames,
  handlers,
  onNavigate,
  onSelectOutside,
  onDropAt,
  onBackgroundContextMenu,
  idSuffix,
}: FileTreeProps): JSX.Element {
  const { t, showHidden, foldersFirst } = useSettings();
  const { onAuxClick, onContextMenu, onDragStart, dndEnabled, allowDrop, onEmptyClick } = handlers;
  const nodes = flatten(tree, sort, showHidden, foldersFirst);
  const rootState = tree.nodeState(tree.rootPath);

  if (rootState === undefined || rootState.loading) {
    return (
      <div
        className={styles.rootState}
        data-testid={`panel-tree-${idSuffix}`}
        onClick={onEmptyClick}
      >
        {t("viewer.loading")}
      </div>
    );
  }
  if (rootState.error != null) {
    return (
      <div
        className={cx(styles.rootState, styles.rootError)}
        role="alert"
        data-testid={`panel-tree-${idSuffix}`}
        onClick={onEmptyClick}
      >
        {fsErrorText(rootState.error, t)}
      </div>
    );
  }

  return (
    <ul
      className={styles.tree}
      data-testid={`panel-tree-${idSuffix}`}
      onClick={onEmptyClick}
      onContextMenu={onBackgroundContextMenu}
    >
      {nodes.map(({ entry, path, depth }) => {
        const isDir = entry.kind === "directory";
        const inCwd = parentPath(path) === currentPath;
        const isCurrentDir = isDir && path === currentPath;
        const isDropDir = dndEnabled && isDir;
        const draggable = dndEnabled && inCwd;
        const expanded = isDir && tree.isExpanded(path);
        const state = isDir ? tree.nodeState(path) : undefined;
        return (
          <li
            key={path}
            className={cx(
              styles.row,
              inCwd && cursor === entry.name && styles.cursorRow,
              inCwd && selected.has(entry.name) && styles.selectedRow,
              inCwd && cutNames?.has(entry.name) === true && styles.cutRow,
              isCurrentDir && styles.currentDirRow,
            )}
            style={{ paddingLeft: `calc(var(--space-4) + ${depth} * var(--space-4))` }}
            data-testid={`panel-tree-row-${entry.name}`}
            aria-selected={inCwd && selected.has(entry.name)}
            aria-current={isCurrentDir ? "true" : undefined}
            aria-expanded={isDir ? expanded : undefined}
            draggable={draggable}
            onDragStart={draggable ? (e) => onDragStart(entry, e) : undefined}
            onDragOver={
              isDropDir
                ? (e) => {
                    if (allowDrop(e)) {
                      e.stopPropagation();
                    }
                  }
                : undefined
            }
            onDrop={
              isDropDir
                ? (e) => {
                    if (!allowDrop(e)) {
                      return;
                    }
                    e.stopPropagation();
                    onDropAt(path, e);
                  }
                : undefined
            }
            onClick={(e) => {
              e.stopPropagation();
              if (inCwd) {
                handlers.onClick(entry, e);
              } else {
                onSelectOutside(parentPath(path), entry);
              }
            }}
            onDoubleClick={() => {
              if (isDir) {
                onNavigate(path);
              } else if (inCwd) {
                handlers.onDouble(entry);
              } else {
                onNavigate(parentPath(path));
              }
            }}
            onAuxClick={inCwd ? (e) => onAuxClick(entry, e) : undefined}
            onContextMenu={(e) => {
              if (inCwd) {
                onContextMenu(entry, e);
              } else {
                e.preventDefault();
              }
            }}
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
                {fsErrorText(state.error, t)}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
