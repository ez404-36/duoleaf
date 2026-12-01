import type {
  CSSProperties,
  DragEvent as ReactDragEvent,
  JSX,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
} from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FileEntry } from "@/types/sftp";
import type { Bookmark, BookmarkTarget } from "@/types/bookmarks";
import { findBookmarkForTarget, targetOf } from "@/types/bookmarks";
import type { PanelController } from "@/hooks/usePanel";
import type { DragEntry, DragPayload } from "@/lib/dragPayload";
import { DRAG_MIME, decodeDragPayload, encodeDragPayload } from "@/lib/dragPayload";
import { isRoot, joinPath, PARENT_DIR_NAME } from "@/lib/fsPath";
import { fsErrorText } from "@/lib/fsErrorText";
import { usePanelColumns } from "@/hooks/usePanelColumns";
import { useColumnResize } from "@/hooks/useColumnResize";
import type { ColumnKey, ToggleableColumnKey } from "@/lib/columns";
import {
  gridTemplate,
  maxWidthForColumn,
  resizeHandleTarget,
  sortKeyForColumn,
  visibleColumns,
} from "@/lib/columns";
import { formatMtime, formatPermissions, formatSize } from "@/lib/fileSort";
import { Button } from "@/ui/Button";
import type { RemoteSource } from "@/types/panel";
import { describeSource } from "@/types/panel";
import type { RowHandlers } from "@/lib/panelRowHandlers";
import { useSettings } from "@/settings/useSettings";
import type { MessageKey } from "@/i18n";
import type { ListDir } from "@/hooks/usePathSuggestions";
import type { CountDir } from "@/hooks/useDirCounts";
import { useDirCounts } from "@/hooks/useDirCounts";
import type { LoadChildren } from "@/hooks/useFileTree";
import { useFileTree } from "@/hooks/useFileTree";
import { ColumnMenu } from "./ColumnMenu";
import SidebarIcon from "@/assets/icons/sidebar.svg?react";
import { Tooltip } from "@/ui/Tooltip";
import { IconButton } from "@/ui/IconButton";
import { FileTiles } from "./FileTiles";
import { FileTree } from "./FileTree";
import { PathInput } from "./PathInput";
import { PanelActionsBar } from "./PanelActionsBar";
import type { PanelActions } from "./PanelActionsBar";
import { ContextMenu } from "./ContextMenu";
import type { ContextMenuEntry } from "./ContextMenu";
import { FileTypeIcon } from "./fileIcon";
import FolderIcon from "@/assets/icons/folder.svg?react";
import iconStyles from "./fileIcon.module.css";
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
  /** Активация файла (обычно двойной клик): системное приложение или F3. */
  readonly onOpenFile?: (entry: FileEntry) => void;
  /**
   * Клик колесом/средней кнопкой мыши по директории — открывает её в новой
   * вкладке панели (см. `usePanelTabs.openPathInNewTab`). Если не задан —
   * средний клик по директории не открывает вкладку (одиночный рендер/тесты).
   */
  readonly onOpenInNewTab?: (entry: FileEntry) => void;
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
   * Открыт ли сайдбар дефолтных папок этой панели (состояние живёт в
   * менеджере, кнопка — слева в тулбаре панели). Подсветка кнопки (aria-pressed).
   */
  readonly sidebarOpen?: boolean;
  /**
   * Переключить (открыть) сайдбар этой панели. Кнопка в тулбаре рендерится
   * только при ЗАКРЫТОМ сайдбаре: в открытом кнопку скрытия показывает сам
   * сайдбар (шапка сверху, см. `PanelSidebar`). Задаётся менеджером только для
   * источников с home (local/remote).
   */
  readonly onToggleSidebar?: () => void;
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
  readonly contextMenuItems?: (entry: FileEntry) => readonly ContextMenuEntry[];
  /**
   * Пункты контекстного меню фона панели (ПКМ по пустой области списка, не по
   * записи) — обычно «Вставить» из буфера обмена. Если не задан или пуст,
   * фоновое меню не открывается. ПКМ по фону не меняет выделение (в отличие от
   * ПКМ по записи).
   */
  readonly backgroundContextMenuItems?: readonly ContextMenuEntry[];
  /**
   * Имена записей, помеченных как «вырезанные» (cut) в буфере обмена — строки
   * затемняются до вставки. Пустое множество = ничего не затемнять. Задаётся
   * менеджером только для панели, чей источник/директория совпадают с cut-буфером.
   */
  readonly cutNames?: ReadonlySet<string>;
  /**
   * Считает количество записей в поддиректории (привязано к источнику
   * панели). Если не задан — колонка «Размер» директорий показывает `<DIR>`
   * (как раньше). Вызывается лениво, точечно для каждой видимой директории
   * (не при листинге — см. `useDirCounts`).
   */
   readonly countDir?: CountDir;
  /**
   * Текущий снимок избранного (закладок), привязанный к источникам панелей.
   * Нужен только в режиме списка: по нему колонка «Избранное» показывает
   * состояние каждой строки. Если не задан — все кнопки считаются неактивными.
   */
  readonly favorites?: readonly Bookmark[];
  /**
   * Переключает избранное для целевого пути строки (добавляет/удаляет).
   * Если не задан — кнопки в колонке не рендерятся (одиночный рендер/тесты).
   */
  readonly onToggleFavorite?: (
    target: BookmarkTarget,
    entryKind: "directory" | "file",
  ) => void;
  /**
   * Загрузчик детей директории для режима «дерево» (привязан к источнику
   * панели) — используется и для корня ФС источника, и для любой
   * поддиректории при разворачивании узла (см. `useFileTree`). Если не
   * задан — дерево не может загрузить даже корень (одиночный рендер/тесты
   * без него показывают только состояние загрузки).
   */
  readonly loadChildren?: LoadChildren;
  /**
   * Повторное подключение к remote-источнику панели после сбоя листинга
   * (напр. сессия не была восстановлена после рестарта приложения при
   * включённой настройке «Сохранять открытые вкладки после перезапуска» —
   * см. `DualPanelManager.retryConnection`). Кнопка «Подключиться» рендерится
   * в блоке ошибки только когда задан ЭТОТ колбэк И `panel.source.kind ===
   * "remote"` И `panel.error !== null` — для local-источников кнопка не имеет
   * смысла (ошибка листинга локальной ФС не лечится переподключением).
   */
  readonly onReconnect?: () => void;

  /**
   * Remote-источник, к которому СЕЙЧАС идёт SSH-подключение этой панели
   * (handshake `connect` ещё в полёте — источник панели ещё не сменён).
   * `null`/`undefined` — подключения нет: панель показывает обычный листинг.
   * Задаётся менеджером (`DualPanelManager`), который владеет флоу
   * подключения; на время подключения контент панели заменяется лоадером —
   * иначе пользователь видит старый листинг без каких-либо признаков
   * активности и воспринимает долгий handshake как зависание приложения.
   */
  readonly connectingSource?: RemoteSource | null;
  /**
   * Отмена активной попытки подключения (кнопка в бейдже «Подключение к
   * {alias}…»). Задаётся менеджером вместе с `connectingSource`; без него
   * бейдж показывается без кнопки (DI-тесты/мягкая деградация).
   */
  readonly onCancelConnecting?: () => void;
}

