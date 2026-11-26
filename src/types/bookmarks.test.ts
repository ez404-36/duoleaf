import { describe, expect, it } from "vitest";
import {
  bookmarkMatchesTarget,
  findBookmarkForTarget,
  isBookmark,
  sourceOfBookmark,
  sourceOfTarget,
  targetOf,
  type Bookmark,
} from "./bookmarks";

describe("targetOf", () => {
  it("строит local-цель", () => {
    expect(targetOf({ kind: "local" }, "/home")).toEqual({
      kind: "local",
      path: "/home",
    });
  });

  it("строит remote-цель с alias", () => {
    expect(targetOf({ kind: "remote", alias: "web" }, "/srv")).toEqual({
      kind: "remote",
      alias: "web",
      path: "/srv",
    });
  });
});

describe("sourceOfBookmark", () => {
  it("возвращает local-источник для local-закладки", () => {
    const b: Bookmark = { id: "1", name: "home", kind: "local", path: "/home" };
    expect(sourceOfBookmark(b)).toEqual({ kind: "local" });
  });

  it("возвращает remote-источник для remote-закладки", () => {
    const b: Bookmark = {
      id: "2",
      name: "srv",
      kind: "remote",
      path: "/srv",
      alias: "web",
    };
    expect(sourceOfBookmark(b)).toEqual({ kind: "remote", alias: "web" });
  });

  it("деградирует к local, если remote без alias", () => {
    const b: Bookmark = { id: "3", name: "x", kind: "remote", path: "/srv" };
    expect(sourceOfBookmark(b)).toEqual({ kind: "local" });
  });
});

describe("sourceOfTarget", () => {
  it("возвращает local-источник для local-цели", () => {
    expect(sourceOfTarget({ kind: "local", path: "/home" })).toEqual({ kind: "local" });
  });

  it("возвращает remote-источник для remote-цели", () => {
    expect(sourceOfTarget({ kind: "remote", alias: "web", path: "/srv" })).toEqual({
      kind: "remote",
      alias: "web",
    });
  });
});

describe("bookmarkMatchesTarget", () => {
  const localBookmark: Bookmark = { id: "1", name: "home", kind: "local", path: "/home" };
  const remoteBookmark: Bookmark = {
    id: "2",
    name: "srv",
    kind: "remote",
    path: "/srv",
    alias: "web",
  };

  it("совпадает для local-цели с тем же путём", () => {
    expect(bookmarkMatchesTarget(localBookmark, { kind: "local", path: "/home" })).toBe(true);
  });

  it("не совпадает для local-цели с другим путём", () => {
    expect(bookmarkMatchesTarget(localBookmark, { kind: "local", path: "/other" })).toBe(false);
  });

  it("совпадает для remote-цели с тем же alias и путём", () => {
    expect(
      bookmarkMatchesTarget(remoteBookmark, { kind: "remote", alias: "web", path: "/srv" }),
    ).toBe(true);
  });

  it("не совпадает для remote-цели с другим alias", () => {
    expect(
      bookmarkMatchesTarget(remoteBookmark, { kind: "remote", alias: "db", path: "/srv" }),
    ).toBe(false);
  });

  it("не совпадает local-закладка с remote-целью и наоборот", () => {
    expect(
      bookmarkMatchesTarget(localBookmark, { kind: "remote", alias: "web", path: "/home" }),
    ).toBe(false);
    expect(bookmarkMatchesTarget(remoteBookmark, { kind: "local", path: "/srv" })).toBe(false);
  });
});

describe("findBookmarkForTarget", () => {
  const bookmarks: Bookmark[] = [
    { id: "1", name: "home", kind: "local", path: "/home" },
    { id: "2", name: "srv", kind: "remote", path: "/srv", alias: "web" },
  ];

  it("находит существующую закладку по цели", () => {
    expect(findBookmarkForTarget(bookmarks, { kind: "local", path: "/home" })).toBe(
      bookmarks[0],
    );
  });

  it("возвращает undefined, если закладки нет", () => {
    expect(findBookmarkForTarget(bookmarks, { kind: "local", path: "/nope" })).toBeUndefined();
  });

  it("возвращает undefined для пустого списка", () => {
    expect(findBookmarkForTarget([], { kind: "local", path: "/home" })).toBeUndefined();
  });
});

describe("isBookmark", () => {
  it("принимает валидную local-закладку", () => {
    expect(isBookmark({ id: "1", name: "n", kind: "local", path: "/p" })).toBe(true);
  });

  it("принимает валидную remote-закладку с alias", () => {
    expect(
      isBookmark({ id: "1", name: "n", kind: "remote", path: "/p", alias: "web" }),
    ).toBe(true);
  });

  it("принимает старую запись без типа объекта и файловое избранное", () => {
    expect(isBookmark({ id: "1", name: "n", kind: "local", path: "/p" })).toBe(true);
    expect(
      isBookmark({ id: "1", name: "n", kind: "local", path: "/p", entryKind: "file" }),
    ).toBe(true);
    expect(
      isBookmark({ id: "1", name: "n", kind: "local", path: "/p", entryKind: "other" }),
    ).toBe(false);
  });

  it("отклоняет remote без alias", () => {
    expect(isBookmark({ id: "1", name: "n", kind: "remote", path: "/p" })).toBe(false);
  });

  it("отклоняет неверный kind", () => {
    expect(isBookmark({ id: "1", name: "n", kind: "other", path: "/p" })).toBe(false);
  });

  it("отклоняет отсутствующие поля и не-объекты", () => {
    expect(isBookmark({ id: "1", name: "n" })).toBe(false);
    expect(isBookmark(null)).toBe(false);
    expect(isBookmark("str")).toBe(false);
    expect(isBookmark(42)).toBe(false);
  });

  it("отклоняет неверные типы полей", () => {
    expect(isBookmark({ id: 1, name: "n", kind: "local", path: "/p" })).toBe(false);
    expect(isBookmark({ id: "1", name: "n", kind: "local", path: 5 })).toBe(false);
  });
});
