import type { JSX, ReactNode } from "react";
import { useCallback, useMemo, useRef, useState } from "react";
import { ToastContext } from "./ToastContext";
import type { ShowToastOptions, Toast, ToastContextValue } from "./ToastContext";
import { ToastHost } from "./ToastHost";

export interface ToastProviderProps {
  readonly children: ReactNode;
}

const DEFAULT_DURATION_MS = 5000;

let counter = 0;
function nextId(): string {
  counter += 1;
  return `toast-${Date.now().toString()}-${counter.toString()}`;
}

/**
 * Провайдер toast-слоя: держит очередь уведомлений, планирует автозакрытие и
 * рендерит [`ToastHost`]. Ошибки во всём приложении маршрутизируются сюда через
 * `useToast().show(...)` — компоненты не рендерят собственные баннеры.
 */
export function ToastProvider({ children }: ToastProviderProps): JSX.Element {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
    const timer = timers.current.get(id);
    if (timer !== undefined) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
  }, []);

  const show = useCallback(
    (message: string, options?: ShowToastOptions): string => {
      const id = nextId();
      const variant = options?.variant ?? "info";
      setToasts((prev) => [...prev, { id, message, variant }]);

      const duration = options?.durationMs ?? DEFAULT_DURATION_MS;
      if (duration > 0) {
        const timer = setTimeout(() => dismiss(id), duration);
        timers.current.set(id, timer);
      }
      return id;
    },
    [dismiss],
  );

  const value = useMemo<ToastContextValue>(
    () => ({ toasts, show, dismiss }),
    [toasts, show, dismiss],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <ToastHost toasts={toasts} onDismiss={dismiss} />
    </ToastContext.Provider>
  );
}
