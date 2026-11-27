import { describe, expect, it } from "vitest";
import {
  PANEL_ACTIONS,
  actionForEvent,
  isEditableTarget,
  requiresTarget,
  requiresWritableParent,
} from "./panelShortcuts";
import type { PanelAction } from "./panelShortcuts";
import { DEFAULT_KEYMAP } from "./keymap";

/**
 * Обёртка над `actionForEvent` с дефолтной раскладкой — проверяет обратную
 * совместимость: `DEFAULT_KEYMAP` даёт ровно прежнее поведение хардкода.
 */
function act(
  key: string,
  altKey: boolean,
  shiftKey = false,
  ctrlKey = false,
): PanelAction | null {
  return actionForEvent(DEFAULT_KEYMAP, key, altKey, shiftKey, ctrlKey);
}

describe("actionForEvent", () => {
  it("сопоставляет функциональные клавиши TC", () => {
    expect(act("F3", false)).toBe("view");
    expect(act("F5", false)).toBe("copy");
    expect(act("F6", false)).toBe("move");
    expect(act("F7", false)).toBe("mkdir");
    expect(act("F8", false)).toBe("delete");
    expect(act("Delete", false)).toBe("trash");
    expect(act("Backspace", false)).toBe("up");
    expect(act("F2", false)).toBe("refresh");
  });

  it("Shift+Delete → delete (безвозвратно, минуя корзину)", () => {
    expect(act("Delete", false, true)).toBe("delete");
    // Обычный Delete без Shift — в корзину.
    expect(act("Delete", false, false)).toBe("trash");
  });

  it("Ctrl+A → selectAll", () => {
    expect(act("a", false, false, true)).toBe("selectAll");
    expect(act("A", false, false, true)).toBe("selectAll");
    // Без Ctrl — не привязано.
    expect(act("a", false, false, false)).toBeNull();
    // Ctrl+Alt+A — не должно срабатывать как selectAll (Alt-ветка).
    expect(act("a", true, false, true)).toBeNull();
  });

  it("Ctrl+F → filter (не конфликтует с Ctrl+A)", () => {
    expect(act("f", false, false, true)).toBe("filter");
    expect(act("F", false, false, true)).toBe("filter");
    // Ctrl+A остаётся selectAll — не перехвачен фильтром.
    expect(act("a", false, false, true)).toBe("selectAll");
    // Без Ctrl — не привязано.
    expect(act("f", false, false, false)).toBeNull();
    // Ctrl+Alt+F — Alt-ветка, не фильтр.
    expect(act("f", true, false, true)).toBeNull();
  });

  it("Ctrl+T/W/Tab → newTab/closeTab/nextTab (вкладки директорий)", () => {
    expect(act("t", false, false, true)).toBe("newTab");
    expect(act("T", false, false, true)).toBe("newTab");
    expect(act("w", false, false, true)).toBe("closeTab");
    expect(act("W", false, false, true)).toBe("closeTab");
    expect(act("Tab", false, false, true)).toBe("nextTab");
    // Не конфликтуют с Ctrl+A / Ctrl+F.
    expect(act("a", false, false, true)).toBe("selectAll");
    expect(act("f", false, false, true)).toBe("filter");
    // Без Ctrl — t не привязана; Tab — переключение панели (switchPanel),
    // nextTab остаётся только на Ctrl+Tab.
    expect(act("t", false, false, false)).toBeNull();
    expect(act("Tab", false, false, false)).toBe("switchPanel");
    // Ctrl+стрелки — направленный переход между панелями.
    expect(act("ArrowLeft", false, false, true)).toBe("focusLeftPanel");
    expect(act("ArrowRight", false, false, true)).toBe("focusRightPanel");
    // Без Ctrl стрелки не привязаны (навигация курсором, не keymap).
    expect(act("ArrowLeft", false, false, false)).toBeNull();
    expect(act("ArrowRight", false, false, false)).toBeNull();
    // Ctrl+Alt+T — Alt-ветка, не newTab.
    expect(act("t", true, false, true)).toBeNull();
  });

  it("Alt+Enter → properties", () => {
    expect(act("Enter", true)).toBe("properties");
  });

  it("Ctrl+M → multiRename (групповое переименование)", () => {
    expect(act("m", false, false, true)).toBe("multiRename");
    expect(act("M", false, false, true)).toBe("multiRename");
    // Без Ctrl — не привязано.
    expect(act("m", false, false, false)).toBeNull();
    // Ctrl+Alt+M — Alt-ветка, не multiRename.
    expect(act("m", true, false, true)).toBeNull();
  });

  it("Ctrl+C/X/V → clipCopy/clipCut/clipPaste (файловый буфер обмена)", () => {
    expect(act("c", false, false, true)).toBe("clipCopy");
    expect(act("C", false, false, true)).toBe("clipCopy");
    expect(act("x", false, false, true)).toBe("clipCut");
    expect(act("X", false, false, true)).toBe("clipCut");
    expect(act("v", false, false, true)).toBe("clipPaste");
    expect(act("V", false, false, true)).toBe("clipPaste");
    // Без Ctrl — не привязано.
    expect(act("c", false, false, false)).toBeNull();
    expect(act("v", false, false, false)).toBeNull();
    // Ctrl+Alt+C/V — Alt-ветка, не буфер обмена.
    expect(act("c", true, false, true)).toBeNull();
    expect(act("v", true, false, true)).toBeNull();
  });

  it("Ctrl+D → hotlist (быстрый доступ к путям)", () => {
    expect(act("d", false, false, true)).toBe("hotlist");
    expect(act("D", false, false, true)).toBe("hotlist");
    // Без Ctrl — не привязано.
    expect(act("d", false, false, false)).toBeNull();
    // Ctrl+Alt+D — Alt-ветка, не hotlist.
    expect(act("d", true, false, true)).toBeNull();
    // Не конфликтует с другими Ctrl-действиями.
    expect(act("a", false, false, true)).toBe("selectAll");
  });

  it("буквенные шорткаты матчятся по event.code (инвариантно к раскладке)", () => {
    // На русской раскладке event.key="в" для D, но code="KeyD" → "d".
    expect(actionForEvent(DEFAULT_KEYMAP, "в", false, false, true, "KeyD")).toBe("hotlist");
    // Ctrl+A на русской — key="ф", code="KeyA" → "a".
    expect(actionForEvent(DEFAULT_KEYMAP, "ф", false, false, true, "KeyA")).toBe("selectAll");
    // Ctrl+F на русской — key="а", code="KeyF" → "f".
    expect(actionForEvent(DEFAULT_KEYMAP, "а", false, false, true, "KeyF")).toBe("filter");
    // Без code — прежнее поведение (по key): "в" не матчит "d".
    expect(actionForEvent(DEFAULT_KEYMAP, "в", false, false, true)).toBeNull();
    // Спецклавиши: code не меняет матчинг (F5 стабилен в любой раскладке).
    expect(actionForEvent(DEFAULT_KEYMAP, "F5", false, false, false, "F5")).toBe("copy");
  });

  it("Alt+F7 → search, F7 без Alt → mkdir", () => {
    expect(act("F7", true)).toBe("search");
    expect(act("F7", false)).toBe("mkdir");
  });

  it("Alt+F5 → archive, F5 без Alt → copy", () => {
    expect(act("F5", true)).toBe("archive");
    expect(act("F5", false)).toBe("copy");
  });

  it("Alt+F9 → extract, F9 без Alt не привязан", () => {
    expect(act("F9", true)).toBe("extract");
    expect(act("F9", false)).toBeNull();
  });

  it("Shift+F6 → rename, F6 без Shift → move", () => {
    expect(act("F6", false, true)).toBe("rename");
    expect(act("F6", false, false)).toBe("move");
    // F5 без Shift — copy.
    expect(act("F5", false, false)).toBe("copy");
    // Матчинг строгий по всем модификаторам: Shift+F5 НЕ привязан к copy
    // (в отличие от прежнего «мягкого» свитча, игнорировавшего Shift для F5).
    // Это осознанно — Shift+F5 в TC = «копировать с переименованием», иное
    // действие; пользователь при желании может назначить его отдельно.
    expect(act("F5", false, true)).toBeNull();
  });

  it("Enter без Alt не привязан", () => {
    expect(act("Enter", false)).toBeNull();
  });

  it("null для непривязанных клавиш", () => {
    expect(act("a", false)).toBeNull();
    expect(act("F9", false)).toBeNull();
  });

  it("использует переданную (кастомную) раскладку, а не дефолт", () => {
    // Переназначаем view на Ctrl+E, отвязываем F3 полностью.
    const custom = {
      ...DEFAULT_KEYMAP,
      view: [{ key: "e", alt: false, shift: false, ctrl: true }],
    };
    expect(actionForEvent(custom, "e", false, false, true)).toBe("view");
    // F3 больше не привязан к view в кастомной раскладке.
    expect(actionForEvent(custom, "F3", false)).toBeNull();
    // Остальные действия — как в дефолте (copy на F5).
    expect(actionForEvent(custom, "F5", false)).toBe("copy");
  });
});

