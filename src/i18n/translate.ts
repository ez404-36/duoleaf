/**
 * Чистая функция перевода с подстановкой плейсхолдеров (Фаза 6, задача 14).
 *
 * Полностью тестируется без React. Плейсхолдеры вида `{name}` заменяются
 * значениями из `params`; неизвестные плейсхолдеры оставляются как есть
 * (видимый сигнал о забытом параметре, а не тихая пустая строка).
 *
 * Плюрализация — ICU-подобный блок `{param, plural, one{...} few{...}
 * many{...} other{...}}`: форма выбирается через `Intl.PluralRules(locale)`
 * (CLDR-категории `one`/`few`/`many`/`other`), а не жёстко заданным
 * суффиксом вида «(ов)», который не отражает реальные окончания русского
 * языка (1 объект, 2 объект-а, 5 объект-ов).
 */
import type { Locale, MessageKey } from "./messages";
import { messages } from "./messages";

/** Значения подстановки для плейсхолдеров сообщения. */
export type TranslateParams = Readonly<Record<string, string | number>>;

/** Блок вида `{param, plural, one{форма} few{форма} many{форма} other{форма}}`. */
const PLURAL_BLOCK = /\{(\w+),\s*plural,\s*((?:\w+\{[^{}]*\}\s*)+)\}/g;
/** Одна форма внутри блока плюрализации: `категория{текст}`. */
const PLURAL_FORM = /(\w+)\{([^{}]*)\}/g;

/** Разрешает ICU-блоки плюрализации в шаблоне по значению `params` и локали. */
export function resolvePlurals(
  template: string,
  params: TranslateParams | undefined,
  locale: Locale,
): string {
  if (params === undefined) {
    return template;
  }
  const rules = new Intl.PluralRules(locale);
  return template.replace(PLURAL_BLOCK, (match, paramName: string, formsBlob: string) => {
    const raw = params[paramName];
    if (raw === undefined) {
      return match;
    }
    const forms = new Map<string, string>();
    for (const [, category, text] of formsBlob.matchAll(PLURAL_FORM)) {
      forms.set(category as string, text as string);
    }
    const category = rules.select(Number(raw));
    return forms.get(category) ?? forms.get("other") ?? match;
  });
}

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
  return interpolate(resolvePlurals(template, params, locale), params);
}
