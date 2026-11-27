/**
 * Хук состояния одной панели: навигация, сортировка, выделение.
 * Зависимости (loadDir) инъектируются для тестируемости без Tauri.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FileEntry } from "@/types/sftp";
import type { PanelSource } from "@/types/panel";
import type { SortKey, SortState } from "@/lib/fileSort";
import { filterEntries, filterHidden, sortEntries, toggleSort } from "@/lib/fileSort";
import { isRoot, joinPath, PARENT_DIR_NAME, parentPath } from "@/lib/fsPath";
import type { FsError } from "@/types/fsError";
import { toFsError } from "@/types/fsError";

/** Функция загрузки листинга директории (инъекция). */
export type LoadDir = (source: PanelSource, path: string) => Promise<FileEntry[]>;

/**
 * Полный снимок внутреннего состояния панели для сохранения per-tab
 * (folder tabs, F2). В отличие от F1-снимка `{ source, path, sort }`, включает
 * листинг, выделение, курсор, фильтр и историю навигации — чтобы при
 * восстановлении ({@link PanelController.restore}) вкладка вернулась ровно в
 * тот вид, в котором была покинута, без повторной загрузки листинга.
 *
 * `error`/`loading` намеренно НЕ входят в снимок: восстановление даёт «готовое»
 * состояние (loading=false, error=null). `filterFocusRequest` — эфемерный
 * UI-сигнал фокуса, не часть логического состояния вкладки.
 */
export interface PanelSnapshot {
  readonly source: PanelSource;
  readonly path: string;
  readonly entries: readonly FileEntry[];
  readonly sort: SortState;
  /** Копия множества выделения (не разделяемая ссылка между вкладками). */
  readonly selected: ReadonlySet<string>;
  readonly cursor: string | null;
  readonly filter: string;
  readonly backStack: readonly string[];
  readonly forwardStack: readonly string[];
  /** Якорь Shift-диапазона (`anchorRef.current`). */
  readonly anchor: string | null;
}

