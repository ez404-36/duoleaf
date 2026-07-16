import { describe, expect, it } from "vitest";
import { isSearchDoneEvent, isSearchHit, isSearchHitEvent } from "./search";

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
