/**
 * Хук доступа к настройкам/локализации (Фаза 6, задача 14).
 */
import { useContext } from "react";
import { SettingsContext } from "./SettingsContext";
import type { SettingsContextValue } from "./SettingsContext";

/**
 * Возвращает значение контекста настроек.
 *
 * @throws Error, если использован вне `SettingsProvider` — это программная
 * ошибка (забыли обернуть дерево), а не рантайм-условие.
 */
export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext);
  if (ctx === null) {
    throw new Error("useSettings должен использоваться внутри <SettingsProvider>");
  }
  return ctx;
}
