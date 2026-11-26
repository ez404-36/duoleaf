/**
 * Хук конфигурации колонок одной панели: видимость и ширины, с персистом
 * per source kind. Загружает начальный конфиг из хранилища, применяет
 * изменения оптимистично и сохраняет их обратно.
 */
import { useCallback, useState } from "react";
import type { PanelSource } from "@/types/panel";
import type { ColumnConfig, ToggleableColumnKey } from "@/lib/columns";
import { setColumnWidth, toggleColumn } from "@/lib/columns";
import { loadColumnConfig, saveColumnConfig } from "@/settings/panelColumns";

function storage(): Storage | undefined {
  return typeof localStorage === "undefined" ? undefined : localStorage;
}

/** Публичное API конфигурации колонок панели. */
export interface PanelColumnsController {
  readonly config: ColumnConfig;
  /** Переключает видимость колонки (кроме обязательных `name` и «Избранное»). */
  toggle: (col: ToggleableColumnKey) => void;
  /** Устанавливает ширину настраиваемой фиксированной колонки (px). */
  resize: (col: ToggleableColumnKey, px: number) => void;
}

export function usePanelColumns(source: PanelSource): PanelColumnsController {
  const [config, setConfig] = useState<ColumnConfig>(() => loadColumnConfig(storage(), source));

  const toggle = useCallback(
    (col: ToggleableColumnKey) => {
      setConfig((cur) => {
        const next = toggleColumn(cur, col);
        saveColumnConfig(storage(), source, next);
        return next;
      });
    },
    [source],
  );

  const resize = useCallback(
    (col: ToggleableColumnKey, px: number) => {
      setConfig((cur) => {
        const next = setColumnWidth(cur, col, px);
        saveColumnConfig(storage(), source, next);
        return next;
      });
    },
    [source],
  );

  return { config, toggle, resize };
}
