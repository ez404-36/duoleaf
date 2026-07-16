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
  | "up"
  | "refresh"
  | "properties"
  | "search"
  | "archive"
  | "extract";

/**
 * Сопоставляет событие клавиатуры с действием TC:
 * - F3 → view, F5 → copy, F6 → move, F7 → mkdir, F8/Delete → delete,
 * - Backspace → up, F2 → refresh, Alt+Enter → properties, Alt+F7 → search,
 * - Alt+F5 → archive (упаковка), Alt+F9 → extract (распаковка).
 *
 * Возвращает `null`, если сочетание не привязано.
 */
export function actionForEvent(key: string, altKey: boolean): PanelAction | null {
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
    case "Delete":
      return "delete";
    case "Backspace":
      return "up";
    case "F2":
      return "refresh";
    default:
      return null;
  }
}

/** Требует ли действие непустого выделения/курсора. */
export function requiresTarget(action: PanelAction): boolean {
  return (
    action === "view" ||
    action === "copy" ||
    action === "move" ||
    action === "delete" ||
    action === "properties" ||
    action === "archive" ||
    action === "extract"
  );
}
