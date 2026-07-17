import type {
  CSSProperties,
  DragEvent as ReactDragEvent,
  JSX,
  MouseEvent as ReactMouseEvent,
} from "react";
import { useState } from "react";
import type { FileEntry } from "@/types/sftp";
import type { PanelController } from "@/hooks/usePanel";
import type { DragEntry, DragPayload } from "@/lib/dragPayload";
import { DRAG_MIME, decodeDragPayload, encodeDragPayload } from "@/lib/dragPayload";
import { joinPath } from "@/lib/fsPath";
import { usePanelColumns } from "@/hooks/usePanelColumns";
import { useColumnResize } from "@/hooks/useColumnResize";
import type { ColumnKey } from "@/lib/columns";
import { gridTemplate, isToggleable, sortKeyForColumn, visibleColumns } from "@/lib/columns";
import { formatMtime, formatPermissions, formatSize } from "@/lib/fileSort";
import type { PanelSource } from "@/types/panel";
import { describeSource } from "@/types/panel";
import { useSettings } from "@/settings/useSettings";
import type { MessageKey } from "@/i18n";
import type { ListDir } from "@/hooks/usePathSuggestions";
import type { CountDir } from "@/hooks/useDirCounts";
import { useDirCounts } from "@/hooks/useDirCounts";
import { ColumnMenu } from "./ColumnMenu";
import { PathInput } from "./PathInput";
import { PanelActionsBar } from "./PanelActionsBar";
import type { PanelActions } from "./PanelActionsBar";
import { ContextMenu } from "./ContextMenu";
import type { ContextMenuItem } from "./ContextMenu";
import { HostSelector } from "./HostSelector";
import styles from "./FilePanel.module.css";

/** Объединяет CSS-классы, отбрасывая пустые/undefined. */
function cx(...classes: Array<string | undefined | false>): string {
  return classes.filter((c): c is string => Boolean(c)).join(" ");
}

/** Листер-заглушка: когда `listDir` не задан, подсказки просто пусты. */
const emptyListDir: ListDir = () => Promise.resolve([]);

export interface FilePanelProps {
  /** Контроллер состояния панели. */
  readonly panel: PanelController;
  /** Активна ли панель (для подсветки). */
  readonly active: boolean;
  /** Панель получила фокус (клик по любой её части). */
  readonly onActivate: () => void;
  /** Двойной клик/Enter по файлу (не директории) — напр. открыть F3. */
  readonly onOpenFile?: (entry: FileEntry) => void;
  /**
   * Листер директории для автодополнения строки пути (привязан к источнику
   * панели). Если не задан — строка пути работает без подсказок.
   */
  readonly listDir?: ListDir;
  /**
   * Уникальный суффикс для id/testid строки пути. В двухпанельном менеджере —
   * сторона (`left`/`right`), т.к. обе панели могут иметь один источник. По
   * умолчанию — вид источника (для одиночного рендера/тестов).
   */
  readonly idSuffix?: string;
  /**
   * Действия тулбара панели (mkdir/copy/move/delete), уже привязанные к своей
   * стороне. Если не заданы — тулбар не рендерится (одиночный рендер/тесты).
   */
  readonly actions?: PanelActions;
  /**
   * Копирование перетащенных записей в директорию `targetDir` этой панели
   * (drop-приёмник). Если не задан — DnD-приём отключён. Возвращается менеджером
   * (мост к `copyEntries`). Перетаскивание всегда копирует (copy-only).
   */
  readonly onDropEntries?: (targetDir: string, payload: DragPayload) => void;
  /**
   * Строит пункты контекстного меню (ПКМ) для записи. Если не задан —
   * контекстное меню не открывается (одиночный рендер/тесты). Клик ПКМ по
   * записи, не входящей в текущее выделение, сначала делает её единственным
   * выделением (как в проводниках ОС), затем строит меню для новой цели.
   */
  readonly contextMenuItems?: (entry: FileEntry) => readonly ContextMenuItem[];
  /**
   * Считает количество записей в поддиректории (привязано к источнику
   * панели). Если не задан — колонка «Размер» директорий показывает `<DIR>`
   * (как раньше). Вызывается лениво, точечно для каждой видимой директории
   * (не при листинге — см. `useDirCounts`).
   */
  readonly countDir?: CountDir;
  /**
   * Смена источника панели (local ↔ SSH-хост) через хост-селектор,
   * рендерящийся над тулбаром. Если не задан — селектор не отображается.
   */
  readonly onSourceChange?: (source: PanelSource) => void;
}

