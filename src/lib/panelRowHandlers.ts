/**
 * Общие обработчики строки/плитки/узла записи панели, переиспользуемые всеми
 * режимами отображения ({@link ViewMode}): плоский список, плитки, дерево.
 *
 * Логика выделения (клик/Ctrl/Shift), двойного клика, контекстного меню и DnD
 * едина для всех режимов — отличается только разметка. Вынесение в общий тип
 * (а не дублирование в каждом компоненте) гарантирует одинаковое поведение и
 * единый источник истины. Обработчики принимают запись и событие, не завязаны
 * на конкретную разметку (`<li>`/`<div>`).
 */
import type { DragEvent as ReactDragEvent, MouseEvent as ReactMouseEvent } from "react";
import type { FileEntry } from "@/types/sftp";

/** Набор обработчиков взаимодействия с записью, общий для всех режимов. */
export interface RowHandlers {
  /** Клик по записи (выделение с учётом Ctrl/Shift). */
  readonly onClick: (entry: FileEntry, e: ReactMouseEvent) => void;
  /** Двойной клик: навигация в директорию либо открытие файла. */
  readonly onDouble: (entry: FileEntry) => void;
  /**
   * Клик неосновной кнопкой мыши (обычно колесо/средняя кнопка) по записи:
   * для директории — открывает её в новой вкладке панели (аналог "открыть
   * ссылку в новой вкладке" браузера). Для файла — no-op (нет цели открытия
   * в отдельной вкладке).
   */
  readonly onAuxClick: (entry: FileEntry, e: ReactMouseEvent) => void;
  /** ПКМ: контекстное меню записи (если задано). */
  readonly onContextMenu: (entry: FileEntry, e: ReactMouseEvent) => void;
  /** Старт перетаскивания записи (DnD: в панели — move, между — copy, Shift — переключение). */
  readonly onDragStart: (entry: FileEntry, e: ReactDragEvent) => void;
  /** Включён ли DnD-приём (drop на директории). */
  readonly dndEnabled: boolean;
  /** Разрешает drop нашего MIME; `true` — принят. Операцию отражает dropEffect. */
  readonly allowDrop: (e: ReactDragEvent) => boolean;
  /** Выполняет drop перетащенных записей в директорию `entry`. */
  readonly onDropOnDir: (entry: FileEntry, e: ReactDragEvent) => void;
  /**
   * Клик по пустой области контейнера (не по записи) — активирует панель и
   * сбрасывает выделение. Клик по записи останавливает всплытие, поэтому
   * обработчик срабатывает только для пустого пространства.
   */
  readonly onEmptyClick: () => void;
}