const COLUMN_LABEL: Record<Exclude<ColumnKey, "favorites">, MessageKey> = {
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
      return entry.name;
    case "size":
      if (isDir && dirItemCount !== undefined) {
        return itemCountLabel(dirItemCount);
      }
      return formatSize(entry.size, isDir);
    case "perms":
      return formatPermissions(entry.permissions);
    case "mtime":
      return formatMtime(entry.mtime);
    case "favorites":
      return "";
  }
}

/** Единственный экземпляр прозрачного drag-image (гасит нативный призрак). */
let emptyDragImage: HTMLElement | null = null;

/**
 * Гасит нативный drag-призрак (снимок исходной строки): drag-image задаётся
 * прозрачным пикселем — единственной видимой «плашкой» остаётся drop-hint
 * у курсора (DropHint, обновляется в реальном времени). Пиксель — fixed
 * вне потока: в потоке он раздувал body на 1px и окно получало
 * нескрывающийся скролл. В документе (не detached) — иначе часть движков
 * не сделает снимок.
 */
function hideNativeDragImage(dt: Pick<DataTransfer, "setDragImage">): void {
  if (emptyDragImage === null) {
    const pixel = document.createElement("div");
    pixel.style.width = "1px";
    pixel.style.height = "1px";
    pixel.style.opacity = "0";
    pixel.style.position = "fixed";
    pixel.style.top = "0";
    pixel.style.left = "0";
    document.body.appendChild(pixel);
    emptyDragImage = pixel;
  }
  dt.setDragImage(emptyDragImage, 0, 0);
}