const COLUMN_LABEL: Record<ColumnKey, MessageKey> = {
  name: "column.name",
  size: "column.size",
  perms: "column.perms",
  mtime: "column.mtime",
};

/**
 * Значение ячейки строки для заданной колонки. Для колонки «Размер» у
 * директории показывает количество объектов внутри (если уже посчитано
 * `useDirCounts`), иначе `<DIR>` — не блокирует рендер ожиданием счётчика.
 */
function cellValue(
  entry: FileEntry,
  col: ColumnKey,
  isDir: boolean,
  dirItemCount: number | undefined,
  itemCountLabel: (count: number) => string,
): string {
  switch (col) {
    case "name":
      return `${isDir ? "/" : ""}${entry.name}`;
    case "size":
      if (isDir && dirItemCount !== undefined) {
        return itemCountLabel(dirItemCount);
      }
      return formatSize(entry.size, isDir);
    case "perms":
      return formatPermissions(entry.permissions);
    case "mtime":
      return formatMtime(entry.mtime);
  }
}

export function FilePanel({
  panel,
  active,
  onActivate,
  onOpenFile,
  listDir,
  idSuffix,
  actions,
  onDropEntries,
  contextMenuItems,
  countDir,
  onSourceChange,
}: FilePanelProps): JSX.Element {
  const { t } = useSettings();
  const columns = usePanelColumns(panel.source);
  const { onResizeStart } = useColumnResize(columns.resize);
  // Имя директории под курсором при перетаскивании (для подсветки drop-таргета).
  // `null` = таргет — тело списка (текущая директория панели).
  const [dropTarget, setDropTarget] = useState<string | null | undefined>(undefined);
  // Открытое контекстное меню (координаты + запись-цель). `null` = закрыто.
  const [contextMenu, setContextMenu] = useState<{
    readonly x: number;
    readonly y: number;
    readonly entry: FileEntry;
  } | null>(null);

  const cols = visibleColumns(columns.config);
  const gridStyle: CSSProperties = { gridTemplateColumns: gridTemplate(columns.config) };
  const dndEnabled = onDropEntries !== undefined;

  // Ленивый подсчёт числа объектов для видимых директорий (колонка «Размер»).
  const visibleDirNames = cols.includes("size")
    ? panel.sortedEntries.filter((e) => e.kind === "directory").map((e) => e.name)
    : [];
  const dirCounts = useDirCounts(countDir, panel.path, visibleDirNames);
  const itemCountLabel = (count: number): string => t("column.itemCount", { count });

  const activate = (): void => {
    if (!active) {
      onActivate();
    }
  };

  // Выделение по клику — конвенция проводников ОС:
  // - обычный клик: заменяет выделение этой записью (fix бага — раньше клик
  //   по новой записи не снимал выделение с предыдущей, т.к. использовался
  //   toggle);
  // - Ctrl+клик: выделяет/снимает только эту запись, не трогая остальные;
  // - Shift+клик: диапазон от последней одиночной точки (якоря) до этой записи;
  // - Ctrl+Shift+клик: диапазон, добавляемый к текущему выделению (не заменяет).
  const onRowClick = (entry: FileEntry, e: ReactMouseEvent): void => {
    activate();
    panel.setCursor(entry.name);
    if (e.shiftKey) {
      panel.selectRange(entry.name, e.ctrlKey || e.metaKey);
    } else if (e.ctrlKey || e.metaKey) {
      panel.toggleSelected(entry.name);
    } else {
      panel.selectOnly(entry.name);
    }
  };

  const onRowDouble = (entry: FileEntry): void => {
    if (entry.kind === "directory") {
      void panel.navigateInto(entry);
    } else {
      onOpenFile?.(entry);
    }
  };

  // ПКМ по записи: если запись не входит в текущее выделение — заменяет
  // выделение ею (как в проводниках ОС, где ПКМ по невыделенному элементу
  // выделяет только его перед открытием меню); выделение, включающее эту
  // запись, не трогается (позволяет открыть меню для multi-selection).
  const onRowContextMenu = (entry: FileEntry, e: ReactMouseEvent): void => {
    if (contextMenuItems === undefined) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    activate();
    if (!panel.selected.has(entry.name)) {
      panel.setCursor(entry.name);
      panel.selectOnly(entry.name);
    }
    setContextMenu({ x: e.clientX, y: e.clientY, entry });
  };

  // --- Drag and drop (copy-only) -----------------------------------------

  // Формирует payload при старте перетаскивания строки. Если строка входит в
  // выделение — тащим всё выделение; иначе только её (и делаем выделением).
  const onRowDragStart = (entry: FileEntry, e: ReactDragEvent): void => {
    activate();
    const selected = panel.selectedEntries();
    const inSelection = panel.selected.has(entry.name);
    const dragged: DragEntry[] = (inSelection && selected.length > 0 ? selected : [entry]).map(
      (x) => ({ name: x.name, kind: x.kind }),
    );
    if (!inSelection) {
      panel.setCursor(entry.name);
    }
    const payload: DragPayload = { source: panel.source, dir: panel.path, entries: dragged };
    e.dataTransfer.effectAllowed = "copy";
    e.dataTransfer.setData(DRAG_MIME, encodeDragPayload(payload));
    if (e.currentTarget instanceof HTMLElement) {
      e.dataTransfer.setDragImage(e.currentTarget, 16, 16);
    }
  };

  // Разрешает drop только для нашего MIME; copy-only.
  const allowDrop = (e: ReactDragEvent): boolean => {
    if (!dndEnabled || !e.dataTransfer.types.includes(DRAG_MIME)) {
      return false;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    return true;
  };

  const performDrop = (targetDir: string, e: ReactDragEvent): void => {
    setDropTarget(undefined);
    const payload = decodeDragPayload(e.dataTransfer.getData(DRAG_MIME));
    if (payload !== null) {
      onDropEntries?.(targetDir, payload);
    }
  };

  const onDropOnDir = (entry: FileEntry, e: ReactDragEvent): void => {
    if (!allowDrop(e)) {
      return;
    }
    e.stopPropagation();
    performDrop(joinPath(panel.path, entry.name), e);
  };

  const onDropOnBody = (e: ReactDragEvent): void => {
    if (!allowDrop(e)) {
      return;
    }
    performDrop(panel.path, e);
  };

  return (
    <section
      className={cx(styles.panel, active && styles.active)}
      data-testid={`file-panel-${panel.source.kind}`}
      aria-label={`Панель: ${describeSource(panel.source)}`}
      onClick={activate}
    >
      {onSourceChange !== undefined && (
        <div className={styles.sourceBar}>
          <HostSelector source={panel.source} onSelect={onSourceChange} />
        </div>
      )}
      <div className={styles.header}>
        {actions !== undefined && <PanelActionsBar actions={actions} />}
        <PathInput
          path={panel.path}
          listDir={listDir ?? emptyListDir}
          onNavigate={(target) => void panel.navigateTo(target)}
          idSuffix={idSuffix ?? panel.source.kind}
        />
        <ColumnMenu config={columns.config} onToggle={columns.toggle} />
      </div>
      <div className={styles.columns} style={gridStyle}>
        {cols.map((col) => {
          const sortKey = sortKeyForColumn(col);
          return (
            <div key={col} className={styles.colCell}>
              <button
                type="button"
                className={styles.colButton}
                onClick={(e) => {
                  e.stopPropagation();
                  panel.setSort(sortKey);
                }}
              >
                {t(COLUMN_LABEL[col])}
                {panel.sort.key === sortKey
                  ? panel.sort.dir === "asc"
                    ? " ↑"
                    : " ↓"
                  : ""}
              </button>
              {isToggleable(col) && (
                <span
                  className={styles.resizeHandle}
                  role="separator"
                  aria-orientation="vertical"
                  aria-label={t("column.resize").replace("{name}", t(COLUMN_LABEL[col]))}
                  data-testid={`column-resize-${col}`}
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => onResizeStart(col, columns.config.widths[col], e)}
                />
              )}
            </div>
          );
        })}
      </div>

      {panel.error !== null && (
        <div className={styles.error} role="alert">
          {panel.error}
        </div>
      )}

      {panel.loading && panel.entries.length === 0 ? (
        <div className={styles.loading}>{t("viewer.loading")}</div>
      ) : panel.sortedEntries.length === 0 && panel.error === null ? (
        <div className={styles.empty}>{t("panel.empty")}</div>
      ) : (
        <ul
          className={cx(styles.list, dropTarget === null && styles.dropBody)}
          data-testid={`panel-list-${idSuffix ?? panel.source.kind}`}
          onDragOver={
            dndEnabled
              ? (e) => {
                  if (allowDrop(e)) {
                    setDropTarget(null);
                  }
                }
              : undefined
          }
          onDragLeave={dndEnabled ? () => setDropTarget(undefined) : undefined}
          onDrop={dndEnabled ? onDropOnBody : undefined}
        >
          {panel.sortedEntries.map((entry) => {
            const isDir = entry.kind === "directory";
            const isDropDir = dndEnabled && isDir;
            return (
              <li
                key={entry.name}
                className={cx(
                  styles.row,
                  panel.cursor === entry.name && styles.cursorRow,
                  panel.selected.has(entry.name) && styles.selectedRow,
                  dropTarget === entry.name && styles.dropRow,
                )}
                style={gridStyle}
                data-testid={`panel-row-${entry.name}`}
                aria-selected={panel.selected.has(entry.name)}
                draggable={dndEnabled}
                onDragStart={dndEnabled ? (e) => onRowDragStart(entry, e) : undefined}
                onDragOver={
                  isDropDir
                    ? (e) => {
                        if (allowDrop(e)) {
                          e.stopPropagation();
                          setDropTarget(entry.name);
                        }
                      }
                    : undefined
                }
                onDragLeave={isDropDir ? () => setDropTarget(undefined) : undefined}
                onDrop={isDropDir ? (e) => onDropOnDir(entry, e) : undefined}
                onClick={(e) => {
                  e.stopPropagation();
                  onRowClick(entry, e);
                }}
                onDoubleClick={() => onRowDouble(entry)}
                onContextMenu={(e) => onRowContextMenu(entry, e)}
              >
                {cols.map((col) => (
                  <span
                    key={col}
                    className={cx(
                      col === "name" ? styles.name : styles.mono,
                      col === "name" && isDir && styles.dirName,
                    )}
                  >
                    {cellValue(
                      entry,
                      col,
                      isDir,
                      isDir ? dirCounts.get(joinPath(panel.path, entry.name)) : undefined,
                      itemCountLabel,
                    )}
                  </span>
                ))}
              </li>
            );
          })}
        </ul>
      )}
      {contextMenu !== null && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextMenuItems?.(contextMenu.entry) ?? []}
          onClose={() => setContextMenu(null)}
        />
      )}
    </section>
  );
}
