import { describe, expect, it } from "vitest";
import type { PanelSource } from "./panel";
import { describeSource, LOCAL_SOURCE } from "./panel";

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
