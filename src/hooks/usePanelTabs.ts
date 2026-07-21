/**
 * Хук вкладок директорий одной панели (folder tabs, вариант F2).
 *
 * Rules of Hooks запрещают вызывать `usePanel` на каждую вкладку, поэтому
 * «живой» {@link PanelController} на панель — один; вкладки хранятся как
 * ПОЛНЫЕ снимки состояния ({@link PanelSnapshot}: путь, листинг, сортировка,
 * выделение, курсор, фильтр, история back/forward). Активная вкладка отражается
 * живой панелью. При переключении текущее состояние живой панели сохраняется в
 * снимок уходящей вкладки, затем живая панель регидратируется из снимка
 * входящей — БЕЗ повторной загрузки листинга ({@link PanelController.restore}),
 * поэтому выделение/курсор/фильтр/история сохраняются (F2).
 *
 * **Ограничение по источнику.** Полное сохранение (restore без загрузки)
 * применяется, когда источник вкладки совпадает с текущим источником живой
 * панели (частый кейс: несколько директорий одного local/remote). Для вкладки
 * с ДРУГИМ источником восстановление деградирует до F1-поведения: смена
 * источника через {@link ChangeSourceToPath} с перезагрузкой листинга, при этом
 * выделение/история сбрасываются (полная координация снимка со сменой источника
 * порождала бы гонку с эффектом смены source в `usePanel` — сознательно не
 * реализуется). Кросс-source восстанавливает лишь путь (и сортировку через
 * снимок), что для смены источника корректно.
 */
import { useCallback, useMemo, useRef, useState } from "react";
import type { PanelController, PanelSnapshot } from "@/hooks/usePanel";
import type { PanelSource } from "@/types/panel";
import { baseName } from "@/lib/fsPath";

/** Снимок одной вкладки директории: id + полное состояние панели. */
export interface PanelTab {
  readonly id: string;
  readonly snapshot: PanelSnapshot;
}

