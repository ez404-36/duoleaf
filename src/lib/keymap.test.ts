import { describe, expect, it } from "vitest";
import {
  DEFAULT_KEYMAP,
  codeToKey,
  comboEquals,
  comboMatches,
  findComboConflict,
  formatCombo,
  keyFromEvent,
  normalizeComboKey,
  parseKeymap,
} from "./keymap";
import type { KeyCombo, Keymap } from "./keymap";
import { PANEL_ACTIONS } from "./panelShortcuts";

function combo(key: string, mods: Partial<Omit<KeyCombo, "key">> = {}): KeyCombo {
  return {
    key,
    alt: mods.alt ?? false,
    shift: mods.shift ?? false,
    ctrl: mods.ctrl ?? false,
  };
}

describe("normalizeComboKey", () => {
  it("одиночные буквы приводятся к нижнему регистру", () => {
    expect(normalizeComboKey("A")).toBe("a");
    expect(normalizeComboKey("a")).toBe("a");
    expect(normalizeComboKey("Z")).toBe("z");
  });

  it("многосимвольные и не-буквенные значения не трогает", () => {
    expect(normalizeComboKey("F5")).toBe("F5");
    expect(normalizeComboKey("Enter")).toBe("Enter");
    expect(normalizeComboKey("Delete")).toBe("Delete");
    expect(normalizeComboKey("Tab")).toBe("Tab");
    // Одиночный не-буквенный символ (регистр не меняется на смысл).
    expect(normalizeComboKey("/")).toBe("/");
  });
});

describe("DEFAULT_KEYMAP", () => {
  it("покрывает все действия PANEL_ACTIONS", () => {
    for (const action of PANEL_ACTIONS) {
      expect(DEFAULT_KEYMAP[action]).toBeDefined();
      expect(Array.isArray(DEFAULT_KEYMAP[action])).toBe(true);
    }
  });

  it("delete имеет две дефолтные комбинации (F8 и Shift+Delete)", () => {
    expect(DEFAULT_KEYMAP.delete).toEqual([
      { key: "F8", alt: false, shift: false, ctrl: false },
      { key: "Delete", alt: false, shift: true, ctrl: false },
    ]);
  });

  it("буквенные дефолты хранятся в нижнем регистре", () => {
    expect(DEFAULT_KEYMAP.selectAll[0]?.key).toBe("a");
    expect(DEFAULT_KEYMAP.clipCopy[0]?.key).toBe("c");
  });

  it("hotlist назначен на Ctrl+D", () => {
    expect(DEFAULT_KEYMAP.hotlist).toEqual([
      { key: "d", alt: false, shift: false, ctrl: true },
    ]);
  });

  it("переключение панелей: Tab, Ctrl+Left и Ctrl+Right", () => {
    expect(DEFAULT_KEYMAP.switchPanel).toEqual([
      { key: "Tab", alt: false, shift: false, ctrl: false },
    ]);
    expect(DEFAULT_KEYMAP.focusLeftPanel).toEqual([
      { key: "ArrowLeft", alt: false, shift: false, ctrl: true },
    ]);
    expect(DEFAULT_KEYMAP.focusRightPanel).toEqual([
      { key: "ArrowRight", alt: false, shift: false, ctrl: true },
    ]);
  });

  it("ни одна дефолтная комбинация не назначена двум действиям (нет внутренних конфликтов)", () => {
    for (const action of PANEL_ACTIONS) {
      for (const c of DEFAULT_KEYMAP[action]) {
        expect(findComboConflict(DEFAULT_KEYMAP, c, action)).toBeNull();
      }
    }
  });
});

describe("comboEquals", () => {
  it("равны при совпадении полей (регистр буквы игнорируется)", () => {
    expect(comboEquals(combo("a", { ctrl: true }), combo("A", { ctrl: true }))).toBe(true);
    expect(comboEquals(combo("F5"), combo("F5"))).toBe(true);
  });

  it("не равны при различии клавиши или модификатора", () => {
    expect(comboEquals(combo("a", { ctrl: true }), combo("a"))).toBe(false);
    expect(comboEquals(combo("F5", { alt: true }), combo("F5"))).toBe(false);
    expect(comboEquals(combo("F5"), combo("F6"))).toBe(false);
  });
});

describe("comboMatches", () => {
  it("матчит по полному равенству всех полей", () => {
    expect(comboMatches(combo("F5"), "F5", false, false, false)).toBe(true);
    expect(comboMatches(combo("F6", { shift: true }), "F6", false, true, false)).toBe(true);
    // F6 без shift не матчит Shift+F6.
    expect(comboMatches(combo("F6", { shift: true }), "F6", false, false, false)).toBe(false);
  });

  it("регистр буквы события игнорируется", () => {
    expect(comboMatches(combo("a", { ctrl: true }), "A", false, false, true)).toBe(true);
  });

  it("лишний модификатор события ломает матч", () => {
    expect(comboMatches(combo("F5"), "F5", true, false, false)).toBe(false);
  });
});

describe("formatCombo", () => {
  it("модификаторы в порядке Ctrl+Alt+Shift, буква в верхнем регистре", () => {
    expect(formatCombo(combo("a", { ctrl: true }))).toBe("Ctrl+A");
    expect(formatCombo(combo("F6", { shift: true }))).toBe("Shift+F6");
    expect(formatCombo(combo("Enter", { alt: true }))).toBe("Alt+Enter");
    expect(formatCombo(combo("z", { ctrl: true, alt: true, shift: true }))).toBe(
      "Ctrl+Alt+Shift+Z",
    );
  });

  it("без модификаторов — только клавиша", () => {
    expect(formatCombo(combo("F5"))).toBe("F5");
    expect(formatCombo(combo("Delete"))).toBe("Delete");
  });
});

