/**
 * Хук доступа к toast-слою (Фаза 6, задача 14).
 */
import { useContext } from "react";
import { ToastContext } from "./ToastContext";
import type { ToastContextValue } from "./ToastContext";

/**
 * Возвращает API toast-слоя.
 *
 * @throws Error, если использован вне `ToastProvider`.
 */
export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (ctx === null) {
    throw new Error("useToast должен использоваться внутри <ToastProvider>");
  }
  return ctx;
}
