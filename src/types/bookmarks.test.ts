import { describe, expect, it } from "vitest";
import {
  isBookmark,
  sourceOfBookmark,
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

describe("isBookmark", () => {
  it("принимает валидную local-закладку", () => {
    expect(isBookmark({ id: "1", name: "n", kind: "local", path: "/p" })).toBe(true);
  });

  it("принимает валидную remote-закладку с alias", () => {
    expect(
      isBookmark({ id: "1", name: "n", kind: "remote", path: "/p", alias: "web" }),
    ).toBe(true);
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
