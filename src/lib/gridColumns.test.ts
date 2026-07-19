import { describe, expect, it } from "vitest";
import { columnsForTileGrid, computeAutoFillColumns } from "./gridColumns";

describe("computeAutoFillColumns", () => {
  it("считает число колонок repeat(auto-fill, minmax(...))", () => {
    // 3 плитки по 120px с зазором 4px помещаются в 400px: 120*3 + 4*2 = 368 <= 400.
    expect(computeAutoFillColumns(400, 120, 4)).toBe(3);
  });

  it("минимум 1 колонка даже при очень узком контейнере", () => {
    expect(computeAutoFillColumns(50, 120, 4)).toBe(1);
  });

  it("неположительные ширина плитки/контейнера — деградация к 1", () => {
    expect(computeAutoFillColumns(400, 0, 4)).toBe(1);
    expect(computeAutoFillColumns(0, 120, 4)).toBe(1);
  });
});

describe("columnsForTileGrid", () => {
  it("container === null — деградация к 1", () => {
    expect(columnsForTileGrid(null)).toBe(1);
  });

  it("нет плиток внутри контейнера — деградация к 1", () => {
    const div = document.createElement("div");
    expect(columnsForTileGrid(div)).toBe(1);
  });

  it("в jsdom (нулевой layout) деградирует к 1 даже при наличии плиток", () => {
    const div = document.createElement("div");
    const tile = document.createElement("div");
    tile.dataset.testid = "panel-tile-a.txt";
    div.appendChild(tile);
    expect(columnsForTileGrid(div)).toBe(1);
  });
});