/** Публичное состояние и действия вкладок панели. */
export interface PanelTabsController {
  readonly tabs: readonly PanelTab[];
  readonly activeTabId: string;
  /** Новая вкладка — чистый вид текущего пути/источника активной вкладки, делает её активной. */
  newTab: () => void;
  /**
   * Новая вкладка на заданном пути (текущий источник активной вкладки), делает
   * её активной — чистый вид (без выделения/фильтра/истории), листинг грузится
   * заново (в отличие от `newTab`, `path` обычно ещё не загружен активной
   * панелью). Используется для «открыть директорию в новой вкладке» (напр.
   * средний клик по строке).
   */
  openPathInNewTab: (path: string) => void;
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

/** Совпадают ли два источника панели (local↔local, либо remote с тем же alias). */
function sameSource(a: PanelSource, b: PanelSource): boolean {
  if (a.kind !== b.kind) {
    return false;
  }
  if (a.kind === "remote" && b.kind === "remote") {
    return a.alias === b.alias;
  }
  return true;
}

/**
 * Управляет вкладками одной панели поверх живого {@link PanelController}.
 *
 * @param panel живая панель (активная вкладка).
 * @param source текущий источник живой панели (владелец — менеджер).
 * @param changeSourceToPath смена источника панели с переходом на заданный путь
 *   (для восстановления вкладки с другим источником — F1-деградация).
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
    { id: "0", snapshot: panel.snapshot() },
  ]);
  const [activeTabId, setActiveTabId] = useState("0");

  // Полный снимок текущего состояния живой панели (для сохранения в уходящую
  // вкладку). Делегирует panel.snapshot() — selected копируется там.
  const liveSnapshot = useCallback((): PanelSnapshot => panel.snapshot(), [panel]);

  // Приводит живую панель к снимку вкладки. Тот же источник → мгновенная
  // регидратация без загрузки листинга (restore). Другой источник → смена
  // источника с целевым путём (F1-деградация; выделение/история сбрасываются
  // перезагрузкой). Сортировка в обоих случаях приходит из снимка (restore
  // ставит её сам; для кросс-source — applySort после смены источника).
  const restoreTab = useCallback(
    (tab: PanelTab): void => {
      if (sameSource(tab.snapshot.source, source)) {
        panel.restore(tab.snapshot);
      } else {
        changeSourceToPath(tab.snapshot.source, tab.snapshot.path);
        panel.applySort(tab.snapshot.sort);
      }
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
      // Сохраняем полный снимок уходящей (сейчас активной) вкладки.
      const outgoing = liveSnapshot();
      setTabs((cur) =>
        cur.map((tt) => (tt.id === activeTabId ? { ...tt, snapshot: outgoing } : tt)),
      );
      setActiveTabId(id);
      restoreTab(target);
    },
    [activeTabId, tabs, liveSnapshot, restoreTab],
  );

  const newTab = useCallback((): void => {
    const id = makeId();
    // Новая вкладка — ЧИСТЫЙ вид текущего пути/источника активной вкладки:
    // тот же листинг/сортировка, но без наследования выделения/курсора/фильтра/
    // истории (как новая вкладка в браузере/TC — свежий взгляд на директорию).
    const current = liveSnapshot();
    const fresh: PanelSnapshot = {
      source: current.source,
      path: current.path,
      entries: current.entries,
      sort: current.sort,
      selected: new Set(),
      cursor: null,
      filter: "",
      backStack: [],
      forwardStack: [],
      anchor: null,
    };
    // Перед добавлением фиксируем актуальный снимок уходящей вкладки (её
    // состояние могло измениться с последнего переключения).
    setTabs((cur) => {
      const snapped = cur.map((tt) =>
        tt.id === activeTabId ? { ...tt, snapshot: current } : tt,
      );
      return [...snapped, { id, snapshot: fresh }];
    });
    setActiveTabId(id);
    // Живая панель уже на нужном пути (дубль текущего). Чтобы новая вкладка была
    // именно «чистым видом», сбрасываем выделение/фильтр живой панели.
    panel.clearSelection();
    panel.clearFilter();
    panel.setCursor(null);
  }, [makeId, activeTabId, liveSnapshot, panel]);

  // Открывает `path` (директорию текущего источника активной вкладки) в
  // НОВОЙ вкладке — чистый вид (без выделения/фильтра/истории), как newTab,
  // но на другом пути, ещё не загруженном живой панелью: снимок новой вкладки
  // не может взять entries активной (они относятся к другой директории),
  // поэтому листинг грузится через panel.navigateFresh. Снимок кладётся в
  // state сразу с пустыми entries — актуализируется после загрузки эффектом
  // displayTabs (метка активной вкладки следует за живым path/source панели).
  const openPathInNewTab = useCallback(
    (path: string): void => {
      const id = makeId();
      const current = liveSnapshot();
      const fresh: PanelSnapshot = {
        source: current.source,
        path,
        entries: [],
        sort: current.sort,
        selected: new Set(),
        cursor: null,
        filter: "",
        backStack: [],
        forwardStack: [],
        anchor: null,
      };
      setTabs((cur) => {
        const snapped = cur.map((tt) =>
          tt.id === activeTabId ? { ...tt, snapshot: current } : tt,
        );
        return [...snapped, { id, snapshot: fresh }];
      });
      setActiveTabId(id);
      void panel.navigateFresh(path);
    },
    [makeId, activeTabId, liveSnapshot, panel],
  );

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

  // Отображаемые вкладки: снимок в `tabs`-state актуализируется лишь при
  // переключении/newTab, поэтому метка АКТИВНОЙ вкладки без этого «застывала»
  // на старом пути при навигации по папкам. Для UI подставляем в активную
  // вкладку ЖИВОЙ путь/источник панели — метка всегда отражает текущую
  // директорию. Сырой `tabs`-state (для restore) не трогаем: он актуализируется
  // полным снимком при selectTab/newTab/closeTab.
  const displayTabs = useMemo<readonly PanelTab[]>(
    () =>
      tabs.map((tt) =>
        tt.id === activeTabId
          ? { ...tt, snapshot: { ...tt.snapshot, path: panel.path, source } }
          : tt,
      ),
    [tabs, activeTabId, panel.path, source],
  );

  return {
    tabs: displayTabs,
    activeTabId,
    newTab,
    openPathInNewTab,
    closeTab,
    selectTab,
    nextTab,
  };
}