/** Публичное состояние и действия панели. */
export interface PanelController {
  readonly source: PanelSource;
  readonly path: string;
  readonly entries: FileEntry[];
  /**
   * Записи текущей директории после отсечения скрытых файлов (настройка
   * `showHidden`), применения inline-фильтра ({@link filter}) и сортировки:
   * `sort(filter(hidden(entries)))`. Все производные (статус-бар, счётчики
   * объектов, выделение, рендер списка, DnD) честно отражают итоговый вид.
   */
  readonly sortedEntries: FileEntry[];
  readonly sort: SortState;
  readonly selected: ReadonlySet<string>;
  readonly loading: boolean;
  /**
   * Ошибка последней загрузки листинга или `null`.
   *
   * Хранится как {@link FsError}, а не как строка: код ошибки нужен для
   * перевода в локализованное сообщение при рендере (`fsErrorText`) — иначе
   * пользователь видел бы технический текст от ОС в её собственной локали.
   * `.message` (технические детали) остаётся доступным, т.к. `FsError`
   * наследует `Error`.
   */
  readonly error: FsError | null;
  readonly cursor: string | null;
  /** Текущая строка inline-фильтра списка (по подстроке имени). Пустая = без фильтра. */
  readonly filter: string;
  /**
   * Монотонный счётчик явных обновлений панели ({@link reload} — F2/кнопка
   * «Обновить»). Растёт при каждом вызове, даже если листинг той же директории
   * не изменился. Потребители кэшей, производных от листинга (напр. счётчики
   * объектов в `useDirCounts`), используют его как сигнал сброса: «Обновить»
   * означает «перечитай данные», а не «переиспользуй закэшированное».
   */
  readonly reloadGeneration: number;
  /**
   * Счётчик запросов на фокус поля фильтра. Растёт при каждом
   * {@link requestFilterFocus}; `FilePanel` реагирует на изменение, фокусируя
   * input (мост фокуса без императивных ref через границы компонентов).
   */
  readonly filterFocusRequest: number;
  /** Есть ли директория, в которую можно вернуться (история навигации назад). */
  readonly canGoBack: boolean;
  /** Есть ли директория, в которую можно перейти вперёд (после `navigateBack`). */
  readonly canGoForward: boolean;
  reload: () => Promise<void>;
  navigateInto: (entry: FileEntry) => Promise<void>;
  navigateUp: () => Promise<void>;
  navigateTo: (path: string) => Promise<void>;
  /**
   * Переходит на `path`, загружая листинг, но в отличие от {@link navigateTo}
   * СБРАСЫВАЕТ историю back/forward (новый контекст навигации, а не шаг внутри
   * текущего). Используется при открытии директории в НОВОЙ вкладке
   * (`usePanelTabs.openPathInNewTab`) — та же логика, что и при смене источника
   * панели (новый контекст → чистая история).
   */
  navigateFresh: (path: string) => Promise<void>;
  /** Возврат в предыдущую директорию из истории навигации панели. */
  navigateBack: () => Promise<void>;
  /** Переход вперёд в директорию, из которой был выполнен `navigateBack`. */
  navigateForward: () => Promise<void>;
  setSort: (key: SortKey) => void;
  /**
   * Прямо устанавливает произвольное состояние сортировки (не toggle).
   * Нужно для восстановления снимка сортировки при переключении вкладок
   * ({@link usePanelTabs}): `setSort` переключает направление того же ключа и не
   * годится для восстановления конкретного {@link SortState}.
   */
  applySort: (state: SortState) => void;
  /**
   * Читает полный снимок внутреннего состояния панели ({@link PanelSnapshot})
   * для сохранения активной вкладки перед переключением (folder tabs, F2).
   * `selected` копируется (не разделяется ссылкой между вкладками).
   */
  snapshot: () => PanelSnapshot;
  /**
   * Регидратирует всё состояние панели из снимка {@link PanelSnapshot} БЕЗ
   * повторной загрузки листинга (`loadDir` не вызывается): entries уже в
   * снимке, восстановление мгновенное и без мигания. Используется при
   * возврате на ранее покинутую вкладку (folder tabs, F2). Восстанавливает
   * loading=false / error=null. Снимок должен относиться к текущему источнику
   * панели (для смены источника используется отдельный путь — см.
   * `usePanelTabs`).
   */
  restore: (snap: PanelSnapshot) => void;
  setCursor: (name: string | null) => void;
  /**
   * Перемещает курсор по порядку {@link sortedEntries} (навигация стрелками).
   * На краю списка курсор не переносится по кругу (упирается в первую/
   * последнюю запись).
   *
   * - `"up"`/`"down"` двигают курсор на `columns` позиций назад/вперёд —
   *   в плоском списке/дереве `columns` не задаётся (по умолчанию 1, шаг на
   *   соседнюю запись); в сетке плиток (режим `tilesSmall`/`tilesLarge`)
   *   вызывающий код передаёт число колонок текущей раскладки, чтобы Up/Down
   *   двигали курсор на строку вверх/вниз, а не на соседнюю плитку.
   * - `"left"`/`"right"` всегда двигают курсор на одну позицию назад/вперёд
   *   (соседняя плитка/запись) — используются только в режиме плиток.
   * - `extend === false` (обычные стрелки): курсор переезжает на новую
   *   позицию и она становится единственным выделением (как одиночный клик).
   * - `extend === true` (Shift+стрелки): курсор переезжает на новую позицию,
   *   а выделение расширяется диапазоном от якоря до неё (как Shift+клик).
   *   Якорь не двигается.
   *
   * Если выделения/курсора ещё нет, первый шаг ставит курсор на крайнюю запись
   * (первую при движении вперёд — `"down"`/`"right"`, последнюю при движении
   * назад — `"up"`/`"left"`).
   */
  /**
   * Перемещает курсор стрелками. `includeParentRow` — учитывать служебную
   * строку «..» ({@link PARENT_DIR_NAME}) как виртуальный первый ряд: он
   * отрисован только в режимах «список» (плитки/дерево строку «..» не
   * показывают), поэтому флаг задаёт вызывающий (`DualPanelManager`).
   */
  moveCursor: (
    direction: "up" | "down" | "left" | "right",
    extend: boolean,
    columns?: number,
    includeParentRow?: boolean,
  ) => void;
  /** Задаёт строку inline-фильтра списка (сужает {@link sortedEntries}). */
  setFilter: (value: string) => void;
  /** Сбрасывает inline-фильтр (эквивалент `setFilter("")`). */
  clearFilter: () => void;
  /** Запрашивает фокус поля фильтра активной панели (инкремент счётчика-сигнала). */
  requestFilterFocus: () => void;
  /** Toggle одного имени (Ctrl+клик — выделение по одному, не трогая остальные). */
  toggleSelected: (name: string) => void;
  /** Заменяет выделение единственной записью (обычный клик без модификаторов). */
  selectOnly: (name: string) => void;
  /**
   * Выделяет диапазон от якоря (последней точки selectOnly/toggleSelected) до
   * `name` в порядке {@link sortedEntries} (Shift+клик). `additive` — не
   * заменять текущее выделение, а объединять с ним (Ctrl+Shift+клик). Якорь
   * не двигается.
   */
  selectRange: (name: string, additive: boolean) => void;
  /** Выделяет все записи текущей директории (Ctrl+A). */
  selectAll: () => void;
  clearSelection: () => void;
  selectedEntries: () => FileEntry[];
}

