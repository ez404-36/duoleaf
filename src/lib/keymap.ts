/**
 * Настраиваемая раскладка горячих клавиш панели: модель `KeyCombo`/`Keymap`,
 * дефолты (эквивалент прежнего хардкода в {@link panelShortcuts}), нормализация,
 * сравнение/матчинг событий, форматирование меток и детекция конфликтов.
 *
 * Модуль чистый (без DOM) — тестируется юнит-тестами. `PanelAction` импортируется
 * только как тип (`import type`), поэтому рантайм-цикла с `panelShortcuts` нет.
 */
import type { PanelAction } from "./panelShortcuts";
import { PANEL_ACTIONS } from "./panelShortcuts";

/**
 * Комбинация клавиш. `key` — значение `KeyboardEvent.key` (напр. `"F5"`, `"a"`,
 * `"Enter"`, `"Tab"`, `"Delete"`). Флаги модификаторов нормализованы: `ctrl`
 * покрывает и `Ctrl`, и `Cmd` (meta) — на границе события они сводятся в один.
 */
export interface KeyCombo {
  readonly key: string;
  readonly alt: boolean;
  readonly shift: boolean;
  readonly ctrl: boolean;
}

/** Раскладка: каждому действию — список назначенных комбинаций. */
export type Keymap = Readonly<Record<PanelAction, readonly KeyCombo[]>>;

/** Краткий конструктор combo (для дефолтов и тестов). */
function combo(key: string, mods: Partial<Omit<KeyCombo, "key">> = {}): KeyCombo {
  return {
    key: normalizeComboKey(key),
    alt: mods.alt ?? false,
    shift: mods.shift ?? false,
    ctrl: mods.ctrl ?? false,
  };
}

/**
 * Нормализует `key` для регистронезависимого сравнения одиночных букв: `"A"` и
 * `"a"` — одна и та же клавиша. Многосимвольные значения (`"F5"`, `"Enter"`,
 * `"Delete"`) не трогаем — их регистр значим и стабилен.
 */
export function normalizeComboKey(key: string): string {
  return key.length === 1 ? key.toLowerCase() : key;
}

/**
 * Переводит layout-independent `KeyboardEvent.code` в Latin-букву/цифру для
 * матчинга буквенных шорткатов: `KeyA`→`a`, `Digit1`→`1`. Для прочих code
 * (`F5`, `Enter`, `Backspace`, `ArrowLeft`…) возвращает `null` — они не имеют
 * разницы между раскладками (`event.key` для них стабилен).
 *
 * Решает баг: на русской раскладке `event.key` для `Ctrl+D` — кириллическое
 * `"в"`, а keymap хранит `"d"`. Матчинг по `code` (`KeyD`) инвариантен к
 * раскладке. См. {@link keyFromEvent}.
 */
export function codeToKey(code: string): string | null {
  // KeyA..KeyZ → a..z
  if (code.length === 4 && code.startsWith("Key")) {
    const letter = code[3];
    if (letter !== undefined && letter >= "A" && letter <= "Z") {
      return letter.toLowerCase();
    }
  }
  // Digit0..Digit9 → 0..9
  if (code.length === 6 && code.startsWith("Digit")) {
    const digit = code[5];
    if (digit !== undefined && digit >= "0" && digit <= "9") {
      return digit;
    }
  }
  return null;
}

/**
 * Эффективный ключ клавиши для матчинга шорткатов, инвариантный к раскладке.
 * Если `code` даёт буквенную/цифровую клавишу (через {@link codeToKey}),
 * используется она (Latin); иначе — нормализованный `key`. Вызывается на
 * границе события (`actionForEvent`, `ShortcutCapture`) — не в чистом
 * сравнении (`comboMatches`), которое работает уже с нормализованными
 * строками.
 */
export function keyFromEvent(key: string, code: string | undefined): string {
  if (code !== undefined) {
    const physical = codeToKey(code);
    if (physical !== null) {
      return physical;
    }
  }
  return normalizeComboKey(key);
}

/**
 * Дефолтная раскладка — точный эквивалент прежнего свитча `actionForEvent`:
 * F3 view, F5 copy, F6 move, Shift+F6 rename, F7 mkdir, F8 delete, Delete trash,
 * Shift+Delete delete, Backspace up, F2 refresh, Alt+Enter properties,
 * Alt+F7 search, Alt+F5 archive, Alt+F9 extract, Ctrl+A selectAll, Ctrl+F filter,
 * Ctrl+T newTab, Ctrl+W closeTab, Ctrl+Tab nextTab, Tab switchPanel,
 * Ctrl+Left focusLeftPanel, Ctrl+Right focusRightPanel, Ctrl+M multiRename,
 * Ctrl+C clipCopy, Ctrl+X clipCut, Ctrl+V clipPaste, Ctrl+D hotlist.
 */
