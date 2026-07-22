import { describe, expect, it } from "vitest";
import { baseName, isRoot, joinPath, parentPath, stripTrailingSep, withTrailingSep } from "./fsPath";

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

describe("Windows drive-letter пути", () => {
  describe("joinPath", () => {
    it("соединяет от корня диска без удвоения разделителя", () => {
      expect(joinPath("C:\\", "Users")).toBe("C:\\Users");
    });
    it("соединяет вложенный путь", () => {
      expect(joinPath("C:\\Users", "docs")).toBe("C:\\Users\\docs");
    });
    it("нормализует ведущие разделители имени", () => {
      expect(joinPath("C:\\Users", "\\docs")).toBe("C:\\Users\\docs");
    });
    it("трактует прямой слэш как разделитель (C:/)", () => {
      expect(joinPath("C:/", "Users")).toBe("C:\\Users");
    });
  });

  describe("parentPath", () => {
    it("родитель вложенного", () => {
      expect(parentPath("C:\\Users\\docs")).toBe("C:\\Users");
    });
    it("родитель верхнего уровня = корень диска", () => {
      expect(parentPath("C:\\Users")).toBe("C:\\");
    });
    it("родитель корня диска = корень диска", () => {
      expect(parentPath("C:\\")).toBe("C:\\");
      expect(parentPath("C:")).toBe("C:\\");
    });
  });

  describe("isRoot", () => {
    it("определяет корень диска", () => {
      expect(isRoot("C:\\")).toBe(true);
      expect(isRoot("C:")).toBe(true);
      expect(isRoot("C:/")).toBe(true);
      expect(isRoot("C:\\Users")).toBe(false);
    });
  });

  describe("baseName", () => {
    it("извлекает последний компонент", () => {
      expect(baseName("C:\\Users\\file.txt")).toBe("file.txt");
      expect(baseName("C:\\Users")).toBe("Users");
    });
    it("для корня диска — сам корень", () => {
      expect(baseName("C:\\")).toBe("C:");
    });
  });
});

describe("withTrailingSep", () => {
  it("добавляет / к POSIX-пути без него", () => {
    expect(withTrailingSep("/home/user")).toBe("/home/user/");
  });

  it("не удваивает / у уже завершённого POSIX-пути", () => {
    expect(withTrailingSep("/home/user/")).toBe("/home/user/");
  });

  it("POSIX-корень остаётся /", () => {
    expect(withTrailingSep("/")).toBe("/");
  });

  it("пустая строка не форматируется", () => {
    expect(withTrailingSep("")).toBe("");
  });

  it("добавляет \\ к Windows-пути без него", () => {
    expect(withTrailingSep("C:\\Users\\docs")).toBe("C:\\Users\\docs\\");
  });

  it("не удваивает \\ у уже завершённого Windows-пути", () => {
    expect(withTrailingSep("C:\\Users\\docs\\")).toBe("C:\\Users\\docs\\");
  });

  it("Windows-корень диска остаётся C:\\", () => {
    expect(withTrailingSep("C:\\")).toBe("C:\\");
    expect(withTrailingSep("C:")).toBe("C:\\");
  });
});

describe("stripTrailingSep", () => {
  it("убирает завершающий / у обычного POSIX-пути", () => {
    expect(stripTrailingSep("/home/user/")).toBe("/home/user");
  });

  it("путь без завершающего / не меняется", () => {
    expect(stripTrailingSep("/home/user")).toBe("/home/user");
  });

  it("POSIX-корень остаётся /", () => {
    expect(stripTrailingSep("/")).toBe("/");
    expect(stripTrailingSep("")).toBe("/");
  });

  it("убирает завершающий \\ у обычного Windows-пути", () => {
    expect(stripTrailingSep("C:\\Users\\docs\\")).toBe("C:\\Users\\docs");
  });

  it("Windows-корень диска сохраняет свой разделитель", () => {
    expect(stripTrailingSep("C:\\")).toBe("C:\\");
    expect(stripTrailingSep("C:")).toBe("C:\\");
  });

  it("UNC-корень сохраняет свой вид без хвостового разделителя", () => {
    expect(stripTrailingSep("\\\\server\\share\\")).toBe("\\\\server\\share");
  });

  it("является обратной операцией к withTrailingSep для непустых путей", () => {
    expect(stripTrailingSep(withTrailingSep("/var/log"))).toBe("/var/log");
    expect(stripTrailingSep(withTrailingSep("C:\\Users"))).toBe("C:\\Users");
  });
});

describe("Windows UNC пути", () => {
  it("joinPath от корня шары", () => {
    expect(joinPath("\\\\server\\share", "dir")).toBe("\\\\server\\share\\dir");
  });
  it("parentPath вложенного", () => {
    expect(parentPath("\\\\server\\share\\dir\\file")).toBe("\\\\server\\share\\dir");
  });
  it("parentPath верхнего уровня = корень шары", () => {
    expect(parentPath("\\\\server\\share\\dir")).toBe("\\\\server\\share");
  });
  it("isRoot определяет корень шары", () => {
    expect(isRoot("\\\\server\\share")).toBe(true);
    expect(isRoot("\\\\server\\share\\dir")).toBe(false);
  });
});
