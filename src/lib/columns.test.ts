import { describe, expect, it } from "vitest";
import {
  DEFAULT_COLUMN_CONFIG,
  MAX_COLUMN_WIDTH,
  MIN_COLUMN_WIDTH,
  MIN_NAME_WIDTH,
  clampWidth,
  gridTemplate,
  isToggleable,
  maxWidthForColumn,
  resizeHandleTarget,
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
    expect(gridTemplate(DEFAULT_COLUMN_CONFIG)).toBe(
      `minmax(${MIN_NAME_WIDTH}px, 1fr) 100px 110px 170px`,
    );
  });
  it("отражает скрытые колонки", () => {
    const cfg = {
      widths: DEFAULT_COLUMN_CONFIG.widths,
      visibility: { size: false, perms: true, mtime: false },
    };
    expect(gridTemplate(cfg)).toBe(`minmax(${MIN_NAME_WIDTH}px, 1fr) 110px`);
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

describe("maxWidthForColumn", () => {
  // DEFAULT_COLUMN_CONFIG: size=100, perms=110, mtime=170, все видимы.
  it("резервирует место под остальные фиксированные колонки и минимум name", () => {
    // Резерв под size(100)+perms(110)+MIN_NAME_WIDTH(40) = 250.
    expect(maxWidthForColumn(DEFAULT_COLUMN_CONFIG, "mtime", 600)).toBe(350);
  });
  it("не опускается ниже минимума колонки при недостатке места", () => {
    expect(maxWidthForColumn(DEFAULT_COLUMN_CONFIG, "mtime", 10)).toBe(MIN_COLUMN_WIDTH);
  });
  it("игнорирует скрытые колонки при подсчёте резерва", () => {
    const cfg = {
      widths: DEFAULT_COLUMN_CONFIG.widths,
      visibility: { size: false, perms: true, mtime: true },
    };
    // Резерв под perms(110)+MIN_NAME_WIDTH(40) = 150 (size скрыт — не резервируется).
    expect(maxWidthForColumn(cfg, "mtime", 600)).toBe(450);
  });
});

describe("resizeHandleTarget", () => {
  const cols = visibleColumns(DEFAULT_COLUMN_CONFIG); // ["name", "size", "perms", "mtime"]

  it("разделитель всегда ресайзит СЛЕДУЮЩУЮ колонку, а не текущую", () => {
    expect(resizeHandleTarget(cols, 0)).toBe("size"); // после name → size
    expect(resizeHandleTarget(cols, 1)).toBe("perms"); // после size → perms
    expect(resizeHandleTarget(cols, 2)).toBe("mtime"); // после perms → mtime
  });

  it("для последней видимой колонки (нет следующей) — undefined", () => {
    expect(resizeHandleTarget(cols, 3)).toBeUndefined(); // после mtime — конец
    expect(resizeHandleTarget(["name"], 0)).toBeUndefined();
  });

  it("для несуществующего индекса — undefined", () => {
    expect(resizeHandleTarget(cols, 10)).toBeUndefined();
  });
});
