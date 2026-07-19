/**
 * Чистое сопоставление клавиш Total Commander с действиями панели.
 * Логика вынесена отдельно для юнит-тестирования без DOM.
 */

/** Действие панели по шорткату. */
export type PanelAction =
  | "view"
  | "copy"
  | "move"
  | "mkdir"
  | "delete"
  | "trash"
  | "rename"
  | "up"
  | "refresh"
  | "properties"
  | "search"
  | "archive"
  | "extract"
  | "selectAll"
  | "filter"
  | "newTab"
  | "closeTab"
  | "nextTab"
  | "multiRename"
  | "clipCopy"
  | "clipCut"
  | "clipPaste";

/**
 * Сопоставляет событие клавиатуры с действием TC/ОС:
 * - F3 → view, F5 → copy, F6 → move, Shift+F6 → rename, F7 → mkdir,
 * - F8 → delete (безвозвратно, с подтверждением), Delete → trash (в корзину),
 * - Shift+Delete → delete (безвозвратно, минуя корзину — как в проводниках ОС),
 * - Backspace → up, F2 → refresh, Alt+Enter → properties,
 * - Alt+F7 → search, Alt+F5 → archive (упаковка), Alt+F9 → extract (распаковка),
 * - Ctrl+A → selectAll (выделить всё), Ctrl+F → filter (фокус поля inline-фильтра),
 * - Ctrl+T → newTab (новая вкладка), Ctrl+W → closeTab (закрыть активную),
 *   Ctrl+Tab → nextTab (следующая вкладка по кругу),
 * - Ctrl+M → multiRename (групповое переименование, Multi-Rename Tool),
 * - Ctrl+C → clipCopy (копировать в буфер), Ctrl+X → clipCut (вырезать в буфер),
 *   Ctrl+V → clipPaste (вставить из буфера).
 *
 * Ctrl+F выбран для фильтра (стандарт «найти»), а не Ctrl+S — последний
 * перехватывается ОС/браузером как «сохранить».
 *
 * Возвращает `null`, если сочетание не привязано.
 */
export function actionForEvent(
  key: string,
  altKey: boolean,
  shiftKey = false,
  ctrlKey = false,
): PanelAction | null {
  if (ctrlKey && !altKey && (key === "a" || key === "A")) {
    return "selectAll";
  }
  if (ctrlKey && !altKey && (key === "f" || key === "F")) {
    return "filter";
  }
  // Вкладки директорий (folder tabs): Ctrl+T/W/Tab. Ctrl+Tab — переключение
  // на следующую вкладку по кругу (key === "Tab" с зажатым Ctrl).
  if (ctrlKey && !altKey && (key === "t" || key === "T")) {
    return "newTab";
  }
  if (ctrlKey && !altKey && (key === "w" || key === "W")) {
    return "closeTab";
  }
  if (ctrlKey && !altKey && key === "Tab") {
    return "nextTab";
  }
  if (ctrlKey && !altKey && (key === "m" || key === "M")) {
    return "multiRename";
  }
  // Файловый буфер обмена (внутренний, между панелями): Ctrl+C/X/V. Работает,
  // пока фокус не в редактируемом поле (см. isEditableTarget в вызывающем коде).
  if (ctrlKey && !altKey && (key === "c" || key === "C")) {
    return "clipCopy";
  }
  if (ctrlKey && !altKey && (key === "x" || key === "X")) {
    return "clipCut";
  }
  if (ctrlKey && !altKey && (key === "v" || key === "V")) {
    return "clipPaste";
  }
  if (altKey && key === "Enter") {
    return "properties";
  }
  if (altKey && key === "F7") {
    return "search";
  }
  if (altKey && key === "F5") {
    return "archive";
  }
  if (altKey && key === "F9") {
    return "extract";
  }
  // Shift+F6 — переименование по месту (TC). Обычный F6 — перемещение.
  if (shiftKey && key === "F6") {
    return "rename";
  }
  // Shift+Delete — безвозвратное удаление, минуя корзину (конвенция ОС).
  if (shiftKey && key === "Delete") {
    return "delete";
  }
  if (altKey) {
    return null;
  }
  switch (key) {
    case "F3":
      return "view";
    case "F5":
      return "copy";
    case "F6":
      return "move";
    case "F7":
      return "mkdir";
    case "F8":
      return "delete";
    case "Delete":
      return "trash";
    case "Backspace":
      return "up";
    case "F2":
      return "refresh";
    default:
      return null;
  }
}

/**
 * Является ли цель события редактируемым элементом (input/textarea/select или
 * contenteditable). Пока фокус в таком элементе, шорткаты панели (Backspace →
 * up, Delete → delete, Enter и т.п.) должны игнорироваться — иначе набор
 * текста в строке пути будет конфликтовать с навигацией.
 */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return (
    tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable === true
  );
}

/** Требует ли действие непустого выделения/курсора. */
export function requiresTarget(action: PanelAction): boolean {
  return (
    action === "view" ||
    action === "copy" ||
    action === "move" ||
    action === "delete" ||
    action === "trash" ||
    action === "rename" ||
    action === "properties" ||
    action === "archive" ||
    action === "extract" ||
    action === "multiRename" ||
    // Копировать/вырезать требуют цель; вставка (clipPaste) — нет (зависит от
    // буфера, а не от выделения активной панели).
    action === "clipCopy" ||
    action === "clipCut"
  );
}
