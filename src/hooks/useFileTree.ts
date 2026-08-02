/**
 * Хук состояния разворачиваемого дерева директорий (режим отображения `tree`).
 *
 * В отличие от плоского списка/плиток, дерево строится от КОРНЯ файловой
 * системы источника (`/` или `C:\`/`\\server\share` на Windows — см.
 * {@link pathRoot}), а не от текущей директории панели: иначе внутри дерева
 * было бы невозможно перейти в директории вне текущего поддерева (регрессия —
 * баг «дерево показывается от текущего каталога, а не от корневого»).
 *
 * Дети загружаются **лениво** при первом разворачивании узла через инъекцию
 * `loadChildren` (обычно привязана к источнику панели). Работает и для local,
 * и для remote (SFTP) — без рекурсивного обхода: каждый разворот грузит ровно
 * один уровень.
 *
 * Цепочка предков ТЕКУЩЕЙ директории панели (`currentPath`) авторазворачивается
 * при каждой навигации панели, чтобы дерево всегда показывало путь до текущей
 * директории. В отличие от полного сброса состояния (который происходит
 * только при смене корня ФС/источника — переход на другой диск или хост),
 * обычная навигация НЕ схлопывает уже развёрнутые ветви — дерево остаётся
 * персистентным, как в проводниках ОС. Узел самой текущей директории
 * «подсевается» напрямую из уже загруженного панелью листинга
 * (`currentEntries`) — без повторного похода за тем же листингом через
 * `loadChildren`.
 *
 * `enabled` (обычно `viewMode === "tree"`) гейтит все сетевые загрузки
 * (корень + авторазворачивание цепочки предков) — хук вызывается на каждом
 * рендере панели независимо от текущего режима отображения (правила хуков),
 * но без надобности не должен делать запросы к ФС/SFTP, когда дерево не
 * видно пользователю.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { FileEntry } from "@/types/sftp";
import type { PanelSource } from "@/types/panel";
import { ancestorChain, pathRoot } from "@/lib/fsPath";
import type { FsError } from "@/types/fsError";
import { toFsError } from "@/types/fsError";

/** Загрузчик детей директории по абсолютному пути (привязан к источнику). */
export type LoadChildren = (path: string) => Promise<FileEntry[]>;

/** Состояние загрузки детей одного узла дерева. */
export interface TreeNodeState {
  readonly loading: boolean;
  /**
   * Ошибка загрузки детей узла или `null`. Хранится как {@link FsError}
   * (а не строка), чтобы рендер узла показал переводимое сообщение по коду
   * («Нет доступа»), а не технический дамп `io::Error` в локали ОС — см.
   * `lib/fsErrorText`.
   */
  readonly error: FsError | null;
  /** Загруженные дети (или `null`, пока не загружены). */
  readonly children: readonly FileEntry[] | null;
}

/** Публичное API дерева. */
export interface FileTreeController {
  /** Абсолютный путь корня дерева ФС источника (см. {@link pathRoot}). */
  readonly rootPath: string;
  /** Развёрнут ли узел с данным абсолютным путём. */
  isExpanded: (path: string) => boolean;
  /** Состояние загрузки/детей узла (или `undefined`, если ещё не трогали). */
  nodeState: (path: string) => TreeNodeState | undefined;
  /**
   * Разворачивает/сворачивает узел `path`. При первом разворачивании грузит
   * детей через `loadChildren` (лениво). Повторное разворачивание не
   * перезагружает уже загруженных детей.
   */
  toggle: (path: string) => void;
}

