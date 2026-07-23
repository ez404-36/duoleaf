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
 *
 * **Фильтрация вкладок по группе «хост + диск».** Все вкладки панели хранятся
 * в одном состоянии (`tabs`), но наружу (`PanelTabsController.tabs`) отдаются
 * только вкладки текущей группы — тот же источник (`local`/`remote(alias)`) И,
 * для `local`, тот же диск-владелец пути (`lib/diskRoot.tabGroupKey`; для
 * `remote` диск не учитывается — группировка только по `alias`). Так при
 * переключении хоста/диска в селекторе вкладки других хостов/дисков не мешают
 * списку — как в отдельных вкладках Проводника ОС на разных дисках. `nextTab`
 * (Ctrl+Tab) и `closeTab` (Ctrl+W/«×») тоже scoped к текущей группе: не
 * переключаются/не считают «последней» вкладку, если она скрыта фильтром.
 * `selectTab` НЕ фильтруется — это внутренний примитив восстановления вкладки
 * по id (включая кросс-group переключение, см. выше), а не UI-путь; сама
 * панель вкладок (`PanelTabsBar`) рендерит клик только для видимых вкладок.
 */
import { useCallback, useMemo, useRef, useState } from "react";
import type { PanelController, PanelSnapshot } from "@/hooks/usePanel";
import type { PanelSource } from "@/types/panel";
import type { MountPoint } from "@/services/fs";
import { baseName } from "@/lib/fsPath";
import { tabGroupKey } from "@/lib/diskRoot";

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
 * Группа «хост + диск» вкладки `tab` — для АКТИВНОЙ вкладки берёт живые
 * `liveSource`/`livePath` панели (её снимок в `tabs`-state устаревает между
 * переключениями, см. `displayTabs`), для прочих — их собственный снимок.
 */
function effectiveGroupKey(
  tab: PanelTab,
  activeTabId: string,
  liveSource: PanelSource,
  livePath: string,
  disks: readonly MountPoint[],
): string {
  const src = tab.id === activeTabId ? liveSource : tab.snapshot.source;
  const path = tab.id === activeTabId ? livePath : tab.snapshot.path;
  return tabGroupKey(src, path, disks);
}

/**
 * Управляет вкладками одной панели поверх живого {@link PanelController}.
 *
 * @param panel живая панель (активная вкладка).
 * @param source текущий источник живой панели (владелец — менеджер).
 * @param changeSourceToPath смена источника панели с переходом на заданный путь
 *   (для восстановления вкладки с другим источником — F1-деградация).
 * @param disks список локальных дисков ({@link useLocalDisks}) — нужен для
 *   определения диска-владельца local-путей при группировке вкладок «хост +
 *   диск» (см. модульную документацию). Пустой список (диски ещё не
 *   загружены/недоступны) — группировка local схлопывается в один общий ключ,
 *   т.е. фильтрация по диску деградирует в «показывать все local-вкладки».
 */
export function usePanelTabs(
  panel: PanelController,
  source: PanelSource,
  changeSourceToPath: ChangeSourceToPath,
  disks: readonly MountPoint[] = [],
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

  // Группа «хост + диск» ЖИВОЙ (активной) вкладки — эталон для фильтрации
  // видимого списка вкладок ({@link visibleTabs}) и scoped-версий
  // nextTab/closeTab. Использует живые `source`/`panel.path`, а не снимок —
  // группа должна реагировать на навигацию активной панели немедленно (напр.
  // переход на другой локальный диск через DiskSelector внутри той же
  // вкладки), не дожидаясь следующего selectTab/newTab.
  const currentGroupKey = useMemo(
    () => tabGroupKey(source, panel.path, disks),
    [source, panel.path, disks],
  );

  // Только вкладки той же группы «хост + диск», что и активная — сырой
  // порядок `tabs`-state сохраняется (индексы стабильны для nextTab/closeTab
  // ниже). Активная вкладка всегда входит в свою же группу (сравнивается со
  // своим же live-состоянием), поэтому список не может стать пустым.
  const groupTabs = useMemo(
    () =>
      tabs.filter(
        (tt) => effectiveGroupKey(tt, activeTabId, source, panel.path, disks) === currentGroupKey,
      ),
    [tabs, activeTabId, source, panel.path, disks, currentGroupKey],
  );

  const closeTab = useCallback(
    (id: string): void => {
      setTabs((cur) => {
        const group = cur.filter(
          (tt) => effectiveGroupKey(tt, activeTabId, source, panel.path, disks) === currentGroupKey,
        );
        if (group.length <= 1 || !group.some((tt) => tt.id === id)) {
          // Последнюю вкладку ГРУППЫ не закрываем; закрытие вкладки другой
          // (скрытой сейчас) группы — не поддерживается через этот путь (UI
          // не показывает кнопку «×» для скрытых вкладок).
          return cur;
        }
        const idx = cur.findIndex((tt) => tt.id === id);
        if (idx === -1) {
          return cur;
        }
        const next = cur.filter((tt) => tt.id !== id);
        // Если закрыли активную — активируем соседнюю В ТОЙ ЖЕ ГРУППЕ
        // (предыдущую по индексу среди группы, иначе первую группы) и
        // восстанавливаем её состояние. Группа гарантированно содержит ≥1
        // оставшуюся вкладку (проверка group.length > 1 выше).
        if (id === activeTabId) {
          const remainingGroup = next.filter(
            (tt) => effectiveGroupKey(tt, id, source, panel.path, disks) === currentGroupKey,
          );
          const idxInGroup = group.findIndex((tt) => tt.id === id);
          const neighbor =
            remainingGroup[Math.max(0, idxInGroup - 1)] ?? remainingGroup[0];
          if (neighbor !== undefined) {
            setActiveTabId(neighbor.id);
            restoreTab(neighbor);
          }
        }
        return next;
      });
    },
    [activeTabId, source, panel.path, disks, currentGroupKey, restoreTab],
  );

  const nextTab = useCallback((): void => {
    if (groupTabs.length <= 1) {
      return;
    }
    const idx = groupTabs.findIndex((tt) => tt.id === activeTabId);
    const next = groupTabs[(idx + 1) % groupTabs.length];
    if (next !== undefined) {
      selectTab(next.id);
    }
  }, [groupTabs, activeTabId, selectTab]);

  // Отображаемые вкладки: снимок в `tabs`-state актуализируется лишь при
  // переключении/newTab, поэтому метка АКТИВНОЙ вкладки без этого «застывала»
  // на старом пути при навигации по папкам. Для UI подставляем в активную
  // вкладку ЖИВОЙ путь/источник панели — метка всегда отражает текущую
  // директорию. Сырой `tabs`-state (для restore) не трогаем: он актуализируется
  // полным снимком при selectTab/newTab/closeTab. Фильтрация по группе «хост +
  // диск» применяется здесь же — вкладки других групп не видны в UI (см.
  // модульную документацию).
  const displayTabs = useMemo<readonly PanelTab[]>(
    () =>
      groupTabs.map((tt) =>
        tt.id === activeTabId
          ? { ...tt, snapshot: { ...tt.snapshot, path: panel.path, source } }
          : tt,
      ),
    [groupTabs, activeTabId, panel.path, source],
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