describe("requiresTarget", () => {
  it("view/copy/move/delete/trash/rename/properties/archive/extract/multiRename требуют цель", () => {
    expect(requiresTarget("view")).toBe(true);
    expect(requiresTarget("copy")).toBe(true);
    expect(requiresTarget("move")).toBe(true);
    expect(requiresTarget("delete")).toBe(true);
    expect(requiresTarget("trash")).toBe(true);
    expect(requiresTarget("rename")).toBe(true);
    expect(requiresTarget("properties")).toBe(true);
    expect(requiresTarget("archive")).toBe(true);
    expect(requiresTarget("extract")).toBe(true);
    expect(requiresTarget("multiRename")).toBe(true);
    // Копировать/вырезать в буфер требуют цель.
    expect(requiresTarget("clipCopy")).toBe(true);
    expect(requiresTarget("clipCut")).toBe(true);
  });

  it("mkdir/up/refresh/search/selectAll/filter не требуют цель", () => {
    expect(requiresTarget("mkdir")).toBe(false);
    expect(requiresTarget("up")).toBe(false);
    expect(requiresTarget("refresh")).toBe(false);
    expect(requiresTarget("search")).toBe(false);
    expect(requiresTarget("selectAll")).toBe(false);
    expect(requiresTarget("filter")).toBe(false);
    expect(requiresTarget("newTab")).toBe(false);
    expect(requiresTarget("closeTab")).toBe(false);
    expect(requiresTarget("nextTab")).toBe(false);
    // Вставка не требует цель (зависит от буфера, а не от выделения панели).
    expect(requiresTarget("clipPaste")).toBe(false);
  });
});

