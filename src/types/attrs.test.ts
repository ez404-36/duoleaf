import { describe, expect, it } from "vitest";
import { isEmptyChange } from "./attrs";

describe("isEmptyChange", () => {
  it("true для пустого", () => {
    expect(isEmptyChange({})).toBe(true);
  });

  it("false при любом поле", () => {
    expect(isEmptyChange({ mode: 0o644 })).toBe(false);
    expect(isEmptyChange({ uid: 1000 })).toBe(false);
    expect(isEmptyChange({ gid: 1000 })).toBe(false);
    expect(isEmptyChange({ atime: 1 })).toBe(false);
    expect(isEmptyChange({ mtime: 1 })).toBe(false);
  });
});