describe("findComboConflict", () => {
  it("возвращает действие, которому уже назначена комбинация", () => {
    // F5 занят copy — конфликт при попытке назначить его view.
    expect(findComboConflict(DEFAULT_KEYMAP, combo("F5"), "view")).toBe("copy");
  });

  it("не считает конфликтом ту же комбинацию у самого действия", () => {
    // F5 уже у copy — для самого copy это не конфликт.
    expect(findComboConflict(DEFAULT_KEYMAP, combo("F5"), "copy")).toBeNull();
  });

  it("возвращает null для свободной комбинации", () => {
    expect(findComboConflict(DEFAULT_KEYMAP, combo("q", { ctrl: true }), "view")).toBeNull();
  });

  it("регистронезависимо для букв", () => {
    // Ctrl+A занят selectAll — назначить его view нельзя (в любом регистре).
    expect(findComboConflict(DEFAULT_KEYMAP, combo("A", { ctrl: true }), "view")).toBe("selectAll");
  });
});

describe("parseKeymap", () => {
  it("не-объект → полный дефолт", () => {
    expect(parseKeymap(null)).toEqual(DEFAULT_KEYMAP);
    expect(parseKeymap(42)).toEqual(DEFAULT_KEYMAP);
    expect(parseKeymap("x")).toEqual(DEFAULT_KEYMAP);
    expect(parseKeymap(undefined)).toEqual(DEFAULT_KEYMAP);
  });

  it("доливает отсутствующие действия из дефолта", () => {
    const parsed = parseKeymap({ view: [{ key: "e", alt: false, shift: false, ctrl: true }] });
    expect(parsed.view).toEqual([{ key: "e", alt: false, shift: false, ctrl: true }]);
    expect(parsed.copy).toEqual(DEFAULT_KEYMAP.copy);
    for (const action of PANEL_ACTIONS) {
      expect(parsed[action]).toBeDefined();
    }
  });

  it("нормализует регистр key при разборе", () => {
    const parsed = parseKeymap({ view: [{ key: "E", alt: false, shift: false, ctrl: true }] });
    expect(parsed.view[0]?.key).toBe("e");
  });

  it("пустой массив combo сохраняется (действие отвязано), не доливается дефолт", () => {
    const parsed = parseKeymap({ trash: [] });
    expect(parsed.trash).toEqual([]);
  });

  it("отбрасывает невалидные combo, оставляя валидные", () => {
    const parsed = parseKeymap({
      view: [
        { key: "F3", alt: false, shift: false, ctrl: false },
        { key: "", alt: false, shift: false, ctrl: false },
        { key: "x", alt: "no", shift: false, ctrl: false },
        null,
      ],
    });
    expect(parsed.view).toEqual([{ key: "F3", alt: false, shift: false, ctrl: false }]);
  });

  it("нечисловой/нестроковый key отбрасывается", () => {
    const parsed = parseKeymap({
      copy: [{ key: 5, alt: false, shift: false, ctrl: false }],
    });
    // Все combo невалидны → пустой массив (не дефолт, т.к. ключ присутствовал).
    expect(parsed.copy).toEqual([]);
  });

  it("round-trip через JSON сохраняет валидную раскладку", () => {
    const custom: Keymap = {
      ...DEFAULT_KEYMAP,
      view: [{ key: "e", alt: false, shift: false, ctrl: true }],
    };
    expect(parseKeymap(JSON.parse(JSON.stringify(custom)))).toEqual(custom);
  });
});

describe("codeToKey", () => {
  it("переводит KeyA..KeyZ → a..z", () => {
    expect(codeToKey("KeyA")).toBe("a");
    expect(codeToKey("KeyD")).toBe("d");
    expect(codeToKey("KeyZ")).toBe("z");
  });

  it("переводит Digit0..Digit9 → 0..9", () => {
    expect(codeToKey("Digit0")).toBe("0");
    expect(codeToKey("Digit5")).toBe("5");
    expect(codeToKey("Digit9")).toBe("9");
  });

  it("возвращает null для спецклавиш (F5, Enter, Backspace)", () => {
    expect(codeToKey("F5")).toBeNull();
    expect(codeToKey("Enter")).toBeNull();
    expect(codeToKey("Backspace")).toBeNull();
    expect(codeToKey("ArrowLeft")).toBeNull();
  });

  it("возвращает null для произвольных строк", () => {
    expect(codeToKey("")).toBeNull();
    expect(codeToKey("garbage")).toBeNull();
  });
});

describe("keyFromEvent", () => {
  it("берёт букву из code (инвариантно к раскладке)", () => {
    // На русской раскладке event.key = "в", но code = "KeyD" → "d".
    expect(keyFromEvent("в", "KeyD")).toBe("d");
  });

  it("берёт цифру из code", () => {
    expect(keyFromEvent("1", "Digit1")).toBe("1");
  });

  it("для спецклавиш — берёт key (code не маппится)", () => {
    expect(keyFromEvent("F5", "F5")).toBe("F5");
    expect(keyFromEvent("Enter", "Enter")).toBe("Enter");
    expect(keyFromEvent("Backspace", "Backspace")).toBe("Backspace");
  });

  it("без code — нормализует key (регистронезависимо)", () => {
    expect(keyFromEvent("A", undefined)).toBe("a");
    expect(keyFromEvent("D", undefined)).toBe("d");
  });

  it("большие буквы key без code нормализуются", () => {
    expect(keyFromEvent("X", undefined)).toBe("x");
  });
});
