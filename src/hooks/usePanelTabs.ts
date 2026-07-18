/**
 * Хук вкладок директорий одной панели (folder tabs, вариант F1).
 *
 * Rules of Hooks запрещают вызывать `usePanel` на каждую вкладку, поэтому
 * «живой» {@link PanelController} на панель — один; вкладки хранятся как
 * снимки состояния `{ id, source, path, sort }`. Активная вкладка отражается
 * живой панелью. При переключении текущее состояние живой панели сохраняется в
 * снимок уходящей вкладки, затем живая панель приводится к снимку входящей
 * (навигация + восстановление сортировки; при другом источнике — смена source
 * с целевым путём). Выделение/курсор/фильтр/история back-forward при
 * переключении НЕ сохраняются (осознанное ограничение F1; полное сохранение —
 * F2).
 */
import { useCallback, useRef, useState } from "react";
import type { PanelController } from "@/hooks/usePanel";
import type { PanelSource } from "@/types/panel";
import type { SortState } from "@/lib/fileSort";
import { baseName } from "@/lib/fsPath";

/** Снимок состояния одной вкладки директории. */
export interface PanelTab {
  readonly id: string;
  readonly source: PanelSource;
  readonly path: string;
  readonly sort: SortState;
}

/** Публичное состояние и действия вкладок панели. */
export interface PanelTabsController {
  readonly tabs: readonly PanelTab[];
  readonly activeTabId: string;
  /** Новая вкладка — дублирует текущий путь/источник активной вкладки, делает её активной. */
  newTab: () => void;
  /** Закрывает вкладку `id`; последнюю вкладку закрыть нельзя (панель всегда ≥1 вкладки). */
  closeTab: (id: string) => void;
  /** Переключает активную вкладку на `id` (сохраняя снимок уходящей, восстанавливая входящую). */
  selectTab: (id: string) => void;
  /** Переключает на следующую вкладку по кругу (Ctrl+Tab). */
  nextTab: () => void;
}

/**
 * Приводит живую панель к source/path вкладки после смены источника (когда
 * source вкладки отличается от текущего source живой панели). Менеджер владеет
 * состоянием source панели, поэтому смена источника с целевым путём вынесена в
 * колбэк: он меняет source и обеспечивает переход на `path` (см.
 * `DualPanelManager` — `resolveInitialPath` учитывает целевой путь вкладки).
 */
export type ChangeSourceToPath = (source: PanelSource, path: string) => void;

/** Метка вкладки: basename пути (для корня «/» — сам «/»). */
export function tabLabel(path: string): string {
  const base = baseName(path);
  return base === "" ? "/" : base;
}

/**
 * Управляет вкладками одной панели поверх живого {@link PanelController}.
 *
 * @param panel живая панель (активная вкладка).
 * @param source текущий источник живой панели (владелец — менеджер).
 * @param changeSourceToPath смена источника панели с переходом на заданный путь
 *   (для восстановления вкладки с другим источником).
 */
export function usePanelTabs(
  panel: PanelController,
  source: PanelSource,
  changeSourceToPath: ChangeSourceToPath,
): PanelTabsController {
  // Монотонный счётчик id вкладок (детерминирован для тестов, в отличие от
  // crypto.randomUUID). Стартовая вкладка — id "0".
  const nextIdRef = useRef(1);
  const makeId = useCallback((): string => {
    const id = String(nextIdRef.current);
    nextIdRef.current += 1;
    return id;
  }, []);

  const [tabs, setTabs] = useState<readonly PanelTab[]>(() => [
    { id: "0", source, path: panel.path, sort: panel.sort },
  ]);
  const [activeTabId, setActiveTabId] = useState("0");

  // Снимок текущего состояния живой панели (для сохранения в уходящую вкладку).
  const liveSnapshot = useCallback(
    (): Pick<PanelTab, "source" | "path" | "sort"> => ({
      source,
      path: panel.path,
      sort: panel.sort,
    }),
    [source, panel.path, panel.sort],
  );

  // Приводит живую панель к снимку вкладки `tab`. Если источник совпадает —
  // навигация в пределах источника; иначе — смена источника с целевым путём.
  // Сортировка восстанавливается прямой установкой (applySort, не toggle).
  const restoreTab = useCallback(
    (tab: PanelTab): void => {
      const sameSource =
        tab.source.kind === source.kind &&
        (tab.source.kind !== "remote" ||
          tab.source.alias === (source.kind === "remote" ? source.alias : ""));
      if (sameSource) {
        if (tab.path !== panel.path) {
          void panel.navigateTo(tab.path);
        }
      } else {
        changeSourceToPath(tab.source, tab.path);
      }
      panel.applySort(tab.sort);
    },
    [source, panel, changeSourceToPath],
  );

  const selectTab = useCallback(
    (id: string): void => {
      if (id === activeTabId) {
        return;
      }
      const target = tabs.find((tt) => tt.id === id);
      if (target === undefined) {
        return;
      }
      // Сохраняем снимок уходящей (сейчас активной) вкладки.
      setTabs((cur) => cur.map((tt) => (tt.id === activeTabId ? { ...tt, ...liveSnapshot() } : tt)));
      setActiveTabId(id);
      restoreTab(target);
    },
    [activeTabId, tabs, liveSnapshot, restoreTab],
  );

  const newTab = useCallback((): void => {
    const id = makeId();
    // Новая вкладка дублирует текущий путь/источник активной вкладки. Перед
    // этим фиксируем актуальный снимок уходящей вкладки (порядок сортировки мог
    // измениться с последнего переключения).
    setTabs((cur) => {
      const snapped = cur.map((tt) =>
        tt.id === activeTabId ? { ...tt, ...liveSnapshot() } : tt,
      );
      const fresh: PanelTab = { id, source, path: panel.path, sort: panel.sort };
      return [...snapped, fresh];
    });
    setActiveTabId(id);
    // Живая панель уже на нужном пути (дубль текущего) — навигация не нужна.
  }, [makeId, activeTabId, liveSnapshot, source, panel.path, panel.sort]);

  const closeTab = useCallback(
    (id: string): void => {
      setTabs((cur) => {
        if (cur.length <= 1) {
          return cur; // последнюю вкладку не закрываем
        }
        const idx = cur.findIndex((tt) => tt.id === id);
        if (idx === -1) {
          return cur;
        }
        const next = cur.filter((tt) => tt.id !== id);
        // Если закрыли активную — активируем соседнюю (предыдущую по индексу,
        // иначе новую первую) и восстанавливаем её состояние. `next` непуст
        // (проверка length > 1 выше гарантирует ≥1 оставшуюся вкладку).
        if (id === activeTabId) {
          const neighbor = next[Math.max(0, idx - 1)] ?? next[0];
          if (neighbor !== undefined) {
            setActiveTabId(neighbor.id);
            restoreTab(neighbor);
          }
        }
        return next;
      });
    },
    [activeTabId, restoreTab],
  );

  const nextTab = useCallback((): void => {
    if (tabs.length <= 1) {
      return;
    }
    const idx = tabs.findIndex((tt) => tt.id === activeTabId);
    const next = tabs[(idx + 1) % tabs.length];
    if (next !== undefined) {
      selectTab(next.id);
    }
  }, [tabs, activeTabId, selectTab]);

  return { tabs, activeTabId, newTab, closeTab, selectTab, nextTab };
}
