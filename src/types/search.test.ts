import { describe, expect, it } from "vitest";
import { isSearchDirError, isSearchDoneEvent, isSearchHit, isSearchHitEvent } from "./search";

describe("isSearchHit", () => {
  it("принимает валидный hit", () => {
    expect(isSearchHit({ path: "/a/b", name: "b", isDir: false })).toBe(true);
  });

  it("отклоняет неполный/неверный", () => {
    expect(isSearchHit({ path: "/a", name: "b" })).toBe(false);
    expect(isSearchHit({ path: 1, name: "b", isDir: false })).toBe(false);
    expect(isSearchHit(null)).toBe(false);
    expect(isSearchHit("x")).toBe(false);
  });
});

describe("isSearchHitEvent", () => {
  it("принимает валидное событие с батчем", () => {
    expect(
      isSearchHitEvent({ id: "s1", hits: [{ path: "/a", name: "a", isDir: true }] }),
    ).toBe(true);
    expect(isSearchHitEvent({ id: "s1", hits: [] })).toBe(true);
  });

  it("отклоняет при невалидном hit или id", () => {
    expect(isSearchHitEvent({ id: 1, hits: [] })).toBe(false);
    expect(isSearchHitEvent({ id: "s", hits: [{ path: "/a" }] })).toBe(false);
    expect(isSearchHitEvent({ id: "s", hits: "nope" })).toBe(false);
    expect(isSearchHitEvent(null)).toBe(false);
  });
});

describe("isSearchDoneEvent", () => {
  it("принимает валидное событие завершения", () => {
    expect(
      isSearchDoneEvent({
        id: "s1",
        matched: 3,
        truncated: false,
        cancelled: false,
        errors: [],
      }),
    ).toBe(true);
  });

  it("отклоняет при отсутствии/неверном типе полей", () => {
    expect(
      isSearchDoneEvent({ id: "s1", matched: "3", truncated: false, cancelled: false, errors: [] }),
    ).toBe(false);
    expect(isSearchDoneEvent({ id: "s1", matched: 3, truncated: false, cancelled: false })).toBe(
      false,
    );
    expect(isSearchDoneEvent(42)).toBe(false);
  });
});

describe("isSearchDirError", () => {
  it("принимает путь со структурной причиной", () => {
    expect(
      isSearchDirError({
        path: "/locked",
        reason: { code: "permissionDenied", params: {}, message: "os error 13" },
      }),
    ).toBe(true);
  });

  it("принимает причину прежнего формата без params", () => {
    expect(
      isSearchDirError({ path: "/locked", reason: { code: "notFound", message: "os error 2" } }),
    ).toBe(true);
  });

  // Регрессия схемы: `reason` перестал быть строкой. Приняв старую форму,
  // рендер упал бы на `reason.code === undefined`.
  it("отклоняет строковую причину (прежняя, несовместимая форма)", () => {
    expect(isSearchDirError({ path: "/locked", reason: "Permission denied" })).toBe(false);
  });

  it("отклоняет неизвестный код и неверные поля", () => {
    expect(
      isSearchDirError({ path: "/l", reason: { code: "boom", params: {}, message: "x" } }),
    ).toBe(false);
    expect(isSearchDirError({ path: 1, reason: { code: "notFound", message: "x" } })).toBe(false);
    expect(isSearchDirError({ reason: { code: "notFound", message: "x" } })).toBe(false);
    expect(isSearchDirError(null)).toBe(false);
    expect(isSearchDirError("/locked")).toBe(false);
  });
});

describe("isSearchDoneEvent — элементы errors", () => {
  const validReason = { code: "permissionDenied", params: {}, message: "os error 13" };

  it("принимает событие со структурными ошибками обхода", () => {
    expect(
      isSearchDoneEvent({
        id: "s1",
        matched: 1,
        truncated: false,
        cancelled: false,
        errors: [{ path: "/locked", reason: validReason }],
      }),
    ).toBe(true);
  });

  it("отклоняет событие с битым элементом errors", () => {
    expect(
      isSearchDoneEvent({
        id: "s1",
        matched: 1,
        truncated: false,
        cancelled: false,
        errors: [{ path: "/locked", reason: "Permission denied" }],
      }),
    ).toBe(false);
  });

  it("отклоняет событие, где валиден только один элемент из двух", () => {
    expect(
      isSearchDoneEvent({
        id: "s1",
        matched: 1,
        truncated: false,
        cancelled: false,
        errors: [{ path: "/a", reason: validReason }, { path: "/b" }],
      }),
    ).toBe(false);
  });
});
