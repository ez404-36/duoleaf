import { describe, expect, it } from "vitest";
import type { PanelSource } from "./panel";
import { describeSource, LOCAL_SOURCE, sameSource } from "./panel";

describe("describeSource", () => {
  it("описывает локальный источник", () => {
    expect(describeSource({ kind: "local" })).toBe("Локальная ФС");
  });

  it("описывает удалённый источник его alias-ом", () => {
    expect(describeSource({ kind: "remote", alias: "prod-db" })).toBe("prod-db");
  });

  it("не теряет пустой alias (edge case)", () => {
    expect(describeSource({ kind: "remote", alias: "" })).toBe("");
  });

  it("LOCAL_SOURCE — это локальный источник", () => {
    expect(LOCAL_SOURCE).toEqual({ kind: "local" });
    expect(describeSource(LOCAL_SOURCE)).toBe("Локальная ФС");
  });

  it("сохраняет alias с не-ASCII символами", () => {
    const source: PanelSource = { kind: "remote", alias: "сервер-БД" };
    expect(describeSource(source)).toBe("сервер-БД");
  });
});

describe("sameSource", () => {
  it("два локальных источника совпадают", () => {
    expect(sameSource({ kind: "local" }, { kind: "local" })).toBe(true);
  });

  it("remote с одинаковым alias совпадают", () => {
    expect(sameSource({ kind: "remote", alias: "web" }, { kind: "remote", alias: "web" })).toBe(
      true,
    );
  });

  it("remote с разным alias не совпадают", () => {
    expect(sameSource({ kind: "remote", alias: "web" }, { kind: "remote", alias: "db" })).toBe(
      false,
    );
  });

  it("local и remote не совпадают", () => {
    expect(sameSource({ kind: "local" }, { kind: "remote", alias: "web" })).toBe(false);
  });
});
