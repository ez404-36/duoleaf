import { describe, expect, it } from "vitest";
import {
  DEFAULT_FBAR_ACTIONS,
  MAX_FBAR_ACTIONS,
  MIN_FBAR_ACTIONS,
  parseFbarActions,
  toggleFbarAction,
} from "./functionKeyBar";
import { PANEL_ACTIONS } from "./panelShortcuts";
import type { PanelAction } from "./panelShortcuts";

describe("parseFbarActions", () => {
  it("не массив → дефолт", () => {
    expect(parseFbarActions(undefined)).toEqual(DEFAULT_FBAR_ACTIONS);
    expect(parseFbarActions(null)).toEqual(DEFAULT_FBAR_ACTIONS);
    expect(parseFbarActions("view")).toEqual(DEFAULT_FBAR_ACTIONS);
    expect(parseFbarActions({ view: true })).toEqual(DEFAULT_FBAR_ACTIONS);
  });

  it("пустой массив → дефолт (F-bar никогда не пуст)", () => {
    expect(parseFbarActions([])).toEqual(DEFAULT_FBAR_ACTIONS);
  });

  it("валидный список сохраняется, приводится к каноническому порядку", () => {
    // "delete" раньше "search" в PANEL_ACTIONS, хотя во входном массиве наоборот.
    expect(parseFbarActions(["search", "delete"])).toEqual(["delete", "search"]);
  });

  it("отбрасывает невалидные значения (числа, не-действия, объекты)", () => {
    expect(parseFbarActions(["view", 42, "not-an-action", null, {}])).toEqual(["view"]);
  });

  it("дедуплицирует повторяющиеся действия", () => {
    expect(parseFbarActions(["view", "view", "copy", "view"])).toEqual(["view", "copy"]);
  });

  it("обрезает список до MAX_FBAR_ACTIONS", () => {
    const all = [...PANEL_ACTIONS];
    expect(all.length).toBeGreaterThan(MAX_FBAR_ACTIONS);
    expect(parseFbarActions(all)).toHaveLength(MAX_FBAR_ACTIONS);
    expect(parseFbarActions(all)).toEqual(PANEL_ACTIONS.slice(0, MAX_FBAR_ACTIONS));
  });

  it("после обрезки/фильтрации пустой список деградирует к дефолту", () => {
    expect(parseFbarActions(["not-an-action", 1, null])).toEqual(DEFAULT_FBAR_ACTIONS);
  });
});

describe("toggleFbarAction", () => {
  it("добавляет отсутствующее действие в канонический порядок", () => {
    const next = toggleFbarAction(["view"], "copy");
    expect(next).toEqual(["view", "copy"]);
  });

  it("убирает присутствующее действие", () => {
    const next = toggleFbarAction(["view", "copy"], "view");
    expect(next).toEqual(["copy"]);
  });

  it("не убирает последнее оставшееся действие (no-op)", () => {
    const current: readonly PanelAction[] = ["view"];
    const next = toggleFbarAction(current, "view");
    expect(next).toEqual(["view"]);
  });

  it("не добавляет действие сверх MAX_FBAR_ACTIONS (no-op)", () => {
    const full = PANEL_ACTIONS.slice(0, MAX_FBAR_ACTIONS);
    const extra = PANEL_ACTIONS.find((a) => !full.includes(a));
    expect(extra).toBeDefined();
    const next = toggleFbarAction(full, extra!);
    expect(next).toEqual(full);
    expect(next).toHaveLength(MAX_FBAR_ACTIONS);
  });

  it("на границе MIN_FBAR_ACTIONS корректно убирает предпоследнее", () => {
    expect(MIN_FBAR_ACTIONS).toBe(1);
    const next = toggleFbarAction(["view", "copy"], "copy");
    expect(next).toEqual(["view"]);
  });

  it("вставляет добавленное действие в канонический порядок, а не в конец", () => {
    // "view" раньше "delete" в PANEL_ACTIONS.
    const next = toggleFbarAction(["delete"], "view");
    expect(next).toEqual(["view", "delete"]);
  });
});
