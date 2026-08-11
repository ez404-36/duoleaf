import { describe, expect, it } from "vitest";
import {
  DEFAULT_FBAR_ACTIONS,
  MAX_FBAR_ACTIONS,
  MIN_FBAR_ACTIONS,
  parseFbarActions,
  reorderFbarActions,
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

  it("сохраняет пользовательский порядок, а не канонический PANEL_ACTIONS", () => {
    // "delete" раньше "search" в PANEL_ACTIONS, но порядок пользователя главнее:
    // это порядок кнопок F-bar, заданный в настройках.
    expect(parseFbarActions(["search", "delete"])).toEqual(["search", "delete"]);
  });

  it("отбрасывает невалидные значения (числа, не-действия, объекты)", () => {
    expect(parseFbarActions(["view", 42, "not-an-action", null, {}])).toEqual(["view"]);
  });

  it("дедуплицирует повторяющиеся действия, оставляя первое вхождение", () => {
    expect(parseFbarActions(["copy", "view", "copy"])).toEqual(["copy", "view"]);
  });

  it("обрезает список до MAX_FBAR_ACTIONS", () => {
    const all = [...PANEL_ACTIONS];
    expect(all.length).toBeGreaterThan(MAX_FBAR_ACTIONS);
    expect(parseFbarActions(all)).toHaveLength(MAX_FBAR_ACTIONS);
    expect(parseFbarActions(all)).toEqual(PANEL_ACTIONS.slice(0, MAX_FBAR_ACTIONS));
  });

  it("обрезает по лимиту в порядке входного массива, а не канонического", () => {
    // Обратный канонический порядок: после обрезки должны остаться первые
    // MAX_FBAR_ACTIONS элементов ИМЕННО входного массива.
    const reversed = [...PANEL_ACTIONS].reverse();
    expect(parseFbarActions(reversed)).toEqual(reversed.slice(0, MAX_FBAR_ACTIONS));
  });

  it("невалидные значения не занимают места в лимите", () => {
    const withNoise = [...PANEL_ACTIONS.slice(0, MAX_FBAR_ACTIONS), "nope", 7].flatMap(
      (item, i) => (i % 2 === 0 ? [item, "not-an-action"] : [item]),
    );
    expect(parseFbarActions(withNoise)).toEqual(PANEL_ACTIONS.slice(0, MAX_FBAR_ACTIONS));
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

  it("дописывает добавленное действие в конец, не трогая порядок остальных", () => {
    // "view" раньше "delete" в PANEL_ACTIONS, но пересортировка затёрла бы
    // расстановку, сделанную пользователем вручную.
    expect(toggleFbarAction(["delete"], "view")).toEqual(["delete", "view"]);
  });

  it("удаление сохраняет пользовательский порядок оставшихся", () => {
    expect(toggleFbarAction(["search", "view", "delete"], "view")).toEqual(["search", "delete"]);
  });

  it("удаление и повторное добавление возвращает действие в конец", () => {
    const removed = toggleFbarAction(["view", "copy", "delete"], "view");
    expect(toggleFbarAction(removed, "view")).toEqual(["copy", "delete", "view"]);
  });
});

describe("reorderFbarActions", () => {
  const base: readonly PanelAction[] = ["view", "copy", "delete", "search"];

  it("перемещает элемент вниз, сдвигая промежуточные вверх", () => {
    expect(reorderFbarActions(base, 0, 2)).toEqual(["copy", "delete", "view", "search"]);
  });

  it("перемещает элемент вверх, сдвигая промежуточные вниз", () => {
    expect(reorderFbarActions(base, 3, 1)).toEqual(["view", "search", "copy", "delete"]);
  });

  it("соседняя перестановка (шаг стрелкой) меняет два элемента местами", () => {
    expect(reorderFbarActions(base, 1, 2)).toEqual(["view", "delete", "copy", "search"]);
  });

  it("перемещение в начало и в конец списка", () => {
    expect(reorderFbarActions(base, 2, 0)).toEqual(["delete", "view", "copy", "search"]);
    expect(reorderFbarActions(base, 0, 3)).toEqual(["copy", "delete", "search", "view"]);
  });

  it("не мутирует исходный массив", () => {
    const source: PanelAction[] = ["view", "copy"];
    reorderFbarActions(source, 0, 1);
    expect(source).toEqual(["view", "copy"]);
  });

  it("from === to — no-op", () => {
    expect(reorderFbarActions(base, 2, 2)).toEqual(base);
  });

  it("индексы вне диапазона — no-op", () => {
    expect(reorderFbarActions(base, -1, 2)).toEqual(base);
    expect(reorderFbarActions(base, 0, 4)).toEqual(base);
    expect(reorderFbarActions(base, 9, 0)).toEqual(base);
  });

  it("дробные/нечисловые индексы — no-op", () => {
    expect(reorderFbarActions(base, 1.5, 0)).toEqual(base);
    expect(reorderFbarActions(base, 0, Number.NaN)).toEqual(base);
  });

  it("список из одного элемента — no-op при любом индексе", () => {
    const single: readonly PanelAction[] = ["view"];
    expect(reorderFbarActions(single, 0, 0)).toEqual(single);
    expect(reorderFbarActions(single, 0, 1)).toEqual(single);
  });

  it("пустой список — no-op (не бросает)", () => {
    expect(reorderFbarActions([], 0, 0)).toEqual([]);
  });

  it("сохраняет состав списка при любой перестановке", () => {
    const next = reorderFbarActions(base, 3, 0);
    expect([...next].sort()).toEqual([...base].sort());
  });
});
