/**
 * Хук перетаскивания разделителя колонки (resize). Возвращает обработчик
 * `onPointerDown` для ручки-разделителя; во время перетаскивания слушает
 * `pointermove`/`pointerup` на документе и вызывает `onResize` с новой
 * шириной (базовая ширина + смещение курсора по X).
 */
import { useCallback, useRef } from "react";
import type { ColumnKey } from "@/lib/columns";

type FixedColumn = Exclude<ColumnKey, "name">;

export interface ColumnResizeController {
  /** Обработчик начала перетаскивания разделителя данной колонки. */
  onResizeStart: (col: FixedColumn, startWidth: number, e: React.PointerEvent) => void;
}

export function useColumnResize(
  onResize: (col: FixedColumn, px: number) => void,
): ColumnResizeController {
  // Активная сессия перетаскивания. Ref, чтобы обработчики документа читали
  // свежие значения без пересоздания.
  const drag = useRef<{
    col: FixedColumn;
    startX: number;
    startWidth: number;
    onMove: (e: PointerEvent) => void;
    onUp: () => void;
  } | null>(null);

  const end = useCallback(() => {
    const d = drag.current;
    if (d === null) {
      return;
    }
    document.removeEventListener("pointermove", d.onMove);
    document.removeEventListener("pointerup", d.onUp);
    document.body.style.removeProperty("cursor");
    document.body.style.removeProperty("user-select");
    drag.current = null;
  }, []);

  const onResizeStart = useCallback(
    (col: FixedColumn, startWidth: number, e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      // Завершаем предыдущую сессию, если она осталась активной (страховка от
      // утечки слушателей при повторном старте без pointerup).
      end();
      const onMove = (ev: PointerEvent): void => {
        const d = drag.current;
        if (d === null) {
          return;
        }
        onResize(d.col, d.startWidth + (ev.clientX - d.startX));
      };
      const onUp = (): void => end();
      drag.current = { col, startX: e.clientX, startWidth, onMove, onUp };
      document.addEventListener("pointermove", onMove);
      document.addEventListener("pointerup", onUp);
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
    },
    [onResize, end],
  );

  return { onResizeStart };
}
