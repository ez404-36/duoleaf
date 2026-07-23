/**
 * Склонение русского существительного по числу через `Intl.PluralRules("ru")`
 * (CLDR-категории `one`/`few`/`many`): 1 объект, 2-4 объект-а, 0/5-20 объект-ов.
 *
 * Используется вне i18n-словаря (`@/i18n`) — там же самая задача решается
 * ICU-блоком `{count, plural, ...}` в `translate`.
 */
const RU_PLURAL_RULES = new Intl.PluralRules("ru");

export interface RuPluralForms {
  readonly one: string;
  readonly few: string;
  readonly many: string;
}

/** Выбирает форму `forms` для `count` по правилам русской плюрализации. */
export function pluralRu(count: number, forms: RuPluralForms): string {
  const category = RU_PLURAL_RULES.select(count);
  if (category === "one") {
    return forms.one;
  }
  if (category === "few") {
    return forms.few;
  }
  return forms.many;
}
