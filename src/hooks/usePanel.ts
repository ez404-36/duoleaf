/**
 * Хук состояния одной панели: навигация, сортировка, выделение.
 * Зависимости (loadDir) инъектируются для тестируемости без Tauri.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import type { FileEntry } from "@/types/sftp";
import type { PanelSource } from "@/types/panel";
import type { SortKey, SortState } from "@/lib/fileSort";
import { sortEntries, toggleSort } from "@/lib/fileSort";
import { isRoot, joinPath, parentPath } from "@/lib/fsPath";

/** Функция загрузки листинга директории (инъекция). */
export type LoadDir = (source: PanelSource, path: string) => Promise<FileEntry[]>;

/** Публичное состояние и действия панели. */
export interface PanelController {
  readonly source: PanelSource;
  readonly path: string;
  readonly entries: FileEntry[];
  readonly sortedEntries: FileEntry[];
  readonly sort: SortState;
  readonly selected: ReadonlySet<string>;
  readonly loading: boolean;
  readonly error: string | null;
  readonly cursor: string | null;
  reload: () => Promise<void>;
  navigateInto: (entry: FileEntry) => Promise<void>;
  navigateUp: () => Promise<void>;
  navigateTo: (path: string) => Promise<void>;
  setSort: (key: SortKey) => void;
  setCursor: (name: string | null) => void;
  toggleSelected: (name: string) => void;
  clearSelection: () => void;
  selectedEntries: () => FileEntry[];
}

const DEFAULT_SORT: SortState = { key: "name", dir: "asc" };

export function usePanel(
  source: PanelSource,
  initialPath: string,
  loadDir: LoadDir,
): PanelController {
  const [path, setPath] = useState(initialPath);
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [sort, setSortState] = useState<SortState>(DEFAULT_SORT);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);

  const loadPath = useCallback(
    async (target: string) => {
      setLoading(true);
      setError(null);
      try {
        const list = await loadDir(source, target);
        setEntries(list);
        setPath(target);
        setSelected(new Set());
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        setEntries([]);
      } finally {
        setLoading(false);
      }
    },
    [loadDir, source],
  );

  // Перезагрузка при смене источника панели. Загрузка листинга — синхронизация
  // с внешней системой (ФС/SSH), это допустимое использование эффекта для
  // data fetching; initialPath намеренно не в зависимостях (берётся только на
  // старте нового источника).
  /* eslint-disable react-hooks/exhaustive-deps, react-hooks/set-state-in-effect */
  useEffect(() => {
    void loadPath(initialPath);
  }, [source]);
  /* eslint-enable react-hooks/exhaustive-deps, react-hooks/set-state-in-effect */

  const reload = useCallback(() => loadPath(path), [loadPath, path]);

  const navigateInto = useCallback(
    async (entry: FileEntry) => {
      if (entry.kind !== "directory") {
        return;
      }
      await loadPath(joinPath(path, entry.name));
    },
    [loadPath, path],
  );

  const navigateUp = useCallback(async () => {
    if (isRoot(path)) {
      return;
    }
    await loadPath(parentPath(path));
  }, [loadPath, path]);

  const navigateTo = useCallback((target: string) => loadPath(target), [loadPath]);

  const setSort = useCallback((key: SortKey) => {
    setSortState((cur) => toggleSort(cur, key));
  }, []);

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
  }, []);

  const clearSelection = useCallback(() => setSelected(new Set()), []);

  const sortedEntries = useMemo(() => sortEntries(entries, sort), [entries, sort]);

  const selectedEntries = useCallback(
    () => entries.filter((e) => selected.has(e.name)),
    [entries, selected],
  );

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
    reload,
    navigateInto,
    navigateUp,
    navigateTo,
    setSort,
    setCursor,
    toggleSelected,
    clearSelection,
    selectedEntries,
  };
}
