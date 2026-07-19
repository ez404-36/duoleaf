import { describe, expect, it } from "vitest";
import { actionForEvent, isEditableTarget, requiresTarget } from "./panelShortcuts";

describe("actionForEvent", () => {
  it("сопоставляет функциональные клавиши TC", () => {
    expect(actionForEvent("F3", false)).toBe("view");
    expect(actionForEvent("F5", false)).toBe("copy");
    expect(actionForEvent("F6", false)).toBe("move");
    expect(actionForEvent("F7", false)).toBe("mkdir");
    expect(actionForEvent("F8", false)).toBe("delete");
    expect(actionForEvent("Delete", false)).toBe("trash");
    expect(actionForEvent("Backspace", false)).toBe("up");
    expect(actionForEvent("F2", false)).toBe("refresh");
  });

  it("Shift+Delete → delete (безвозвратно, минуя корзину)", () => {
    expect(actionForEvent("Delete", false, true)).toBe("delete");
    // Обычный Delete без Shift — в корзину.
    expect(actionForEvent("Delete", false, false)).toBe("trash");
  });

  it("Ctrl+A → selectAll", () => {
    expect(actionForEvent("a", false, false, true)).toBe("selectAll");
    expect(actionForEvent("A", false, false, true)).toBe("selectAll");
    // Без Ctrl — не привязано.
    expect(actionForEvent("a", false, false, false)).toBeNull();
    // Ctrl+Alt+A — не должно срабатывать как selectAll (Alt-ветка).
    expect(actionForEvent("a", true, false, true)).toBeNull();
  });

  it("Ctrl+F → filter (не конфликтует с Ctrl+A)", () => {
    expect(actionForEvent("f", false, false, true)).toBe("filter");
    expect(actionForEvent("F", false, false, true)).toBe("filter");
    // Ctrl+A остаётся selectAll — не перехвачен фильтром.
    expect(actionForEvent("a", false, false, true)).toBe("selectAll");
    // Без Ctrl — не привязано.
    expect(actionForEvent("f", false, false, false)).toBeNull();
    // Ctrl+Alt+F — Alt-ветка, не фильтр.
    expect(actionForEvent("f", true, false, true)).toBeNull();
  });

  it("Ctrl+T/W/Tab → newTab/closeTab/nextTab (вкладки директорий)", () => {
    expect(actionForEvent("t", false, false, true)).toBe("newTab");
    expect(actionForEvent("T", false, false, true)).toBe("newTab");
    expect(actionForEvent("w", false, false, true)).toBe("closeTab");
    expect(actionForEvent("W", false, false, true)).toBe("closeTab");
    expect(actionForEvent("Tab", false, false, true)).toBe("nextTab");
    // Не конфликтуют с Ctrl+A / Ctrl+F.
    expect(actionForEvent("a", false, false, true)).toBe("selectAll");
    expect(actionForEvent("f", false, false, true)).toBe("filter");
    // Без Ctrl — не привязаны (Tab без модификаторов — не nextTab).
    expect(actionForEvent("t", false, false, false)).toBeNull();
    expect(actionForEvent("Tab", false, false, false)).toBeNull();
    // Ctrl+Alt+T — Alt-ветка, не newTab.
    expect(actionForEvent("t", true, false, true)).toBeNull();
  });

  it("Alt+Enter → properties", () => {
    expect(actionForEvent("Enter", true)).toBe("properties");
  });

  it("Ctrl+M → multiRename (групповое переименование)", () => {
    expect(actionForEvent("m", false, false, true)).toBe("multiRename");
    expect(actionForEvent("M", false, false, true)).toBe("multiRename");
    // Без Ctrl — не привязано.
    expect(actionForEvent("m", false, false, false)).toBeNull();
    // Ctrl+Alt+M — Alt-ветка, не multiRename.
    expect(actionForEvent("m", true, false, true)).toBeNull();
  });

  it("Ctrl+C/X/V → clipCopy/clipCut/clipPaste (файловый буфер обмена)", () => {
    expect(actionForEvent("c", false, false, true)).toBe("clipCopy");
    expect(actionForEvent("C", false, false, true)).toBe("clipCopy");
    expect(actionForEvent("x", false, false, true)).toBe("clipCut");
    expect(actionForEvent("X", false, false, true)).toBe("clipCut");
    expect(actionForEvent("v", false, false, true)).toBe("clipPaste");
    expect(actionForEvent("V", false, false, true)).toBe("clipPaste");
    // Без Ctrl — не привязано.
    expect(actionForEvent("c", false, false, false)).toBeNull();
    expect(actionForEvent("v", false, false, false)).toBeNull();
    // Ctrl+Alt+C/V — Alt-ветка, не буфер обмена.
    expect(actionForEvent("c", true, false, true)).toBeNull();
    expect(actionForEvent("v", true, false, true)).toBeNull();
  });

  it("Alt+F7 → search, F7 без Alt → mkdir", () => {
    expect(actionForEvent("F7", true)).toBe("search");
    expect(actionForEvent("F7", false)).toBe("mkdir");
  });

  it("Alt+F5 → archive, F5 без Alt → copy", () => {
    expect(actionForEvent("F5", true)).toBe("archive");
    expect(actionForEvent("F5", false)).toBe("copy");
  });

  it("Alt+F9 → extract, F9 без Alt не привязан", () => {
    expect(actionForEvent("F9", true)).toBe("extract");
    expect(actionForEvent("F9", false)).toBeNull();
  });

  it("Shift+F6 → rename, F6 без Shift → move", () => {
    expect(actionForEvent("F6", false, true)).toBe("rename");
    expect(actionForEvent("F6", false, false)).toBe("move");
    // Shift без F6 не влияет на прочие клавиши.
    expect(actionForEvent("F5", false, true)).toBe("copy");
  });

  it("Enter без Alt не привязан", () => {
    expect(actionForEvent("Enter", false)).toBeNull();
  });

  it("null для непривязанных клавиш", () => {
    expect(actionForEvent("a", false)).toBeNull();
    expect(actionForEvent("F9", false)).toBeNull();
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
