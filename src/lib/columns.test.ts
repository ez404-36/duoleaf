import { describe, expect, it } from "vitest";
import {
  DEFAULT_COLUMN_CONFIG,
  FAVORITES_COLUMN_WIDTH,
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
    expect(sortKeyForColumn("favorites")).toBeUndefined();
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
    expect(isToggleable("favorites")).toBe(false);
  });
});

describe("visibleColumns", () => {
  it("по умолчанию все видимы", () => {
    expect(visibleColumns(DEFAULT_COLUMN_CONFIG)).toEqual([
      "name",
      "size",
      "perms",
      "mtime",
      "favorites",
    ]);
  });
  it("name остаётся даже при скрытой видимости всех прочих", () => {
    const cfg = {
      widths: DEFAULT_COLUMN_CONFIG.widths,
      visibility: { size: false, perms: false, mtime: false },
    };
    // «Избранное» — обязательная служебная колонка, как и `name`.
    expect(visibleColumns(cfg)).toEqual(["name", "favorites"]);
  });
  it("сохраняет порядок при частичной видимости", () => {
    const cfg = {
      widths: DEFAULT_COLUMN_CONFIG.widths,
      visibility: { size: false, perms: true, mtime: false },
    };
    expect(visibleColumns(cfg)).toEqual(["name", "perms", "favorites"]);
  });
});

describe("gridTemplate", () => {
  it("name — гибкая, фиксированные — в px", () => {
    expect(gridTemplate(DEFAULT_COLUMN_CONFIG)).toBe(
      `minmax(${MIN_NAME_WIDTH}px, 1fr) 100px 110px 170px ${FAVORITES_COLUMN_WIDTH}px`,
    );
  });
  it("отражает скрытые колонки", () => {
    const cfg = {
      widths: DEFAULT_COLUMN_CONFIG.widths,
      visibility: { size: false, perms: true, mtime: false },
    };
    expect(gridTemplate(cfg)).toBe(
      `minmax(${MIN_NAME_WIDTH}px, 1fr) 110px ${FAVORITES_COLUMN_WIDTH}px`,
    );
  });
  it("compact: последняя видимая фиксированная колонка сжимается на ширину сайдбара", () => {
    // mtime 170 − 180 → кламп до MIN_COLUMN_WIDTH (48); остальные не трогаются.
    expect(gridTemplate(DEFAULT_COLUMN_CONFIG, true)).toBe(
      `minmax(${MIN_NAME_WIDTH}px, 1fr) 100px 110px ${MIN_COLUMN_WIDTH}px ${FAVORITES_COLUMN_WIDTH}px`,
    );
  });
  it("compact: если колонка шире дефицита, отрезается ровно дефицит", () => {
    const cfg = {
      widths: { ...DEFAULT_COLUMN_CONFIG.widths, mtime: 400 },
      visibility: DEFAULT_COLUMN_CONFIG.visibility,
    };
    expect(gridTemplate(cfg, true)).toBe(
      `minmax(${MIN_NAME_WIDTH}px, 1fr) 100px 110px ${400 - 180}px ${FAVORITES_COLUMN_WIDTH}px`,
    );
  });
  it("compact: последняя видимая — не обязательно mtime", () => {
    const cfg = {
      widths: DEFAULT_COLUMN_CONFIG.widths,
      visibility: { size: false, perms: true, mtime: false },
    };
    expect(gridTemplate(cfg, true)).toBe(
      `minmax(${MIN_NAME_WIDTH}px, 1fr) ${MIN_COLUMN_WIDTH}px ${FAVORITES_COLUMN_WIDTH}px`,
    );
  });
  it("compact без фиксированных колонок не отличается от обычного", () => {
    const cfg = {
      widths: DEFAULT_COLUMN_CONFIG.widths,
      visibility: { size: false, perms: false, mtime: false },
    };
    expect(gridTemplate(cfg, true)).toBe(gridTemplate(cfg, false));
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
  // DEFAULT_COLUMN_CONFIG: size=100, perms=110, mtime=170; favorites=24 всегда.
  it("резервирует место под остальные фиксированные колонки и минимум name", () => {
    // Резерв под size(100)+perms(110)+favorites(24)+MIN_NAME_WIDTH(40) = 274.
    expect(maxWidthForColumn(DEFAULT_COLUMN_CONFIG, "mtime", 600)).toBe(326);
  });
  it("не опускается ниже минимума колонки при недостатке места", () => {
    expect(maxWidthForColumn(DEFAULT_COLUMN_CONFIG, "mtime", 10)).toBe(MIN_COLUMN_WIDTH);
  });
  it("скрытые настраиваемые колонки не резервируются, а favorites резервируется", () => {
    const cfg = {
      widths: DEFAULT_COLUMN_CONFIG.widths,
      visibility: { size: false, perms: true, mtime: true },
    };
    // Резерв под perms(110)+favorites(24)+MIN_NAME_WIDTH(40) = 174
    // (size скрыт — не резервируется).
    expect(maxWidthForColumn(cfg, "mtime", 600)).toBe(426);
  });
});

describe("resizeHandleTarget", () => {
  const cols = visibleColumns(DEFAULT_COLUMN_CONFIG); // ["name", "size", "perms", "mtime", "favorites"]

  it("разделитель всегда ресайзит СЛЕДУЮЩУЮ колонку, а не текущую", () => {
    expect(resizeHandleTarget(cols, 0)).toBe("size"); // после name → size
    expect(resizeHandleTarget(cols, 1)).toBe("perms"); // после size → perms
    expect(resizeHandleTarget(cols, 2)).toBe("mtime"); // после perms → mtime
    // «favorites» — фиксированная служебная колонка: resize-целью быть не может.
    expect(resizeHandleTarget(cols, 3)).toBeUndefined();
  });

  it("для последней видимой колонки (нет следующей) — undefined", () => {
    expect(resizeHandleTarget(cols, 4)).toBeUndefined(); // после favorites — конец
    expect(resizeHandleTarget(["name"], 0)).toBeUndefined();
  });

  it("для несуществующего индекса — undefined", () => {
    expect(resizeHandleTarget(cols, 10)).toBeUndefined();
  });
});
