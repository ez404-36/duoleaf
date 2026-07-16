/**
 * Чистая функция перевода с подстановкой плейсхолдеров (Фаза 6, задача 14).
 *
 * Полностью тестируется без React. Плейсхолдеры вида `{name}` заменяются
 * значениями из `params`; неизвестные плейсхолдеры оставляются как есть
 * (видимый сигнал о забытом параметре, а не тихая пустая строка).
 */
import type { Locale, MessageKey } from "./messages";
import { messages } from "./messages";

/** Значения подстановки для плейсхолдеров сообщения. */
export type TranslateParams = Readonly<Record<string, string | number>>;

/** Подставляет `{key}`-плейсхолдеры в шаблон. */
export function interpolate(template: string, params?: TranslateParams): string {
  if (params === undefined) {
    return template;
  }
  return template.replace(/\{(\w+)\}/g, (match, key: string) => {
    const value = params[key];
    return value === undefined ? match : String(value);
  });
}

/**
 * Переводит `key` в указанной локали, подставляя `params`.
 *
 * Ключи типобезопасны ([`MessageKey`]); отсутствие ключа в словаре
 * невозможно на уровне типов (оба словаря — `Record<MessageKey, string>`).
 */
export function translate(
  locale: Locale,
  key: MessageKey,
  params?: TranslateParams,
): string {
  const template = messages[locale][key];
  return interpolate(template, params);
}
