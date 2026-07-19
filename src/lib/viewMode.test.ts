import { describe, expect, it } from "vitest";
import { DEFAULT_VIEW_MODE, isViewMode, VIEW_MODES } from "./viewMode";

describe("viewMode", () => {
  it("дефолт — плоский список", () => {
    expect(DEFAULT_VIEW_MODE).toBe("list");
  });

  it("список режимов содержит все четыре режима в стабильном порядке", () => {
    expect(VIEW_MODES).toEqual(["list", "tree", "tilesSmall", "tilesLarge"]);
  });

  it("isViewMode принимает валидные режимы", () => {
    for (const mode of VIEW_MODES) {
      expect(isViewMode(mode)).toBe(true);
    }
  });

  it("isViewMode отвергает невалидные значения и null", () => {
    expect(isViewMode("grid")).toBe(false);
    expect(isViewMode("")).toBe(false);
    expect(isViewMode(null)).toBe(false);
  });
});
