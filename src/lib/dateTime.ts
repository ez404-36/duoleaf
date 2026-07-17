/**
 * Форматирование unix-времени в человекочитаемые дату и время (для диалога
 * свойств — дата создания/последнего изменения записи ФС).
 */
import type { Locale } from "@/i18n";

/** Соответствие внутренней локали BCP-47 тегу для `Intl.DateTimeFormat`. */
const INTL_LOCALE: Record<Locale, string> = { ru: "ru-RU", en: "en-US" };

/**
 * Форматирует unix-время (секунды) в полную дату и время, напр.
 * «27 января 2026 15:01:34» (ru) / «27 January 2026 15:01:34» (en).
 *
 * Собирается через `formatToParts`, а не готовый `format()`, чтобы убрать
 * локаль-специфичные добавки (напр. русское «г.» после года) и получить
 * стабильный порядок «день месяц год чч:мм:сс» в обеих локалях.
 */
export function formatDateTimeFull(seconds: number, locale: Locale): string {
  const date = new Date(seconds * 1000);
  const parts = new Intl.DateTimeFormat(INTL_LOCALE[locale], {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((p) => p.type === type)?.value ?? "";
  return `${get("day")} ${get("month")} ${get("year")} ${get("hour")}:${get("minute")}:${get("second")}`;
}
