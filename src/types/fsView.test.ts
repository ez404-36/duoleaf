import { describe, expect, it } from "vitest";
import { isViewContent } from "./fsView";

describe("isViewContent", () => {
  it("принимает text", () => {
    expect(isViewContent({ kind: "text", text: "x" })).toBe(true);
  });

  it("принимает image", () => {
    expect(isViewContent({ kind: "image", base64: "AA", mime: "image/png" })).toBe(true);
  });

  it("принимает binary", () => {
    expect(isViewContent({ kind: "binary", hexPreview: "00 ff", size: 2 })).toBe(true);
  });

  it("принимает toolarge", () => {
    expect(isViewContent({ kind: "toolarge", size: 100, limit: 50 })).toBe(true);
  });

  it("отклоняет не-объект", () => {
    expect(isViewContent(null)).toBe(false);
    expect(isViewContent("x")).toBe(false);
  });

  it("отклоняет неизвестный kind", () => {
    expect(isViewContent({ kind: "weird" })).toBe(false);
  });

  it("отклоняет некорректные поля", () => {
    expect(isViewContent({ kind: "text", text: 5 })).toBe(false);
    expect(isViewContent({ kind: "image", base64: "x" })).toBe(false);
    expect(isViewContent({ kind: "binary", hexPreview: "x", size: "2" })).toBe(false);
    expect(isViewContent({ kind: "toolarge", size: 1 })).toBe(false);
  });
});
