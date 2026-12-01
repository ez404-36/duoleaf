import { describe, expect, it } from "vitest";
import type { DragPayload } from "./dragPayload";
import { decodeDragPayload, encodeDragPayload, isSameLocation } from "./dragPayload";

const payload: DragPayload = {
  source: { kind: "local" },
  dir: "/home",
  entries: [
    { name: "a.txt", kind: "file" },
    { name: "sub", kind: "directory" },
  ],
};

describe("encode/decodeDragPayload", () => {
  it("round-trip сохраняет payload", () => {
    expect(decodeDragPayload(encodeDragPayload(payload))).toEqual(payload);
  });

  it("remote-источник с alias", () => {
    const p: DragPayload = {
      source: { kind: "remote", alias: "web" },
      dir: "/srv",
      entries: [{ name: "x", kind: "file" }],
    };
    expect(decodeDragPayload(encodeDragPayload(p))).toEqual(p);
  });

  it("пустая строка → null", () => {
    expect(decodeDragPayload("")).toBeNull();
  });

  it("невалидный JSON → null", () => {
    expect(decodeDragPayload("{not json")).toBeNull();
  });

  it("не-объект → null", () => {
    expect(decodeDragPayload("42")).toBeNull();
  });

  it("отсутствует source/dir/entries → null", () => {
    expect(decodeDragPayload(JSON.stringify({ dir: "/x", entries: [] }))).toBeNull();
    expect(decodeDragPayload(JSON.stringify({ source: { kind: "local" }, entries: [] }))).toBeNull();
    expect(
      decodeDragPayload(JSON.stringify({ source: { kind: "local" }, dir: "/x" })),
    ).toBeNull();
    expect(
      decodeDragPayload(JSON.stringify({ source: { kind: "local" }, dir: "/x", entries: [] })),
    ).toBeNull();
  });

  it("пустой список записей → null", () => {
    expect(
      decodeDragPayload(JSON.stringify({ source: { kind: "local" }, dir: "/x", entries: [] })),
    ).toBeNull();
  });

  it("некорректная запись (плохой kind) → null", () => {
    expect(
      decodeDragPayload(
        JSON.stringify({
          source: { kind: "local" },
          dir: "/x",
          entries: [{ name: "a", kind: "weird" }],
        }),
      ),
    ).toBeNull();
  });

  it("remote без alias → null", () => {
    expect(
      decodeDragPayload(
        JSON.stringify({ source: { kind: "remote" }, dir: "/x", entries: [{ name: "a", kind: "file" }] }),
      ),
    ).toBeNull();
  });
});

describe("isSameLocation", () => {
  it("тот же local-источник и та же директория → true", () => {
    expect(isSameLocation(payload, { kind: "local" }, "/home")).toBe(true);
  });

  it("другая директория → false", () => {
    expect(isSameLocation(payload, { kind: "local" }, "/other")).toBe(false);
  });

  it("другой вид источника → false", () => {
    expect(isSameLocation(payload, { kind: "remote", alias: "web" }, "/home")).toBe(false);
  });

  it("remote: тот же alias+dir → true, другой alias → false", () => {
    const p: DragPayload = {
      source: { kind: "remote", alias: "web" },
      dir: "/srv",
      entries: [{ name: "x", kind: "file" }],
    };
    expect(isSameLocation(p, { kind: "remote", alias: "web" }, "/srv")).toBe(true);
    expect(isSameLocation(p, { kind: "remote", alias: "db" }, "/srv")).toBe(false);
  });
});

describe("isSameLocation: MTP", () => {
  it("то же устройство и хранилище → true", () => {
    const source = { kind: "mtp", deviceId: "phone", storageId: 1 } as const;
    const p: DragPayload = {
      source,
      dir: "/DCIM",
      entries: [{ name: "a", kind: "file" }],
    };
    expect(isSameLocation(p, { ...source }, "/DCIM")).toBe(true);
  });

  it("другое хранилище того же телефона → false", () => {
    const p: DragPayload = {
      source: { kind: "mtp", deviceId: "phone", storageId: 1 },
      dir: "/DCIM",
      entries: [{ name: "a", kind: "file" }],
    };
    expect(
      isSameLocation(p, { kind: "mtp", deviceId: "phone", storageId: 2 }, "/DCIM"),
    ).toBe(false);
  });
});
