import { describe, expect, it } from "vitest";
import { actionForEvent, requiresTarget } from "./panelShortcuts";

describe("actionForEvent", () => {
  it("сопоставляет функциональные клавиши TC", () => {
    expect(actionForEvent("F3", false)).toBe("view");
    expect(actionForEvent("F5", false)).toBe("copy");
    expect(actionForEvent("F6", false)).toBe("move");
    expect(actionForEvent("F7", false)).toBe("mkdir");
    expect(actionForEvent("F8", false)).toBe("delete");
    expect(actionForEvent("Delete", false)).toBe("delete");
    expect(actionForEvent("Backspace", false)).toBe("up");
    expect(actionForEvent("F2", false)).toBe("refresh");
  });

  it("Alt+Enter → properties", () => {
    expect(actionForEvent("Enter", true)).toBe("properties");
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

  it("Enter без Alt не привязан", () => {
    expect(actionForEvent("Enter", false)).toBeNull();
  });

  it("null для непривязанных клавиш", () => {
    expect(actionForEvent("a", false)).toBeNull();
    expect(actionForEvent("F9", false)).toBeNull();
  });
});

describe("requiresTarget", () => {
  it("view/copy/move/delete/properties/archive/extract требуют цель", () => {
    expect(requiresTarget("view")).toBe(true);
    expect(requiresTarget("copy")).toBe(true);
    expect(requiresTarget("move")).toBe(true);
    expect(requiresTarget("delete")).toBe(true);
    expect(requiresTarget("properties")).toBe(true);
    expect(requiresTarget("archive")).toBe(true);
    expect(requiresTarget("extract")).toBe(true);
  });

  it("mkdir/up/refresh/search не требуют цель", () => {
    expect(requiresTarget("mkdir")).toBe(false);
    expect(requiresTarget("up")).toBe(false);
    expect(requiresTarget("refresh")).toBe(false);
    expect(requiresTarget("search")).toBe(false);
  });
});
