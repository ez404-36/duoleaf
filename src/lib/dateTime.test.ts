import { describe, expect, it } from "vitest";
import { formatDateTimeFull } from "./dateTime";

// 2026-01-27T13:01:34Z == 27 января 2026, 16:01:34 в MSK (UTC+3).
// Тестовое окружение работает в UTC (см. vitest.config.ts) — используем
// значение, для которого дата остаётся 27-го числа в обеих зонах поблизости.
const TIMESTAMP = 1_769_518_894; // 2026-01-27T13:01:34Z

describe("formatDateTimeFull", () => {
  it("форматирует ru: день месяц(словом) год чч:мм:сс", () => {
    const result = formatDateTimeFull(TIMESTAMP, "ru");
    expect(result).toMatch(/^\d{1,2} [а-яё]+ \d{4} \d{2}:\d{2}:\d{2}$/i);
    expect(result).toContain("января");
    expect(result).toContain("2026");
    expect(result).not.toContain("г."); // без локаль-специфичного суффикса
  });

  it("форматирует en: день месяц(словом) год чч:мм:сс", () => {
    const result = formatDateTimeFull(TIMESTAMP, "en");
    expect(result).toMatch(/^\d{1,2} [A-Za-z]+ \d{4} \d{2}:\d{2}:\d{2}$/);
    expect(result).toContain("January");
    expect(result).toContain("2026");
  });

  it("время суток в 24-часовом формате (без AM/PM)", () => {
    const result = formatDateTimeFull(TIMESTAMP, "en");
    expect(result).not.toMatch(/AM|PM/i);
  });

  it("детерминирована для одного и того же timestamp", () => {
    expect(formatDateTimeFull(TIMESTAMP, "ru")).toBe(formatDateTimeFull(TIMESTAMP, "ru"));
  });

  it("разные timestamp дают разный результат", () => {
    expect(formatDateTimeFull(TIMESTAMP, "ru")).not.toBe(formatDateTimeFull(0, "ru"));
  });

  it("unix epoch (0) форматируется без ошибок", () => {
    const result = formatDateTimeFull(0, "ru");
    expect(result).toContain("1970");
  });
});
