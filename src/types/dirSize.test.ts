import { describe, expect, it } from "vitest";
import { isDirSizeDoneEvent, isDirSizeProgressEvent } from "./dirSize";

describe("isDirSizeProgressEvent", () => {
  it("принимает валидное событие прогресса", () => {
    expect(isDirSizeProgressEvent({ id: "d1", bytes: 100, entries: 5 })).toBe(true);
  });

  it("отклоняет неполный/неверный", () => {
    expect(isDirSizeProgressEvent({ id: "d1", bytes: 100 })).toBe(false);
    expect(isDirSizeProgressEvent({ id: 1, bytes: 100, entries: 5 })).toBe(false);
    expect(isDirSizeProgressEvent({ id: "d1", bytes: "100", entries: 5 })).toBe(false);
    expect(isDirSizeProgressEvent(null)).toBe(false);
    expect(isDirSizeProgressEvent("x")).toBe(false);
  });
});

describe("isDirSizeDoneEvent", () => {
  it("принимает валидное событие завершения", () => {
    expect(
      isDirSizeDoneEvent({
        id: "d1",
        bytes: 1024,
        entries: 10,
        cancelled: false,
        errors: [],
      }),
    ).toBe(true);
  });

  it("принимает событие с ошибками обхода", () => {
    expect(
      isDirSizeDoneEvent({
        id: "d1",
        bytes: 0,
        entries: 0,
        cancelled: false,
        errors: [{ path: "/locked", reason: "Permission denied" }],
      }),
    ).toBe(true);
  });

  it("отклоняет при отсутствии/неверном типе полей", () => {
    expect(
      isDirSizeDoneEvent({ id: "d1", bytes: "1024", entries: 10, cancelled: false, errors: [] }),
    ).toBe(false);
    expect(isDirSizeDoneEvent({ id: "d1", bytes: 1024, entries: 10, cancelled: false })).toBe(
      false,
    );
    expect(isDirSizeDoneEvent(42)).toBe(false);
    expect(isDirSizeDoneEvent(null)).toBe(false);
  });
});