describe("requiresWritableParent", () => {
  it("delete/trash/rename требуют write на родительскую директорию", () => {
    expect(requiresWritableParent("delete")).toBe(true);
    expect(requiresWritableParent("trash")).toBe(true);
    expect(requiresWritableParent("rename")).toBe(true);
  });

  it("остальные действия — не требуют (покрыт весь PANEL_ACTIONS)", () => {
    // Явный перечень «гейтимых» действий: добавление нового действия в
    // PANEL_ACTIONS не должно случайно попасть под гейтинг.
    const gated: readonly PanelAction[] = ["delete", "trash", "rename"];
    for (const action of PANEL_ACTIONS) {
      expect(requiresWritableParent(action)).toBe(gated.includes(action));
    }
  });

  it("move/clipCut/multiRename осознанно НЕ гейтятся", () => {
    // move/clipCut — техдолг вне скоупа; multiRename открывает диалог всегда.
    expect(requiresWritableParent("move")).toBe(false);
    expect(requiresWritableParent("clipCut")).toBe(false);
    expect(requiresWritableParent("multiRename")).toBe(false);
  });

  it("не пересекается по смыслу с requiresTarget: mkdir не требует ни того, ни другого", () => {
    expect(requiresTarget("mkdir")).toBe(false);
    expect(requiresWritableParent("mkdir")).toBe(false);
  });
});

describe("isEditableTarget", () => {
  it("input/textarea/select — редактируемые", () => {
    expect(isEditableTarget(document.createElement("input"))).toBe(true);
    expect(isEditableTarget(document.createElement("textarea"))).toBe(true);
    expect(isEditableTarget(document.createElement("select"))).toBe(true);
  });

  it("contenteditable — редактируемый", () => {
    // jsdom не вычисляет `isContentEditable` из атрибута, поэтому задаём флаг
    // напрямую (в реальном браузере он выставляется движком). Проверяем именно
    // ветку `isContentEditable === true`.
    const div = document.createElement("div");
    Object.defineProperty(div, "isContentEditable", { value: true });
    expect(isEditableTarget(div)).toBe(true);
  });

  it("обычные элементы и null — не редактируемые", () => {
    expect(isEditableTarget(document.createElement("div"))).toBe(false);
    expect(isEditableTarget(document.createElement("button"))).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });
});
