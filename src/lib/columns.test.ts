import { describe, expect, it } from "vitest";
import {
  DEFAULT_COLUMN_CONFIG,
  MAX_COLUMN_WIDTH,
  MIN_COLUMN_WIDTH,
  clampWidth,
  gridTemplate,
  isToggleable,
  setColumnWidth,
  sortKeyForColumn,
  toggleColumn,
  visibleColumns,
} from "./columns";

describe("clampWidth", () => {
  it("ограничивает снизу", () => {
    expect(clampWidth(0)).toBe(MIN_COLUMN_WIDTH);
  });
  it("ограничивает сверху", () => {
    expect(clampWidth(10_000)).toBe(MAX_COLUMN_WIDTH);
  });
  it("округляет дробное", () => {
    expect(clampWidth(120.6)).toBe(121);
  });
});

describe("sortKeyForColumn", () => {
  it("маппит колонку в одноимённый ключ сортировки", () => {
    expect(sortKeyForColumn("name")).toBe("name");
    expect(sortKeyForColumn("perms")).toBe("perms");
  });
});

describe("isToggleable", () => {
  it("name нельзя переключать", () => {
    expect(isToggleable("name")).toBe(false);
  });
  it("остальные — можно", () => {
    expect(isToggleable("size")).toBe(true);
    expect(isToggleable("perms")).toBe(true);
    expect(isToggleable("mtime")).toBe(true);
  });
});

describe("visibleColumns", () => {
  it("по умолчанию все видимы", () => {
    expect(visibleColumns(DEFAULT_COLUMN_CONFIG)).toEqual(["name", "size", "perms", "mtime"]);
  });
  it("name остаётся даже при скрытой видимости всех прочих", () => {
    const cfg = {
      widths: DEFAULT_COLUMN_CONFIG.widths,
      visibility: { size: false, perms: false, mtime: false },
    };
    expect(visibleColumns(cfg)).toEqual(["name"]);
  });
  it("сохраняет порядок при частичной видимости", () => {
    const cfg = {
      widths: DEFAULT_COLUMN_CONFIG.widths,
      visibility: { size: false, perms: true, mtime: false },
    };
    expect(visibleColumns(cfg)).toEqual(["name", "perms"]);
  });
});

describe("gridTemplate", () => {
  it("name — гибкая, фиксированные — в px", () => {
    expect(gridTemplate(DEFAULT_COLUMN_CONFIG)).toBe("minmax(80px, 1fr) 100px 110px 150px");
  });
  it("отражает скрытые колонки", () => {
    const cfg = {
      widths: DEFAULT_COLUMN_CONFIG.widths,
      visibility: { size: false, perms: true, mtime: false },
    };
    expect(gridTemplate(cfg)).toBe("minmax(80px, 1fr) 110px");
  });
});

describe("toggleColumn", () => {
  it("инвертирует видимость и не мутирует вход", () => {
    const next = toggleColumn(DEFAULT_COLUMN_CONFIG, "size");
    expect(next.visibility.size).toBe(false);
    expect(DEFAULT_COLUMN_CONFIG.visibility.size).toBe(true);
  });
});

describe("setColumnWidth", () => {
  it("устанавливает ограниченную ширину, не мутируя вход", () => {
    const next = setColumnWidth(DEFAULT_COLUMN_CONFIG, "size", 5);
    expect(next.widths.size).toBe(MIN_COLUMN_WIDTH);
    expect(DEFAULT_COLUMN_CONFIG.widths.size).toBe(100);
  });
});
