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
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PanelController, PanelSnapshot } from "@/hooks/usePanel";
import { DEFAULT_SORT } from "@/hooks/usePanel";
import type { PanelSource } from "@/types/panel";
import type { MountPoint } from "@/services/fs";
import { baseName } from "@/lib/fsPath";
import { findDiskForPath, isPrefixPath, tabGroupKey } from "@/lib/diskRoot";
import type { SavedPanelSession, SavedTab } from "@/settings/sessionStore";

/** Снимок одной вкладки директории: id + полное состояние панели. */
export interface PanelTab {
  readonly id: string;
  readonly snapshot: PanelSnapshot;
  /**
   * Закреплённая вкладка (pinned tab, ПКМ → «Закрепить»/«Открепить»): скрывает
   * «×» в {@link PanelTabsBar} (защита от случайного закрытия), помечается
   * значком-булавкой слева от метки. Закрыть закреплённую вкладку всё же
   * можно явно через пункт «Закрыть» её контекстного меню/`closeTab` —
   * `pinned` влияет только на видимость кнопки «×», не на саму возможность
   * закрытия (как в браузерах).
   */
  readonly pinned: boolean;
  /**
   * `false` только для вкладки, восстановленной из сохранённой сессии
   * (`settings/sessionStore`, «Сохранять открытые вкладки после перезапуска»)
   * и ещё НИ РАЗУ не посещённой в текущем запуске — её `snapshot.entries`
   * пуст (реальный листинг никогда не загружался). Для всех остальных вкладок
   * (обычных, дублей, только что открытых) — всегда `true`: их снимок либо
   * взят из живой панели ({@link PanelController.snapshot}, реальные данные),
   * либо будет загружен немедленно (`navigateFresh`).
   *
   * {@link restoreTab} использует флаг, чтобы отличить «мгновенно
   * регидратировать из снимка» (обычный F2-путь) от «загрузить по-настоящему
   * впервые» (иначе восстановленная вкладка молча показала бы пустой список
   * вместо реального содержимого директории). Как только вкладка покидается
   * ЖИВОЙ панелью хотя бы раз (любой из snapshot-writing путей —
   * `selectTab`/`newTab`/`openPathInNewTab`/`duplicateTab`), в неё пишется
   * снимок живой панели и флаг становится `true` — самокорректирующийся
   * механизм, отдельно сбрасывать его не нужно.
   */
  readonly hydrated: boolean;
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
  /**
   * Переключает флаг {@link PanelTab.pinned} вкладки `id` (ПКМ → «Закрепить»/
   * «Открепить» в {@link PanelTabsBar}). Закреплённая вкладка скрывает «×» в
   * UI, но остаётся закрываемой явно через пункт «Закрыть» контекстного меню.
   */
  togglePin: (id: string) => void;
  /**
   * Дублирует вкладку `id` (ПКМ → «Дублировать») — открывает копию её пути
   * (текущий источник вкладки) в новой вкладке рядом с оригиналом и делает её
   * активной. Как {@link newTab}/{@link openPathInNewTab} — чистый вид (без
   * выделения/курсора/фильтра/истории), листинг грузится заново.
   */
  duplicateTab: (id: string) => void;
  /**
   * Переход на локальный диск с корнем `rootPath` через {@link DiskSelector}.
   *
   * Вкладки группируются по «хост + диск» (см. модульную документацию), поэтому
   * смена диска — это смена ВИДИМОЙ ГРУППЫ вкладок, а не навигация текущей
   * вкладки. Если у целевого диска уже есть вкладки, активируется та, с которой
   * пользователь ушёл в прошлый раз (запоминается per-диск; фолбэк — последняя
   * вкладка группы, если запомненная уже закрыта) — со СВОИМ путём (обычный
   * {@link selectTab}); иначе открывается новая вкладка в корне диска. Простой
   * `panel.navigateTo(rootPath)` здесь неверен: он утащил бы активную вкладку в
   * другую группу, затерев её путь — вернувшись на прежний диск, пользователь
   * получил бы вместо своей вкладки («Program Files») дубль корня диска.
   * Переход на УЖЕ активный диск — no-op по той же причине.
   */
  switchToDisk: (rootPath: string) => void;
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
 * Строит {@link PanelTab} из сохранённой вкладки сессии (`settings/sessionStore`,
 * «Сохранять открытые вкладки после перезапуска»). `entries` всегда пустой —
 * реальный листинг для этой вкладки ещё не загружался в текущем запуске
 * (см. {@link PanelTab.hydrated}); `sort`/выделение/курсор/фильтр/история не
 * персистятся, поэтому берутся дефолтными, как у любой «свежей» вкладки.
 */
function savedTabToPanelTab(saved: SavedTab, id: string, hydrated: boolean): PanelTab {
  return {
    id,
    pinned: saved.pinned,
    hydrated,
    snapshot: {
      source: saved.source,
      path: saved.path,
      entries: [],
      sort: DEFAULT_SORT,
      selected: new Set(),
      cursor: null,
      filter: "",
      backStack: [],
      forwardStack: [],
      anchor: null,
    },
  };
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
 * @param initialSession сохранённая сессия вкладок этой панели
 *   (`settings/sessionStore`, «Сохранять открытые вкладки после
 *   перезапуска»), если настройка включена и сессия найдена — начальный
 *   список вкладок строится из неё (все `hydrated: false`, см.
 *   {@link PanelTab.hydrated}), а не из единственной вкладки на `panel`.
 *   `undefined`/не задан — обычный старт с одной вкладкой на текущем
 *   состоянии живой панели (прежнее поведение).
 * @param onPersist если задан — вызывается при каждом изменении состава/
 *   порядка/`pinned` вкладок или активной вкладки/пути живой панели с полной
 *   {@link SavedPanelSession} для записи в хранилище (`DualPanelManager`
 *   подключает `settings/sessionStore.savePanelSession`, только когда
 *   настройка «Сохранять открытые вкладки после перезапуска» включена).
 *   `undefined` — персистентность отключена (обычный режим).
 */
export function usePanelTabs(
  panel: PanelController,
  source: PanelSource,
  changeSourceToPath: ChangeSourceToPath,
  disks: readonly MountPoint[] = [],
  initialSession?: SavedPanelSession,
  onPersist?: (session: SavedPanelSession) => void,
): PanelTabsController {
  // Монотонный счётчик id вкладок (детерминирован для тестов, в отличие от
  // crypto.randomUUID). Стартовая вкладка — id "0" (или "0".."N-1" при
  // восстановлении из сессии — по числу сохранённых вкладок).
  const nextIdRef = useRef(initialSession?.tabs.length ?? 1);
  const makeId = useCallback((): string => {
    const id = String(nextIdRef.current);
    nextIdRef.current += 1;
    return id;
  }, []);

  const [tabs, setTabs] = useState<readonly PanelTab[]>(() => {
    if (initialSession !== undefined) {
      return initialSession.tabs.map((saved, i) => savedTabToPanelTab(saved, String(i), false));
    }
    return [{ id: "0", snapshot: panel.snapshot(), pinned: false, hydrated: true }];
  });
  const [activeTabId, setActiveTabId] = useState(() =>
    initialSession !== undefined ? String(initialSession.activeIndex) : "0",
  );

  // Полный снимок текущего состояния живой панели (для сохранения в уходящую
  // вкладку). Делегирует panel.snapshot() — selected копируется там.
  const liveSnapshot = useCallback((): PanelSnapshot => panel.snapshot(), [panel]);

  // Приводит живую панель к снимку вкладки. Тот же источник И вкладка уже
  // посещалась в этом запуске ({@link PanelTab.hydrated}) → мгновенная
  // регидратация без загрузки листинга (restore). Тот же источник, но вкладка
  // восстановлена из сохранённой сессии и ЕЩЁ НЕ посещалась (`hydrated: false`,
  // `snapshot.entries` пуст) → листинг грузится по-настоящему (navigateFresh),
  // иначе вкладка молча показала бы пустой список вместо реального содержимого
  // директории. Другой источник → смена источника с целевым путём
  // (F1-деградация; выделение/история сбрасываются перезагрузкой) — грузит
  // реальный листинг независимо от `hydrated` (существующий механизм
  // `changeSourceToPath`/`resolveInitialPath` в `DualPanelManager`).
  const restoreTab = useCallback(
    (tab: PanelTab): void => {
      if (!sameSource(tab.snapshot.source, source)) {
        changeSourceToPath(tab.snapshot.source, tab.snapshot.path);
        panel.applySort(tab.snapshot.sort);
        return;
      }
      if (tab.hydrated) {
        panel.restore(tab.snapshot);
      } else {
        void panel.navigateFresh(tab.snapshot.path);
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
      // Сохраняем полный снимок уходящей (сейчас активной) вкладки — теперь её
      // снимок содержит РЕАЛЬНЫЕ данные живой панели, поэтому она становится
      // hydrated (даже если была восстановлена из сессии и ещё не посещалась).
      const outgoing = liveSnapshot();
      setTabs((cur) =>
        cur.map((tt) =>
          tt.id === activeTabId ? { ...tt, snapshot: outgoing, hydrated: true } : tt,
        ),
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
    // состояние могло измениться с последнего переключения) — теперь она
    // hydrated (снимок содержит реальные данные живой панели).
    setTabs((cur) => {
      const snapped = cur.map((tt) =>
        tt.id === activeTabId ? { ...tt, snapshot: current, hydrated: true } : tt,
      );
      return [...snapped, { id, snapshot: fresh, pinned: false, hydrated: true }];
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
          tt.id === activeTabId ? { ...tt, snapshot: current, hydrated: true } : tt,
        );
        return [...snapped, { id, snapshot: fresh, pinned: false, hydrated: true }];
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

  const togglePin = useCallback((id: string): void => {
    setTabs((cur) => cur.map((tt) => (tt.id === id ? { ...tt, pinned: !tt.pinned } : tt)));
  }, []);

  // Дублирует вкладку `id` — новая вкладка (чистый вид, без выделения/курсора/
  // фильтра/истории) сразу после оригинала в списке, становится активной.
  // Источник/путь берутся из ЖИВОЙ панели, если `id` — активная вкладка (её
  // снимок в `tabs`-state может быть устаревшим), иначе — из снимка вкладки.
  const duplicateTab = useCallback(
    (id: string): void => {
      const target = tabs.find((tt) => tt.id === id);
      if (target === undefined) {
        return;
      }
      const newId = makeId();
      const currentLive = liveSnapshot();
      const base = id === activeTabId ? currentLive : target.snapshot;
      // Дубль наследует РЕАЛЬНЫЕ данные (entries) только если источник —
      // активная вкладка (живая панель) или уже посещённая (hydrated) вкладка.
      // Дублирование ЕЩЁ НЕ посещённой восстановленной из сессии вкладки
      // (`hydrated: false`, `base.entries` пуст) не должно унаследовать пустой
      // список навсегда — дубль остаётся `hydrated: false` и подхватывает
      // реальный листинг через `restoreTab` (`navigateFresh`) ниже.
      const baseHydrated = id === activeTabId || target.hydrated;
      const fresh: PanelSnapshot = {
        source: base.source,
        path: base.path,
        entries: base.entries,
        sort: base.sort,
        selected: new Set(),
        cursor: null,
        filter: "",
        backStack: [],
        forwardStack: [],
        anchor: null,
      };
      const newTabEntry: PanelTab = {
        id: newId,
        snapshot: fresh,
        pinned: false,
        hydrated: baseHydrated,
      };
      setTabs((cur) => {
        // Фиксируем актуальный снимок уходящей (сейчас активной) вкладки перед
        // переключением на дубль — как в newTab/openPathInNewTab.
        const snapped = cur.map((tt) =>
          tt.id === activeTabId ? { ...tt, snapshot: currentLive, hydrated: true } : tt,
        );
        const idx = snapped.findIndex((tt) => tt.id === id);
        if (idx === -1) {
          return [...snapped, newTabEntry];
        }
        return [...snapped.slice(0, idx + 1), newTabEntry, ...snapped.slice(idx + 1)];
      });
      setActiveTabId(newId);
      restoreTab(newTabEntry);
    },
    [tabs, makeId, activeTabId, liveSnapshot, restoreTab],
  );

  // Последняя активная вкладка каждого локального диска (ключ — корень диска),
  // чтобы возврат на диск через `switchToDisk` открывал ту же вкладку, с
  // которой пользователь ушёл. Ref, а не state: значение читается только в
  // обработчике переключения и не влияет на рендер.
  const lastActiveByDiskRef = useRef<Record<string, string>>({});

  // Переход на другой локальный диск (DiskSelector) — смена видимой ГРУППЫ
  // вкладок, а не навигация текущей вкладки (см. документацию `switchToDisk`).
  const switchToDisk = useCallback(
    (rootPath: string): void => {
      // Диск-владелец пути ищется по САМОМУ ДЛИННОМУ совпадающему префиксу
      // (`findDiskForPath`), а не простым `isPrefixPath(rootPath, path)`:
      // корень `/` — префикс вообще любого пути, и наивная проверка сочла бы
      // `/media/user/USB` принадлежащим корневому диску.
      //
      // Fallback на прямой префикс нужен для ТОЛЬКО ЧТО смонтированного диска
      // (пункт «Смонтировать» контекстного меню `DiskSelector`): его ещё нет в
      // `disks` — список перезагружается уже ПОСЛЕ перехода, и `findDiskForPath`
      // вернул бы корневой диск вместо нового.
      const onTargetDisk = (src: PanelSource, path: string): boolean => {
        if (src.kind !== "local") {
          return false;
        }
        const owner = findDiskForPath(disks, path);
        return owner === null ? isPrefixPath(rootPath, path) : owner.path === rootPath;
      };
      // Уже на этом диске — ничего не делаем: иначе клик по текущему диску
      // сбрасывал бы путь активной вкладки в корень.
      if (onTargetDisk(source, panel.path)) {
        return;
      }
      // Запоминаем покидаемую вкладку за её диском — чтобы вернуться именно на
      // неё. Момент выбран здесь, а не в эффекте на смену `activeTabId`: между
      // сменой активной вкладки и загрузкой её пути есть промежуточный рендер
      // (id уже новый, `panel.path` ещё старый), и эффект записал бы НОВУЮ
      // вкладку за СТАРЫМ диском.
      if (source.kind === "local") {
        const leavingDisk = findDiskForPath(disks, panel.path);
        if (leavingDisk !== null) {
          lastActiveByDiskRef.current[leavingDisk.path] = activeTabId;
        }
      }
      // Вкладки целевого диска (для активной берётся живой путь — её снимок в
      // `tabs`-state может быть устаревшим, см. `displayTabs`).
      const matching = tabs.filter((tt) =>
        tt.id === activeTabId
          ? onTargetDisk(source, panel.path)
          : onTargetDisk(tt.snapshot.source, tt.snapshot.path),
      );
      if (matching.length === 0) {
        openPathInNewTab(rootPath);
        return;
      }
      // Возвращаемся на ТУ вкладку диска, с которой ушли (`lastActiveByDiskRef`),
      // а не просто на последнюю в списке: при нескольких вкладках одного диска
      // пользователь ожидает вернуться туда, где был. Если запомненная вкладка
      // уже закрыта — фолбэк на последнюю вкладку группы.
      const remembered = lastActiveByDiskRef.current[rootPath];
      const target = matching.find((tt) => tt.id === remembered) ?? matching.at(-1);
      if (target !== undefined) {
        selectTab(target.id);
      }
    },
    [tabs, activeTabId, source, panel.path, disks, selectTab, openPathInNewTab],
  );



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

  // Персистит сессию вкладок при каждом изменении состава/`pinned`/активной
  // вкладки или пути живой панели (навигация внутри активной вкладки должна
  // тоже обновлять сохранённый путь — иначе после рестарта восстановился бы
  // путь на момент ПРЕДЫДУЩЕГО переключения вкладки, а не текущий). Пишет
  // ВЕСЬ (не только видимую группу) список `tabs` — сохранённая сессия должна
  // покрывать вкладки всех хостов/дисков панели, а не только группу активной.
  // Активная вкладка сериализуется как её ИНДЕКС в `tabs` (id не переживают
  // рестарт — `nextIdRef` не персистится). `onPersist === undefined`
  // (настройка выключена) — эффект не подписывается на `tabs`/`panel.path` и
  // не выполняет лишнюю работу при каждом изменении состояния.
  useEffect(() => {
    if (onPersist === undefined) {
      return;
    }
    const activeIndex = tabs.findIndex((tt) => tt.id === activeTabId);
    if (activeIndex === -1) {
      return;
    }
    const active = tabs[activeIndex];
    // Пока восстановленная из сессии вкладка не загрузилась хотя бы раз
    // (`hydrated: false`), `panel.path` может НЕ отражать её сохранённый путь:
    // `usePanel` коммитит путь только на УСПЕШНУЮ загрузку, поэтому при сбое
    // (диск ещё не смонтирован, каталог удалён, remote-сессия не подтверждена)
    // он остаётся равным стартовому `initialPath`. Записать его сюда — значит
    // молча затереть сохранённый путь вкладки: следующий запуск открыл бы
    // стартовый каталог другого диска, и вкладки восстановленной группы «хост +
    // диск» пропали бы из виду (регрессия «после перезагрузки сбросился
    // выбранный диск»). Поэтому у такой вкладки живой путь принимается, только
    // если панель реально дошла до её источника И вложена в её сохранённый путь
    // (успешная загрузка либо навигация вглубь неё); иначе персистится
    // сохранённый путь — до первой успешной загрузки.
    const restoring =
      active !== undefined &&
      !active.hydrated &&
      !(sameSource(active.snapshot.source, source) && isPrefixPath(active.snapshot.path, panel.path));
    const activePath = restoring ? active.snapshot.path : panel.path;
    const activeSource = restoring ? active.snapshot.source : source;
    const savedTabs: SavedTab[] = tabs.map((tt) =>
      tt.id === activeTabId
        ? { source: activeSource, path: activePath, pinned: tt.pinned }
        : { source: tt.snapshot.source, path: tt.snapshot.path, pinned: tt.pinned },
    );
    onPersist({ tabs: savedTabs, activeIndex });
  }, [tabs, activeTabId, source, panel.path, onPersist]);

  return {
    tabs: displayTabs,
    activeTabId,
    newTab,
    openPathInNewTab,
    closeTab,
    selectTab,
    nextTab,
    togglePin,
    duplicateTab,
    switchToDisk,
  };
}
