/**
 * Чистое сопоставление клавиш с действиями панели. Раскладка настраиваемая:
 * маппинг «комбинация → действие» живёт в {@link Keymap} (дефолты —
 * `DEFAULT_KEYMAP` в `lib/keymap`), а не захардкожен здесь. Логика вынесена
 * отдельно для юнит-тестирования без DOM.
 */
import type { MessageKey } from "@/i18n";
import type { KeyCombo, Keymap } from "./keymap";
import { comboMatches, keyFromEvent } from "./keymap";

/**
 * Полный перечень действий панели. Порядок стабилен и задаёт приоритет обхода
 * в {@link actionForEvent}: более специфичные (с модификаторами) combo и общие
 * не пересекаются по полному равенству полей, поэтому порядок не влияет на
 * корректность, но фиксируется для детерминизма и как единый источник списка
 * действий (UI настроек, `findComboConflict`).
 */
export const PANEL_ACTIONS = [
  "view",
  "edit",
  "copy",
  "move",
  "mkdir",
  "delete",
  "trash",
  "rename",
  "up",
  "refresh",
  "properties",
  "search",
  "archive",
  "extract",
  "selectAll",
  "filter",
  "newTab",
  "closeTab",
  "nextTab",
  "switchPanel",
  "focusLeftPanel",
  "focusRightPanel",
  "multiRename",
  "clipCopy",
  "clipCut",
  "clipPaste",
  "hotlist",
] as const;

/** Действие панели по шорткату. */
export type PanelAction = (typeof PANEL_ACTIONS)[number];

/**
 * Ключ локализованной подписи действия панели. Единый источник для всех мест,
 * где действию нужна человекочитаемая подпись (таб «Горячие клавиши» в
 * `SettingsDialog`, таб настройки F-bar, сам `FunctionKeyBar`) — типобезопасно
 * (`Record<PanelAction, MessageKey>`), поэтому добавление нового действия без
 * соответствующего ключа перевода поймает typecheck.
 */
export const ACTION_LABEL_KEY: Record<PanelAction, MessageKey> = {
  view: "settings.shortcuts.action.view",
  edit: "settings.shortcuts.action.edit",
  copy: "settings.shortcuts.action.copy",
  move: "settings.shortcuts.action.move",
  mkdir: "settings.shortcuts.action.mkdir",
  delete: "settings.shortcuts.action.delete",
  trash: "settings.shortcuts.action.trash",
  rename: "settings.shortcuts.action.rename",
  up: "settings.shortcuts.action.up",
  refresh: "settings.shortcuts.action.refresh",
  properties: "settings.shortcuts.action.properties",
  search: "settings.shortcuts.action.search",
  archive: "settings.shortcuts.action.archive",
  extract: "settings.shortcuts.action.extract",
  selectAll: "settings.shortcuts.action.selectAll",
  filter: "settings.shortcuts.action.filter",
  newTab: "settings.shortcuts.action.newTab",
  closeTab: "settings.shortcuts.action.closeTab",
  nextTab: "settings.shortcuts.action.nextTab",
  switchPanel: "settings.shortcuts.action.switchPanel",
  focusLeftPanel: "settings.shortcuts.action.focusLeftPanel",
  focusRightPanel: "settings.shortcuts.action.focusRightPanel",
  multiRename: "settings.shortcuts.action.multiRename",
  clipCopy: "settings.shortcuts.action.clipCopy",
  clipCut: "settings.shortcuts.action.clipCut",
  clipPaste: "settings.shortcuts.action.clipPaste",
  hotlist: "settings.shortcuts.action.hotlist",
};

/**
 * Сопоставляет событие клавиатуры с действием панели по заданной раскладке
 * `keymap`. `ctrlKey` на стороне вызова уже сведён из `ctrlKey || metaKey`
 * (Cmd на macOS). Обходит действия в порядке {@link PANEL_ACTIONS} и возвращает
 * первое, чья назначенная комбинация совпадает с событием (полное равенство
 * `key`+модификаторов; регистр одиночных букв игнорируется). Возвращает `null`,
 * если ни одна комбинация не привязана.
 *
 * Дефолтная раскладка (`DEFAULT_KEYMAP`) повторяет прежний хардкод TC/ОС:
 * F3 view, F5 copy, F6 move, Shift+F6 rename, F7 mkdir, F8/Shift+Delete delete,
 * Delete trash, Backspace up, F2 refresh, Alt+Enter properties, Alt+F7 search,
 * Alt+F5 archive, Alt+F9 extract, Ctrl+A selectAll, Ctrl+F filter, Ctrl+T newTab,
 * Ctrl+W closeTab, Ctrl+Tab nextTab, Ctrl+M multiRename, Ctrl+C/X/V буфер обмена,
 * Ctrl+D hotlist.
 *
 * Буквенные шорткаты (Ctrl+D и т.п.) матчятся по `event.code` (через
 * {@link keyFromEvent}), а не `event.key`: на русской раскладке `event.key`
 * для D — `"в"`, а `code` — всегда `"KeyD"`. Это делает раскладку-зависимые
 * шорткаты инвариантными к текущей раскладке клавиатуры. Необязательный
 * `code` передаётся из обработчика события; при его отсутствии работает
 * прежнее поведение (по `key`).
 */
export function actionForEvent(
  keymap: Keymap,
  key: string,
  altKey: boolean,
  shiftKey = false,
  ctrlKey = false,
  code?: string,
): PanelAction | null {
  const effectiveKey = keyFromEvent(key, code);
  for (const action of PANEL_ACTIONS) {
    const combos: readonly KeyCombo[] = keymap[action];
    if (combos.some((c) => comboMatches(c, effectiveKey, altKey, shiftKey, ctrlKey))) {
      return action;
    }
  }
  return null;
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
    action === "edit" ||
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

/**
 * Требует ли действие права на запись в **родительскую** директорию целей.
 *
 * Такие действия ядро разрешает по правам каталога, а не самой записи:
 * безвозвратное удаление (`delete`), перемещение в корзину (`trash`) и
 * переименование (`rename`).
 *
 * Осознанно НЕ включены:
 * - `move`/`clipCut` — тоже логически требуют write на источник, но по решению
 *   пользователя вне скоупа этой итерации (зафиксировано как техдолг в плане
 *   «Дизейбл кнопок удаления/переименования по правам ФС»);
 * - `multiRename` — диалог открывается всегда, ошибки конкретных
 *   переименований обрабатывает его собственный error-handling.
 */
export function requiresWritableParent(action: PanelAction): boolean {
  return action === "delete" || action === "trash" || action === "rename";
}