/** Сортировка по умолчанию для свежей/восстановленной без снимка вкладки. */
export const DEFAULT_SORT: SortState = { key: "name", dir: "asc" };

export function usePanel(
  source: PanelSource,
  initialPath: string,
  loadDir: LoadDir,
  /**
   * Резолвер стартового пути для конкретного `source`, вызывается при каждой
   * смене источника (включая первый маунт). Если не задан — используется
   * фиксированный `initialPath` (как раньше). Нужен для того, чтобы при
   * переключении панели на remote-хост стартовым путём была домашняя
   * директория *remote*-пользователя, а не путь, который был у панели до
   * переключения (иначе SFTP-листинг локального `/home/<user>` на сервере,
   * где такого пути нет, падает с «No such file»).
   */
    resolveInitialPath?: (source: PanelSource) => Promise<string>,
    /**
     * Настройки отображения записей, применяемые к {@link sortedEntries}:
     * показ скрытых файлов (по умолчанию выключен) и группировка папок выше
     * файлов (по умолчанию включена). Обычно приходят из `useSettings()` —
     * вынесены аргументом (а не читаются хуком напрямую), чтобы `usePanel`
     * оставался тестируемым без `SettingsProvider`.
     */
    options?: { readonly showHidden?: boolean; readonly foldersFirst?: boolean },
    /**
     * Колбэк явной навигации (для истории посещённых путей, Directory Hotlist).
     * Вызывается с `(source, path)` только на успешный коммит **явной**
     * навигации (`navigateTo`/`navigateInto`/`navigateUp`/`navigateFresh`/
     * `navigateBack`/`navigateForward`) — не на стартовую загрузку при смене
     * источника панели (иначе лента забивалась бы технической стартовой
     * директорией при каждом переключении хоста) и не на неудачную загрузку
     * (ошибочный путь не должен попадать в историю). `usePanel` не знает про
     * Tauri/хранилище истории напрямую — вызывающий (`DualPanelManager`)
     * передаёт замыкание на `pushHistory`.
     */
    onNavigate?: (source: PanelSource, path: string) => void,
): PanelController {
  const showHidden = options?.showHidden ?? false;
  const foldersFirst = options?.foldersFirst ?? true;
  const [path, setPath] = useState(initialPath);
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [sort, setSortState] = useState<SortState>(DEFAULT_SORT);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<FsError | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  // Inline-фильтр списка (по подстроке имени). Сбрасывается при смене
  // директории (навигация), но сохраняется при reload (F2) — см. ниже.
  const [filter, setFilterState] = useState("");
  // Счётчик-сигнал запроса фокуса поля фильтра (FilePanel фокусирует input при
  // изменении). Мост фокуса через границу компонентов без императивного ref.
  const [filterFocusRequest, setFilterFocusRequest] = useState(0);
  // Счётчик явных обновлений (F2/«Обновить») — сигнал сброса производных
  // кэшей (см. reloadGeneration в PanelController). Отдельное состояние, а не
  // ref: потребители должны перерендериться при его изменении.
  const [reloadGeneration, setReloadGeneration] = useState(0);
  /** Якорь для Shift-диапазона (последняя точка одиночного выбора). */
  const anchorRef = useRef<string | null>(null);
  /**
   * История навигации панели (аналог "назад"/"вперёд" в проводниках ОС).
   * `backStack` — пути, из которых пришли (верх стека — ближайший предыдущий);
   * `forwardStack` — пути, отменённые `navigateBack`, доступные для возврата
   * `navigateForward`. Явная навигация (внутрь/вверх/по пути) пушит текущий
   * путь в `backStack` и обнуляет `forwardStack` (как в браузере: новый переход
   * стирает "вперёд"). Текущий путь читается через ref, а не замыканием на
   * `path`, чтобы избежать гонок между несколькими последовательными вызовами.
   */
  const [backStack, setBackStack] = useState<string[]>([]);
  const [forwardStack, setForwardStack] = useState<string[]>([]);
  const pathRef = useRef(path);
  // Ref обновляется эффектом, а не во время рендера (React запрещает мутацию
  // ref-значений в теле компонента/хука — только в эффектах/обработчиках).
  useEffect(() => {
    pathRef.current = path;
  }, [path]);

  // Возвращает `true` при успешной загрузке — вызывающие явной навигации
  // (navigateExplicit/navigateFresh/navigateBack/navigateForward) используют
  // это, чтобы репортить onNavigate только на реально успешный переход, а не
  // на ошибочный путь.
  const loadPath = useCallback(
    async (target: string): Promise<boolean> => {
      setLoading(true);
      setError(null);
      try {
        const list = await loadDir(source, target);
        setEntries(list);
        setPath(target);
        setSelected(new Set());
        anchorRef.current = null;
        return true;
      } catch (e) {
        setError(toFsError(e));
        setEntries([]);
        return false;
      } finally {
        setLoading(false);
      }
    },
    [loadDir, source],
  );

  // Перезагрузка при смене источника панели. Загрузка листинга — синхронизация
  // с внешней системой (ФС/SSH), это допустимое использование эффекта для
  // data fetching; initialPath намеренно не в зависимостях (берётся только на
  // старте нового источника). Смена источника — новый контекст навигации,
  // история очищается (как переход на другой сайт стирает историю вкладки).
  //
  // Стартовый путь для нового `source` — либо результат `resolveInitialPath`
  // (напр. домашняя директория remote-пользователя для SSH-хоста), либо
  // фиксированный `initialPath`, если резолвер не задан. `cancelled` защищает
  // от гонки: если source сменится ещё раз, пока резолвер асинхронно ждёт
  // ответа backend-а (напр. пользователь быстро переключил панель дважды),
  // устаревший результат не должен перезаписать уже актуальное состояние.
  /* eslint-disable react-hooks/exhaustive-deps, react-hooks/set-state-in-effect */
  useEffect(() => {
    let cancelled = false;
    setBackStack([]);
    setForwardStack([]);
    setFilterState(""); // новый источник — новый контекст, фильтр сбрасывается
    if (resolveInitialPath === undefined) {
      void loadPath(initialPath);
    } else {
      setLoading(true);
      setError(null);
      void resolveInitialPath(source)
        .then((target) => {
          if (!cancelled) {
            return loadPath(target);
          }
          return undefined;
        })
        .catch((e: unknown) => {
          if (!cancelled) {
            setError(toFsError(e));
            setEntries([]);
            setLoading(false);
          }
        });
    }
    return () => {
      cancelled = true;
    };
  }, [source]);
  /* eslint-enable react-hooks/exhaustive-deps, react-hooks/set-state-in-effect */

  const reload = useCallback(async (): Promise<void> => {
    setReloadGeneration((generation) => generation + 1);
    await loadPath(path);
  }, [loadPath, path]);

  /** Явная навигация (не назад/вперёд): пушит текущий путь в историю назад. */
  const navigateExplicit = useCallback(
    async (target: string) => {
      const from = pathRef.current;
      if (target === from) {
        return;
      }
      setBackStack((cur) => [...cur, from]);
      setForwardStack([]);
      // Смена директории сбрасывает фильтр (как в TC/проводниках). Сброс —
      // на границе смены директории (навигация), а не в общем loadPath,
      // чтобы reload (F2) сохранял активный фильтр.
      setFilterState("");
      const ok = await loadPath(target);
      if (ok) {
        onNavigate?.(source, target);
      }
    },
    [loadPath, onNavigate, source],
  );

  const navigateInto = useCallback(
    async (entry: FileEntry) => {
      if (entry.kind !== "directory") {
        return;
      }
      await navigateExplicit(joinPath(path, entry.name));
    },
    [navigateExplicit, path],
  );

  const navigateUp = useCallback(async () => {
    if (isRoot(path)) {
      return;
    }
    await navigateExplicit(parentPath(path));
  }, [navigateExplicit, path]);

  const navigateTo = useCallback((target: string) => navigateExplicit(target), [navigateExplicit]);

  // Переход с чистой историей (новый контекст навигации, а не шаг вперёд) —
  // для открытия директории в новой вкладке. В отличие от navigateExplicit,
  // НЕ пушит текущий путь в backStack (иначе «назад» вела бы в директорию
  // другой вкладки, у которой не было общей истории).
  const navigateFresh = useCallback(
    async (target: string) => {
      setBackStack([]);
      setForwardStack([]);
      setFilterState("");
      const ok = await loadPath(target);
      if (ok) {
        onNavigate?.(source, target);
      }
    },
    [loadPath, onNavigate, source],
  );

  const navigateBack = useCallback(async () => {
    const prev = backStack.at(-1);
    if (prev === undefined) {
      return;
    }
    setBackStack((cur) => cur.slice(0, -1));
    setForwardStack((cur) => [...cur, pathRef.current]);
    setFilterState(""); // смена директории — сброс фильтра
    const ok = await loadPath(prev);
    if (ok) {
      onNavigate?.(source, prev);
    }
  }, [backStack, loadPath, onNavigate, source]);

  const navigateForward = useCallback(async () => {
    const next = forwardStack.at(-1);
    if (next === undefined) {
      return;
    }
    setForwardStack((cur) => cur.slice(0, -1));
    setBackStack((cur) => [...cur, pathRef.current]);
    setFilterState(""); // смена директории — сброс фильтра
    const ok = await loadPath(next);
    if (ok) {
      onNavigate?.(source, next);
    }
  }, [forwardStack, loadPath, onNavigate, source]);

  const setSort = useCallback((key: SortKey) => {
    setSortState((cur) => toggleSort(cur, key));
  }, []);

  // Прямая установка состояния сортировки (для восстановления снимка вкладки).
  const applySort = useCallback((state: SortState) => {
    setSortState(state);
  }, []);

  // Полный снимок внутреннего состояния (folder tabs, F2). `selected`
  // копируется, чтобы вкладки не разделяли одно множество выделения ссылкой:
  // последующая мутация выделения активной вкладки не должна затрагивать снимок
  // ранее покинутой. entries/back/forward — те же массивы (иммутабельны по
  // конвенции usePanel: setEntries всегда кладёт новый массив), копировать не
  // требуется.
  const snapshot = useCallback(
    (): PanelSnapshot => ({
      source,
      path,
      entries,
      sort,
      selected: new Set(selected),
      cursor,
      filter,
      backStack,
      forwardStack,
      anchor: anchorRef.current,
    }),
    [source, path, entries, sort, selected, cursor, filter, backStack, forwardStack],
  );

  // Регидратация состояния из снимка БЕЗ вызова loadDir (entries уже в снимке).
  // Восстановление мгновенное и без мигания. loading/error приводятся к
  // «готовому» состоянию (снимок берётся только для успешно загруженной
  // вкладки). pathRef синхронизируется существующим эффектом на [path].
  const restore = useCallback((snap: PanelSnapshot): void => {
    setEntries([...snap.entries]);
    setPath(snap.path);
    setSortState(snap.sort);
    setSelected(new Set(snap.selected));
    setCursor(snap.cursor);
    setFilterState(snap.filter);
    setBackStack([...snap.backStack]);
    setForwardStack([...snap.forwardStack]);
    anchorRef.current = snap.anchor;
    setLoading(false);
    setError(null);
  }, []);

  // Ctrl+клик: toggle одного имени, не трогая остальное выделение. Становится
  // новым якорем диапазона (как в проводниках ОС — Shift после Ctrl-клика
  // продолжает диапазон от последней одиночной точки).
  const toggleSelected = useCallback((name: string) => {
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(name)) {
        next.delete(name);
      } else {
        next.add(name);
      }
      return next;
    });
    anchorRef.current = name;
  }, []);

  // Обычный клик: заменяет выделение единственной записью и ставит якорь.
  const selectOnly = useCallback((name: string) => {
    setSelected(new Set([name]));
    anchorRef.current = name;
  }, []);

  const clearSelection = useCallback(() => {
    setSelected(new Set());
    anchorRef.current = null;
  }, []);

  // sort(filter(hidden(entries))): скрытые файлы отсекаются первыми, затем
  // inline-фильтр, затем сортировка. Все потребители sortedEntries
  // (статус-бар, счётчики, выделение, рендер, DnD) видят один и тот же
  // итоговый список — единый источник истины для «видимого».
  const sortedEntries = useMemo(
    () => sortEntries(filterEntries(filterHidden(entries, showHidden), filter), sort, foldersFirst),
    [entries, filter, sort, showHidden, foldersFirst],
  );

  // Shift+клик: диапазон от якоря до `name` в порядке отображения
  // (sortedEntries). Если якоря ещё нет (первый клик — сразу Shift), диапазон
  // вырождается в одну запись. `additive` (Ctrl+Shift) объединяет диапазон с
  // текущим выделением вместо замены. Якорь не двигается — повторный
  // Shift+клик пересчитывает диапазон от той же точки.
  const selectRange = useCallback(
    (name: string, additive: boolean) => {
      const anchor = anchorRef.current ?? name;
      const names = sortedEntries.map((e) => e.name);
      const anchorIdx = names.indexOf(anchor);
      const targetIdx = names.indexOf(name);
      if (anchorIdx === -1 || targetIdx === -1) {
        return;
      }
      const [from, to] = anchorIdx <= targetIdx ? [anchorIdx, targetIdx] : [targetIdx, anchorIdx];
      const range = names.slice(from, to + 1);
      setSelected((cur) => new Set(additive ? [...cur, ...range] : range));
    },
    [sortedEntries],
  );

  // Ctrl+A: выделяет все записи текущей директории. Якорь — последняя запись
  // в порядке отображения (следующий Shift+клик продолжит диапазон оттуда).
  const selectAll = useCallback(() => {
    setSelected(new Set(sortedEntries.map((e) => e.name)));
    const last = sortedEntries.at(-1);
    if (last !== undefined) {
      anchorRef.current = last.name;
    }
  }, [sortedEntries]);

  // Навигация стрелками: перемещает курсор в порядке sortedEntries (без
  // переноса по кругу). Up/Down шагают на `columns` позиций (1 — обычный
  // список/дерево; число колонок сетки — режим плиток, чтобы двигаться по
  // строкам, а не по соседним плиткам); Left/Right всегда шагают на 1 (только
  // режим плиток). Обычные стрелки заменяют выделение (selectOnly),
  // Shift+стрелки расширяют диапазон от якоря (как Shift+клик, якорь не
  // двигается).
  const moveCursor = useCallback(
    (
      direction: "up" | "down" | "left" | "right",
      extend: boolean,
      columns = 1,
      includeParentRow = false,
    ) => {
      const names = sortedEntries.map((e) => e.name);
      // Строка «..» — виртуальный ряд перед записями: в `entries` её нет, и
      // курсор может на неё встать, только если она реально отрисована (режим
      // списка, путь не корень) и имя «..» не занято реальной записью.
      const hasParentRow = includeParentRow && !isRoot(path) && !names.includes(PARENT_DIR_NAME);
      if (names.length === 0 && !hasParentRow) {
        return;
      }
      const forward = direction === "down" || direction === "right";
      const rowStep = direction === "up" || direction === "down" ? columns : 1;
      const step = forward ? rowStep : -rowStep;
      // Виртуальный индекс: 0 — строка «..», 1..names.length — записи;
      // -1 — курсора нет (или он указывает на неотрисованную строку).
      const entryIdx = cursor === null ? -1 : names.indexOf(cursor);
      const curIdx =
        hasParentRow && cursor === PARENT_DIR_NAME
          ? 0
          : entryIdx === -1
            ? -1
            : entryIdx + 1;
      let nextIdx: number;
      if (curIdx === -1) {
        // Курсора нет: первый шаг ставит его на крайнюю запись по направлению;
        // в пустой директории со строкой «..» — на саму «..».
        nextIdx = names.length === 0 ? 0 : forward ? 1 : names.length;
      } else {
        const minIdx = hasParentRow ? 0 : 1;
        nextIdx = Math.min(Math.max(curIdx + step, minIdx), names.length);
      }
      const next = nextIdx === 0 ? PARENT_DIR_NAME : names[nextIdx - 1];
      if (next === undefined) {
        return;
      }
      setCursor(next);
      if (!extend) {
        if (next === PARENT_DIR_NAME) {
          // «..» — служебная строка, в выделение не входит: курсор на ней
          // снимает выделение (аналог selectOnly для невыбираемой строки).
          setSelected(new Set());
          anchorRef.current = null;
          return;
        }
        setSelected(new Set([next]));
        anchorRef.current = next;
        return;
      }
      if (next === PARENT_DIR_NAME) {
        // Shift+стрелка на «..»: строка не выбирается — курсор двигается,
        // а выделение и якорь диапазона остаются без изменений.
        return;
      }
      // Shift+стрелки: диапазон от якоря (или текущего курсора, если якоря нет)
      // до новой позиции курсора. Якорь остаётся на месте.
      const anchor = anchorRef.current ?? cursor ?? next;
      anchorRef.current = anchor;
      const anchorIdx = names.indexOf(anchor);
      if (anchorIdx === -1) {
        setSelected(new Set([next]));
        return;
      }
      // nextIdx здесь — виртуальный индекс; в names записи идут с 0.
      const targetIdx = nextIdx - 1;
      const [from, to] =
        anchorIdx <= targetIdx ? [anchorIdx, targetIdx] : [targetIdx, anchorIdx];
      setSelected(new Set(names.slice(from, to + 1)));
    },
    [sortedEntries, cursor, path],
  );

  const selectedEntries = useCallback(
    () => entries.filter((e) => selected.has(e.name)),
    [entries, selected],
  );

  const setFilter = useCallback((value: string) => setFilterState(value), []);
  const clearFilter = useCallback(() => setFilterState(""), []);
  const requestFilterFocus = useCallback(() => setFilterFocusRequest((n) => n + 1), []);

  return {
    source,
    path,
    entries,
    sortedEntries,
    sort,
    selected,
    loading,
    error,
    cursor,
    filter,
    filterFocusRequest,
    reloadGeneration,
    canGoBack: backStack.length > 0,
    canGoForward: forwardStack.length > 0,
    reload,
    navigateInto,
    navigateUp,
    navigateTo,
    navigateFresh,
    navigateBack,
    navigateForward,
    setSort,
    applySort,
    snapshot,
    restore,
    setCursor,
    moveCursor,
    setFilter,
    clearFilter,
    requestFilterFocus,
    toggleSelected,
    selectOnly,
    selectRange,
    selectAll,
    clearSelection,
    selectedEntries,
  };
}
