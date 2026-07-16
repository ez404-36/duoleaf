import { describe, expect, it } from "vitest";
import { baseName, isRoot, joinPath, parentPath } from "./fsPath";

describe("joinPath", () => {
  it("соединяет обычный путь", () => {
    expect(joinPath("/home/user", "file.txt")).toBe("/home/user/file.txt");
  });

  it("от корня", () => {
    expect(joinPath("/", "etc")).toBe("/etc");
    expect(joinPath("", "etc")).toBe("/etc");
  });

  it("нормализует слэши", () => {
    expect(joinPath("/home/", "/file")).toBe("/home/file");
    expect(joinPath("/home/", "file")).toBe("/home/file");
  });
});

describe("parentPath", () => {
  it("родитель вложенного", () => {
    expect(parentPath("/home/user/file")).toBe("/home/user");
    expect(parentPath("/home/user")).toBe("/home");
  });

  it("родитель верхнего уровня = корень", () => {
    expect(parentPath("/home")).toBe("/");
    expect(parentPath("/home/")).toBe("/");
  });

  it("родитель корня = корень", () => {
    expect(parentPath("/")).toBe("/");
    expect(parentPath("")).toBe("/");
  });
});

describe("isRoot", () => {
  it("определяет корень", () => {
    expect(isRoot("/")).toBe(true);
    expect(isRoot("//")).toBe(true);
    expect(isRoot("")).toBe(true);
    expect(isRoot("/home")).toBe(false);
  });
});

describe("baseName", () => {
  it("извлекает последний компонент", () => {
    expect(baseName("/home/user/file.txt")).toBe("file.txt");
    expect(baseName("/home/user/")).toBe("user");
    expect(baseName("file")).toBe("file");
    expect(baseName("/single")).toBe("single");
  });
});