export function useFileTree(
  source: PanelSource,
  currentPath: string,
  loadChildren: LoadChildren,
  currentEntries: readonly FileEntry[],
  enabled: boolean,
): FileTreeController {
  const rootPath = pathRoot(currentPath);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [nodes, setNodes] = useState<ReadonlyMap<string, TreeNodeState>>(new Map());

  // Актуальный loadChildren через ref: смена ссылки-загрузчика (напр. при
  // ре-рендере родителя) не должна инвалидировать колбэки дерева.
  const loadRef = useRef(loadChildren);
  useEffect(() => {
    loadRef.current = loadChildren;
  }, [loadChildren]);

  // Актуальный набор узлов через ref — читаем без включения `nodes` в
  // зависимости эффектов/колбэков (иначе они менял бы ссылку на каждый ответ
  // загрузки).
  const nodesRef = useRef(nodes);
  useEffect(() => {
    nodesRef.current = nodes;
  }, [nodes]);

  // Полный сброс дерева — только при смене источника или корня ФС (переход на
  // другой диск/хост): обычная навигация внутри того же корня НЕ должна
  // схлопывать уже развёрнутые ветви (см. документацию модуля).
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    setExpanded(new Set());
    setNodes(new Map());
  }, [source, rootPath]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const loadNode = useCallback((path: string) => {
    setNodes((cur) => {
      const next = new Map(cur);
      next.set(path, { loading: true, error: null, children: cur.get(path)?.children ?? null });
      return next;
    });
    void loadRef.current(path).then(
      (children) => {
        setNodes((cur) => {
          const next = new Map(cur);
          next.set(path, { loading: false, error: null, children });
          return next;
        });
      },
      (e: unknown) => {
        setNodes((cur) => {
          const next = new Map(cur);
          next.set(path, {
            loading: false,
            error: toFsError(e),
            children: null,
          });
          return next;
        });
      },
    );
  }, []);

  // Авторазворачивание цепочки предков текущей директории панели + подсев её
  // собственного узла напрямую из уже загруженного листинга (`currentEntries`,
  // без похода через `loadChildren` за тем же самым листингом). Срабатывает
  // при каждой навигации панели (смена `currentPath`) и при обновлении
  // листинга той же директории (F2/reload — новая ссылка `currentEntries`).
  // Промежуточные узлы (сам корень и предки между корнем и текущей
  // директорией) догружаются лениво, если ещё не были развёрнуты/загружены
  // раньше (напр. пользователь уже разворачивал их вручную).
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    // Дерево не отображается (панель в другом viewMode) — не выполняем
    // сетевые загрузки вхолостую (лишний трафик к SFTP/ФС для невидимого
    // UI). Как только пользователь переключится на `tree`, эффект сработает
    // заново (зависимость `enabled`) и подтянет актуальное состояние.
    if (!enabled) {
      return;
    }
    const chain = ancestorChain(currentPath);
    const leaf = chain.at(-1) ?? rootPath;
    setNodes((cur) => {
      const next = new Map(cur);
      next.set(leaf, { loading: false, error: null, children: currentEntries });
      return next;
    });
    if (chain.length > 0) {
      setExpanded((cur) => {
        let changed = false;
        const next = new Set(cur);
        for (const p of chain) {
          if (!next.has(p)) {
            next.add(p);
            changed = true;
          }
        }
        return changed ? next : cur;
      });
    }
    // Промежуточные уровни: сам корень (если он не совпал с уже подсеянным
    // leaf — случай currentPath === rootPath) + все предки, кроме самой
    // текущей директории (её узел уже подсеян выше напрямую).
    const intermediateAncestors = chain.slice(0, -1);
    const toEnsure = leaf === rootPath ? intermediateAncestors : [rootPath, ...intermediateAncestors];
    for (const p of toEnsure) {
      const state = nodesRef.current.get(p);
      if (state === undefined || (state.children === null && !state.loading)) {
        loadNode(p);
      }
    }
  }, [currentPath, currentEntries, rootPath, loadNode, enabled]);
  /* eslint-enable react-hooks/set-state-in-effect */

  // Актуальный набор развёрнутых узлов через ref — читаем в toggle без
  // включения `expanded` в зависимости колбэка (стабильная ссылка).
  const expandedRef = useRef(expanded);
  useEffect(() => {
    expandedRef.current = expanded;
  }, [expanded]);

  const toggle = useCallback(
    (path: string) => {
      const wasExpanded = expandedRef.current.has(path);
      setExpanded((cur) => {
        const next = new Set(cur);
        if (wasExpanded) {
          next.delete(path);
        } else {
          next.add(path);
        }
        return next;
      });
      // Сворачивание не грузит и не сбрасывает детей. Разворачивание грузит
      // детей лениво, если ещё не загружены и не грузятся. Загрузка — вне
      // updater-а setExpanded (не вложенные setState).
      if (!wasExpanded) {
        const state = nodesRef.current.get(path);
        if (state === undefined || (state.children === null && !state.loading)) {
          loadNode(path);
        }
      }
    },
    [loadNode],
  );

  const isExpanded = useCallback((path: string) => expanded.has(path), [expanded]);
  const nodeState = useCallback((path: string) => nodes.get(path), [nodes]);

  return { rootPath, isExpanded, nodeState, toggle };
}
