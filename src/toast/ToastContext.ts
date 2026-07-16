/**
 * Контекст toast-слоя (Фаза 6, задача 14).
 *
 * Вынесен отдельно от провайдера ради `react-refresh/only-export-components`.
 */
import { createContext } from "react";

/** Вид уведомления. Ожидаемые ошибки — `warning`, сбои — `error`. */
export type ToastVariant = "info" | "success" | "warning" | "error";

/** Одно уведомление. */
export interface Toast {
  readonly id: string;
  readonly message: string;
  readonly variant: ToastVariant;
}

/** Опции показа уведомления. */
export interface ShowToastOptions {
  /** Вид (по умолчанию `info`). */
  readonly variant?: ToastVariant;
  /** Время автозакрытия в мс (по умолчанию 5000; 0 — не закрывать). */
  readonly durationMs?: number;
}

/** API toast-слоя. */
export interface ToastContextValue {
  readonly toasts: readonly Toast[];
  /** Показывает уведомление. Возвращает его id. */
  readonly show: (message: string, options?: ShowToastOptions) => string;
  /** Удаляет уведомление по id. */
  readonly dismiss: (id: string) => void;
}

export const ToastContext = createContext<ToastContextValue | null>(null);