export const DEFAULT_KEYMAP: Keymap = {
  view: [combo("F3")],
  edit: [combo("F4")],
  copy: [combo("F5")],
  move: [combo("F6")],
  mkdir: [combo("F7")],
  delete: [combo("F8"), combo("Delete", { shift: true })],
  trash: [combo("Delete")],
  rename: [combo("F6", { shift: true })],
  up: [combo("Backspace")],
  refresh: [combo("F2")],
  properties: [combo("Enter", { alt: true })],
  search: [combo("F7", { alt: true })],
  archive: [combo("F5", { alt: true })],
  extract: [combo("F9", { alt: true })],
  selectAll: [combo("a", { ctrl: true })],
  filter: [combo("f", { ctrl: true })],
  newTab: [combo("t", { ctrl: true })],
  closeTab: [combo("w", { ctrl: true })],
  nextTab: [combo("Tab", { ctrl: true })],
  switchPanel: [combo("Tab")],
  focusLeftPanel: [combo("ArrowLeft", { ctrl: true })],
  focusRightPanel: [combo("ArrowRight", { ctrl: true })],
  multiRename: [combo("m", { ctrl: true })],
  clipCopy: [combo("c", { ctrl: true })],
  clipCut: [combo("x", { ctrl: true })],
  clipPaste: [combo("v", { ctrl: true })],
  hotlist: [combo("d", { ctrl: true })],
};

/**
 * Валидна ли произвольная величина как {@link KeyCombo}: непустой строковый
 * `key` и три булевых флага. Нужно для валидации данных из хранилища на границе.
 */
function isKeyCombo(value: unknown): value is KeyCombo {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const c = value as Record<string, unknown>;
  return (
    typeof c.key === "string" &&
    c.key.length > 0 &&
    typeof c.alt === "boolean" &&
    typeof c.shift === "boolean" &&
    typeof c.ctrl === "boolean"
  );
}

/**
 * Строит валидную {@link Keymap} из произвольного (недоверенного) значения —
 * напр. распарсенного JSON из хранилища. Для каждого действия берёт массив
 * валидных комбинаций (с нормализацией `key`), а невалидные/отсутствующие
 * действия доливает из {@link DEFAULT_KEYMAP} (forward-совместимость: новые
 * действия в будущих версиях получат дефолтную привязку). Пустой массив combo
 * у действия — допустим (действие намеренно отвязано), дефолт не подставляется.
 */
export function parseKeymap(value: unknown): Keymap {
  const raw = (typeof value === "object" && value !== null ? value : {}) as Record<
    string,
    unknown
  >;
  const result = {} as Record<PanelAction, readonly KeyCombo[]>;
  for (const action of PANEL_ACTIONS) {
    const stored = raw[action];
    if (Array.isArray(stored)) {
      const combos = stored.filter(isKeyCombo).map((c) => ({
        key: normalizeComboKey(c.key),
        alt: c.alt,
        shift: c.shift,
        ctrl: c.ctrl,
      }));
      result[action] = combos;
    } else {
      result[action] = DEFAULT_KEYMAP[action];
    }
  }
  return result;
}

/** Полное равенство двух комбинаций (с нормализацией `key`). */
export function comboEquals(a: KeyCombo, b: KeyCombo): boolean {
  return (
    normalizeComboKey(a.key) === normalizeComboKey(b.key) &&
    a.alt === b.alt &&
    a.shift === b.shift &&
    a.ctrl === b.ctrl
  );
}

/**
 * Совпадает ли комбинация с событием. `ctrl` на стороне вызова уже сведён из
 * `ctrlKey || metaKey`. Матч — по полному равенству всех полей: пересечений
 * между combo с разными модификаторами (напр. F6 vs Shift+F6) нет, поэтому
 * приоритет не нужен.
 */
export function comboMatches(
  c: KeyCombo,
  key: string,
  alt: boolean,
  shift: boolean,
  ctrl: boolean,
): boolean {
  return (
    normalizeComboKey(c.key) === normalizeComboKey(key) &&
    c.alt === alt &&
    c.shift === shift &&
    c.ctrl === ctrl
  );
}

/**
 * Человекочитаемая метка комбинации для UI и `aria-label`: модификаторы в
 * фиксированном порядке `Ctrl+Alt+Shift+`, затем клавиша (одиночные буквы —
 * в верхнем регистре для читаемости: `Ctrl+A`, а не `Ctrl+a`).
 */
export function formatCombo(c: KeyCombo): string {
  const parts: string[] = [];
  if (c.ctrl) {
    parts.push("Ctrl");
  }
  if (c.alt) {
    parts.push("Alt");
  }
  if (c.shift) {
    parts.push("Shift");
  }
  parts.push(c.key.length === 1 ? c.key.toUpperCase() : c.key);
  return parts.join("+");
}

/**
 * Ищет действие (отличное от `forAction`), которому уже назначена комбинация
 * `c`. Возвращает первое такое действие или `null`, если конфликта нет. Нужно
 * UI-валидации при переназначении: одна комбинация не должна вести к двум
 * разным действиям.
 */
export function findComboConflict(
  keymap: Keymap,
  c: KeyCombo,
  forAction: PanelAction,
): PanelAction | null {
  for (const action of PANEL_ACTIONS) {
    if (action === forAction) {
      continue;
    }
    if (keymap[action].some((existing) => comboEquals(existing, c))) {
      return action;
    }
  }
  return null;
}