export function FilePanel({
  panel,
  active,
  onActivate,
  onOpenFile,
  onOpenInNewTab,
  listDir,
  idSuffix,
  actions,
  sidebarOpen,
  onToggleSidebar,
  onDropEntries,
  contextMenuItems,
  backgroundContextMenuItems,
  cutNames,
  countDir,
  favorites,
  onToggleFavorite,
  loadChildren,
  onReconnect,
  connectingSource,
  onCancelConnecting,
}: FilePanelProps): JSX.Element {
  const { t, viewMode } = useSettings();
  const columns = usePanelColumns(panel.source);
  // Контейнер шапки колонок — меряем его ширину, чтобы ограничить ресайз
  // рамками видимой области панели (нельзя растянуть колонку за край).
  const columnsRef = useRef<HTMLDivElement>(null);
  const resize = useCallback(
    (col: ToggleableColumnKey, px: number) => {
      const el = columnsRef.current;
      // clientWidth включает padding контейнера — грид-треки заполняют только
      // content box, поэтому горизонтальный padding нужно вычесть (0, если
      // стиль недоступен/не распарсился — напр. в jsdom без реального layout).
      const style = el === null ? null : getComputedStyle(el);
      const paddingLeft = style === null ? 0 : (parseFloat(style.paddingLeft) || 0);
      const paddingRight = style === null ? 0 : (parseFloat(style.paddingRight) || 0);
      const contentWidth = el === null ? 0 : el.clientWidth - paddingLeft - paddingRight;
      // clientWidth всегда 0 в jsdom (тесты, нет реального layout) — в этом
      // случае ограничение не применяем (деградация к прежнему поведению, как
      // в `gridColumns.ts`).
      if (contentWidth <= 0) {
        columns.resize(col, px);
        return;
      }
      const max = maxWidthForColumn(columns.config, col, contentWidth);
      columns.resize(col, Math.min(px, max));
    },
    [columns],
  );
  const { onResizeStart } = useColumnResize(resize);
  // Имя директории под курсором при перетаскивании (для подсветки drop-таргета).
  // `null` = таргет — тело списка (текущая директория панели).
  // Drop-таргет под курсором при перетаскивании: имя директории или `null`
  // (тело списка), `undefined` — вне цели.
  const [dropTarget, setDropTarget] = useState<string | null | undefined>(undefined);
  // Открытое контекстное меню (координаты + цель). `entry: null` = меню фона
  // панели (ПКМ по пустой области). `null` = меню закрыто.
  const [contextMenu, setContextMenu] = useState<{
    readonly x: number;
    readonly y: number;
    readonly entry: FileEntry | null;
  } | null>(null);

  const cols = visibleColumns(columns.config);
  // Компактный грид при открытом сайдбаре: дефицит ширины (180px) забирает
  // последняя видимая фиксированная колонка, а не гибкое имя (см. gridTemplate).
  const gridStyle: CSSProperties = {
    gridTemplateColumns: gridTemplate(columns.config, sidebarOpen ?? false),
  };
  const dndEnabled = onDropEntries !== undefined;

  // Дерево директорий (режим `tree`). Хук вызывается всегда (правила хуков), но
  // его состояние (и сетевые загрузки — см. параметр enabled) используются
  // только в режиме дерева. Без `loadChildren` (одиночный рендер/тесты) дети
  // не грузятся — дерево показывает только состояние загрузки. Строится от
  // корня ФС источника (не от panel.path — см. useFileTree), текущая
  // директория подсевается напрямую из уже загруженного panel.entries.
  const emptyLoadChildren = useCallback<LoadChildren>(() => Promise.resolve([]), []);
  const tree = useFileTree(
    panel.source,
    panel.path,
    loadChildren ?? emptyLoadChildren,
    panel.entries,
    viewMode === "tree",
  );

  // Ленивый подсчёт числа объектов для видимых директорий (колонка «Размер»).
  // Актуализация кэша: завершённый успешный листинг панели (не loading, без
  // ошибки — иначе entries пустой заглушки закэшировал бы неверный ноль) —
  // авторитетное число записей текущей директории (полный листинг включает
  // скрытые, как и счётчик backend'а); явное обновление (reloadGeneration)
  // сбрасывает кэш целиком — «Обновить» обязано перечитать данные, а не
  // показать закэшированные.
  const visibleDirNames = cols.includes("size")
    ? panel.sortedEntries.filter((e) => e.kind === "directory").map((e) => e.name)
    : [];
  const dirCounts = useDirCounts(countDir, panel.path, visibleDirNames, {
    selfEntryCount:
      !panel.loading && panel.error === null ? panel.entries.length : undefined,
    resetKey: panel.reloadGeneration,
  });
  const itemCountLabel = (count: number): string => t("column.itemCount", { count });

  // Поле inline-фильтра: фокусируется по запросу из менеджера (Ctrl+F). Мост
  // фокуса — через счётчик-сигнал panel.filterFocusRequest (без императивного
  // ref через границу компонентов): растёт при requestFilterFocus, эффект
  // реагирует и фокусирует input активной панели.
  const filterInputRef = useRef<HTMLInputElement>(null);
  // Скролл-контейнер списка (режим list). Нужен для авто-подкрутки видимой
  // области к позиции курсора при навигации стрелками (см. эффект ниже).
  const listRef = useRef<HTMLUListElement>(null);
  const filterFocusRequest = panel.filterFocusRequest;
  useEffect(() => {
    if (filterFocusRequest > 0) {
      filterInputRef.current?.focus();
      filterInputRef.current?.select();
    }
  }, [filterFocusRequest]);

  // Авто-подкрутка списка к курсору при навигации стрелками. Когда курсор
  // становится крайним в видимой зоне (или уходит за её край), прокручиваем на
  // одну строку так, чтобы курсор оказался предпоследним видимым элементом, а
  // не вплотную к краю — так виден «следующий» элемент по ходу движения.
  const cursorName = panel.cursor;
  // Виртуальные координаты курсора в списке: 0 — служебная строка «..»,
  // 1..n — записи panel.sortedEntries; -1 — курсора нет или его строка не
  // отрисована (напр. «..» при переходе в корень, где строки «..» нет).
  const hasUpRow =
    !isRoot(panel.path) && !panel.sortedEntries.some((e) => e.name === PARENT_DIR_NAME);
  const cursorIndex =
    cursorName === null
      ? -1
      : cursorName === PARENT_DIR_NAME && hasUpRow
        ? 0
        : (() => {
            const entryIdx = panel.sortedEntries.findIndex((e) => e.name === cursorName);
            return entryIdx === -1 ? -1 : entryIdx + 1;
          })();
  const entryCount = panel.sortedEntries.length + (hasUpRow ? 1 : 0);
  useEffect(() => {
    const list = listRef.current;
    if (list === null || cursorName === null || cursorIndex === -1) {
      return;
    }
    const row = list.querySelector<HTMLElement>(
      `[data-testid="panel-row-${CSS.escape(cursorName)}"]`,
    );
    if (row === null) {
      return;
    }
    // Позиции считаем через getBoundingClientRect (координаты вьюпорта), а не
    // через offsetTop: у .list нет position, поэтому offsetParent строки — не
    // сам список, и offsetTop давал бы позицию относительно чужого предка (из-за
    // этого панель «прыгала» даже при клике по видимой строке).
    const listRect = list.getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    const rowH = rowRect.height;
    // Запас в одну строку нужен только если за курсором есть сосед по ходу
    // движения — у самого первого/последнего элемента запаса нет (иначе список
    // проматывался бы в пустоту, «уводя» крайний элемент от края).
    const marginTop = cursorIndex > 0 ? rowH : 0;
    const marginBottom = cursorIndex < entryCount - 1 ? rowH : 0;
    // Порог против subpixel-джиттера getBoundingClientRect: доли пикселя не
    // должны инициировать скролл (иначе панель мелко «дрожит» и вызывает reflow,
    // задевающий соседнюю панель).
    const EPS = 1;
    // Скроллим ТОЛЬКО когда курсор (с учётом запаса) реально вышел за видимую
    // зону — если строка полностью видна, список не трогаем.
    const overTop = listRect.top + marginTop - rowRect.top;
    const overBottom = rowRect.bottom - (listRect.bottom - marginBottom);
    if (overTop > EPS) {
      list.scrollTop -= overTop;
    } else if (overBottom > EPS) {
      list.scrollTop += overBottom;
    }
  }, [cursorName, cursorIndex, entryCount]);

  // Escape в поле фильтра: очищает фильтр (если непустой) и возвращает фокус
  // списку. Обрабатывается локально на input, т.к. глобальный keydown-хендлер
  // менеджера игнорирует editable-таргеты (см. isEditableTarget).
  const onFilterKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>): void => {
    if (e.key === "Escape") {
      e.stopPropagation();
      if (panel.filter !== "") {
        panel.clearFilter();
      }
      filterInputRef.current?.blur();
    }
  };

  const activate = (): void => {
    if (!active) {
      onActivate();
    }
  };

  // Клик по пустой области списка/плиток/дерева (не по записи) — активирует
  // панель и сбрасывает выделение (конвенция проводников ОС). Клик по записи
  // останавливает всплытие (stopPropagation в onClick строки), поэтому этот
  // обработчик срабатывает только для пустого пространства контейнера.
  const onEmptyClick = (): void => {
    activate();
    if (panel.selected.size > 0) {
      panel.clearSelection();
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

  // Одиночный клик по узлу дерева ВНЕ текущей директории (режим `tree`,
  // FileTree.onSelectOutside) — переводит панель в директорию, где реально
  // лежит узел, и выделяет сам узел там (одиночно, без модификаторов — при
  // навигации в другую директорию panel.navigateTo/loadPath уже безусловно
  // сбрасывает предыдущее выделение и якорь диапазона, так что там нет
  // накопленного состояния, с которым можно было бы объединить Ctrl/Shift).
  // Это гарантирует, что выделение никогда не остаётся «размазанным» по
  // нескольким директориям: как только начинается новое выделение в другом
  // пути, все прежние выделенные записи сбрасываются переходом.
  const onTreeSelectOutside = (targetDir: string, entry: FileEntry): void => {
    activate();
    void panel.navigateTo(targetDir).then(() => {
      panel.setCursor(entry.name);
      panel.selectOnly(entry.name);
    });
  };

  // Клик колесом/средней кнопкой (aux-клик): для директории — открывает её в
  // новой вкладке (аналог "открыть в новой вкладке" браузера), не трогая
  // выделение/текущую вкладку. Для файла — no-op (нет отдельной вкладки для
  // файла). Браузер по умолчанию открывает auxclick средней кнопкой окно
  // автоскролла — preventDefault подавляет его для наших строк.
  const onRowAuxClick = (entry: FileEntry, e: ReactMouseEvent): void => {
    if (e.button !== 1 || entry.kind !== "directory") {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    onOpenInNewTab?.(entry);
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

  // ПКМ по фону списка (не по записи): открывает меню фона панели («Вставить»).
  // Не открывается, если нет пунктов (пустой буфер) или обработчик не задан.
  // Выделение НЕ трогается (в отличие от ПКМ по записи). Клик по строке
  // останавливает всплытие (stopPropagation в onRowContextMenu), поэтому этот
  // обработчик срабатывает только для пустой области.
  const hasBackgroundMenu =
    backgroundContextMenuItems !== undefined && backgroundContextMenuItems.length > 0;
  const onBackgroundContextMenu = (e: ReactMouseEvent): void => {
    if (!hasBackgroundMenu) {
      return;
    }
    e.preventDefault();
    activate();
    setContextMenu({ x: e.clientX, y: e.clientY, entry: null });
  };

  // Пункты для текущего открытого меню: фона (entry === null) или записи.
  const contextMenuItemsForOpen = (menuEntry: FileEntry | null): readonly ContextMenuEntry[] =>
    menuEntry === null ? (backgroundContextMenuItems ?? []) : (contextMenuItems?.(menuEntry) ?? []);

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
    e.dataTransfer.effectAllowed = "copyMove";
    e.dataTransfer.setData(DRAG_MIME, encodeDragPayload(payload));
    // Нативный drag-призрак (снимок строки) гасим прозрачным пикселем —
    // единственной видимым «плашкой» остаётся drop-hint у курсора (DropHint).
    hideNativeDragImage(e.dataTransfer);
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

  // Drop на произвольный узел-директорию дерева (режим `tree`) по её уже
  // готовому абсолютному пути — в отличие от onDropOnDir не привязан к
  // panel.path (узел может лежать где угодно в дереве, не только в текущей
  // директории). allowDrop уже вызван и подтверждён компонентом FileTree.
  const onDropAtPath = (targetDir: string, e: ReactDragEvent): void => {
    performDrop(targetDir, e);
  };

  const onDropOnBody = (e: ReactDragEvent): void => {
    if (!allowDrop(e)) {
      return;
    }
    performDrop(panel.path, e);
  };

  // Общие обработчики взаимодействия с записью — переиспользуются плитками и
  // деревом (то же поведение, что и в списке). Ссылки хендлеров пересоздаются
  // каждый рендер (замыкания на panel/state), поэтому мемоизация по значению не
  // даёт выгоды — собираем объект напрямую.
  const rowHandlers: RowHandlers = {
    onClick: onRowClick,
    onDouble: onRowDouble,
    onAuxClick: onRowAuxClick,
    onContextMenu: onRowContextMenu,
    onDragStart: onRowDragStart,
    dndEnabled,
    allowDrop,
    onDropOnDir,
    onEmptyClick,
  };

  return (
    <section
      className={cx(styles.panel, active && styles.active)}
      data-testid={`file-panel-${panel.source.kind}`}
      aria-label={`Панель: ${describeSource(panel.source)}`}
      onClick={activate}
    >
      <div className={styles.header}>
        {onToggleSidebar !== undefined && !sidebarOpen && (
          <Tooltip label={t("sidebar.toggle")}>
            <IconButton
              label={t("sidebar.toggle")}
              size="sm"
              active={sidebarOpen ?? false}
              testId={`sidebar-toggle-${idSuffix ?? panel.source.kind}`}
              onClick={(e) => {
                e.stopPropagation();
                onToggleSidebar();
              }}
            >
              <span aria-hidden="true" className={styles.sidebarIcon}>
                <SidebarIcon />
              </span>
            </IconButton>
          </Tooltip>
        )}
        {actions !== undefined && <PanelActionsBar actions={actions} />}
        <input
          ref={filterInputRef}
          type="text"
          className={styles.filterInput}
          value={panel.filter}
          placeholder={t("filter.placeholder")}
          aria-label={t("filter.label")}
          data-testid={`panel-filter-${idSuffix ?? panel.source.kind}`}
          onChange={(e) => panel.setFilter(e.target.value)}
          onKeyDown={onFilterKeyDown}
          onClick={(e) => e.stopPropagation()}
        />
      </div>
      <div className={styles.filterBar}>
        <PathInput
          path={panel.path}
          listDir={listDir ?? emptyListDir}
          onNavigate={(target) => void panel.navigateTo(target)}
          idSuffix={idSuffix ?? panel.source.kind}
        />
      </div>
      {viewMode === "list" && (
        <div className={styles.columnsBar}>
          <div
            ref={columnsRef}
            className={styles.columns}
            style={gridStyle}
            data-testid="panel-columns"
          >
            {cols.map((col, index) => {
              if (col === "favorites") {
                // Служебная колонка без заголовка: место резервирует только
                // grid-трек, кнопка появляется на hover строки.
                return <div key={col} className={styles.colCell} />;
              }
              const sortKey = sortKeyForColumn(col);
              // Разделитель после `col` всегда ресайзит СЛЕДУЮЩУЮ колонку (не
              // саму `col`) со знаком -1: т.к. `name` — единственная гибкая
              // (`1fr`) колонка, позиция любого разделителя зависит только от
              // ширины колонок ПРАВЕЕ него, а не левее (см. `resizeHandleTarget`).
              // Поэтому «свой» ресайз колонки не двигал бы разделитель под
              // курсором — только разделитель СЛЕВА от нее. `undefined`, если
              // ресайзить нечего (последняя видимая колонка).
              const target = resizeHandleTarget(cols, index);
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
                  {target !== undefined && (
                    <span
                      className={styles.resizeHandle}
                      role="separator"
                      aria-orientation="vertical"
                      aria-label={t("column.resize").replace("{name}", t(COLUMN_LABEL[col]))}
                      data-testid={`column-resize-${col}`}
                      onClick={(e) => e.stopPropagation()}
                      onPointerDown={(e) =>
                        onResizeStart(target, columns.config.widths[target], e, -1)
                      }
                    />
                  )}
                </div>
              );
            })}
          </div>
          <ColumnMenu config={columns.config} onToggle={columns.toggle} />
        </div>
      )}

      {panel.error !== null && (
        <div className={styles.error} role="alert">
          <span>{fsErrorText(panel.error, t)}</span>
          {onReconnect !== undefined && panel.source.kind === "remote" && (
            <Button
              variant="primary"
              size="sm"
              testId="panel-reconnect"
              onClick={onReconnect}
            >
              {t("panel.reconnect")}
            </Button>
          )}
        </div>
      )}

      {connectingSource !== undefined && connectingSource !== null ? (
        <div
          className={styles.connecting}
          role="status"
          data-testid={`panel-connecting-${idSuffix ?? connectingSource.kind}`}
        >
          <span
            className={styles.spinner}
            aria-hidden="true"
            data-testid={`panel-connecting-spinner-${idSuffix ?? connectingSource.kind}`}
          />
          <span>{t("hostSelector.connecting", { alias: connectingSource.alias })}</span>
          {onCancelConnecting !== undefined && (
            <Button size="sm" testId={`panel-connecting-cancel-${idSuffix ?? connectingSource.kind}`} onClick={onCancelConnecting}>
              {t("hostSelector.cancel")}
            </Button>
          )}
        </div>
      ) : panel.loading && panel.entries.length === 0 ? (
        <div className={styles.loading}>{t("viewer.loading")}</div>
      ) : viewMode === "tree" ? (
        <FileTree
          currentPath={panel.path}
          sort={panel.sort}
          tree={tree}
          cursor={panel.cursor}
          selected={panel.selected}
          {...(cutNames !== undefined ? { cutNames } : {})}
          handlers={rowHandlers}
          onBackgroundContextMenu={hasBackgroundMenu ? onBackgroundContextMenu : undefined}
          onNavigate={(target) => void panel.navigateTo(target)}
          onSelectOutside={onTreeSelectOutside}
          onDropAt={onDropAtPath}
          idSuffix={idSuffix ?? panel.source.kind}
        />
      ) : viewMode === "tilesSmall" || viewMode === "tilesLarge" ? (
        panel.sortedEntries.length === 0 && panel.error === null ? (
          <div
            className={styles.empty}
            onClick={onEmptyClick}
            onContextMenu={hasBackgroundMenu ? onBackgroundContextMenu : undefined}
          >
            {t("panel.empty")}
          </div>
        ) : (
          <FileTiles
            entries={panel.sortedEntries}
            cursor={panel.cursor}
            selected={panel.selected}
            {...(cutNames !== undefined ? { cutNames } : {})}
            size={viewMode === "tilesLarge" ? "large" : "small"}
            handlers={rowHandlers}
            onBackgroundContextMenu={hasBackgroundMenu ? onBackgroundContextMenu : undefined}
            idSuffix={idSuffix ?? panel.source.kind}
          />
        )
      ) : (
        <ul
          ref={listRef}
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
          onContextMenu={hasBackgroundMenu ? onBackgroundContextMenu : undefined}
          onClick={onEmptyClick}
        >
          {!isRoot(panel.path) && (
            <li
              // «..» не участвует в выделении (в Set его нет), но под курсором
              // выглядит как обычная строка: и обводка курсора, и заливка.
              // Иначе переход по Tab на панель без выделения даёт «голую»
              // обводку без заливки.
              className={cx(
                styles.row,
                panel.cursor === PARENT_DIR_NAME && styles.cursorRow,
                panel.cursor === PARENT_DIR_NAME && styles.selectedRow,
              )}
              style={gridStyle}
              data-testid={`panel-row-${PARENT_DIR_NAME}`}
              onClick={(e) => {
                e.stopPropagation();
                activate();
                void panel.navigateUp();
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                void panel.navigateUp();
              }}
            >
              {cols.map((col) =>
                col === "name" ? (
                  <span key={col} className={styles.nameCell}>
                    <span className={iconStyles.icon} aria-hidden="true">
                      <FolderIcon />
                    </span>
                    <span className={cx(styles.name, styles.dirName)}>{PARENT_DIR_NAME}</span>
                  </span>
                ) : (
                  col === "favorites" ? (
                    <span key={col} className={styles.favoriteCell} />
                  ) : (
                    <span key={col} className={styles.mono} />
                  )
                ),
              )}
            </li>
          )}
          {panel.sortedEntries.length === 0 && panel.error === null && (
            <li className={styles.empty}>{t("panel.empty")}</li>
          )}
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
                  cutNames?.has(entry.name) === true && styles.cutRow,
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
                onAuxClick={(e) => onRowAuxClick(entry, e)}
                onContextMenu={(e) => onRowContextMenu(entry, e)}
              >
                {cols.map((col) => {
                  const value = cellValue(
                    entry,
                    col,
                    isDir,
                    isDir ? dirCounts.get(joinPath(panel.path, entry.name)) : undefined,
                    itemCountLabel,
                  );
                  if (col === "name") {
                    return (
                      <span key={col} className={styles.nameCell}>
                        <FileTypeIcon entry={entry} />
                        <span className={cx(styles.name, isDir && styles.dirName)}>{value}</span>
                      </span>
                    );
                  }
                  const favoriteSupported =
                    panel.source.kind === "local" || panel.source.kind === "remote";
                  if (col === "favorites" && onToggleFavorite !== undefined && favoriteSupported) {
                    const target = targetOf(panel.source, joinPath(panel.path, entry.name));
                    const favorite = findBookmarkForTarget(favorites ?? [], target);
                    const entryKind =
                      favorite === undefined
                        ? entry.kind === "directory"
                          ? "directory"
                          : "file"
                        : (favorite.entryKind ?? "directory");
                    const labelKey =
                      favorite === undefined ? "favorite.add" : "favorite.remove";
                    const label = t(labelKey, { name: entry.name });
                    return (
                      <span key={col} className={styles.favoriteCell}>
                        <button
                          type="button"
                          className={cx(
                            styles.favoriteButton,
                            favorite !== undefined && styles.favoriteActive,
                          )}
                          aria-label={label}
                          aria-pressed={favorite !== undefined}
                          data-testid={`favorite-${entry.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            activate();
                            onToggleFavorite(target, entryKind);
                          }}
                          onDoubleClick={(e) => e.stopPropagation()}
                          onDragStart={(e) => e.stopPropagation()}
                        >
                          <span aria-hidden="true" className={styles.favoriteIcon}>★</span>
                        </button>
                      </span>
                    );
                  }
                  return (
                    <span key={col} className={styles.mono}>
                      {value}
                    </span>
                  );
                })}
              </li>
            );
          })}
        </ul>
      )}
      {contextMenu !== null && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextMenuItemsForOpen(contextMenu.entry)}
          onClose={() => setContextMenu(null)}
        />
      )}
    </section>
  );
}
