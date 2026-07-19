/**
 * Хук состояния разворачиваемого дерева директорий (режим отображения `tree`).
 *
 * Дети загружаются **лениво** при первом разворачивании узла через инъекцию
 * `loadChildren` (обычно привязана к источнику панели). Работает и для local,
 * и для remote (SFTP) — без рекурсивного обхода: каждый разворот грузит ровно
 * один уровень. Состояние (развёрнутые узлы, дети, загрузка/ошибка на узел)
 * сбрасывается при смене корневого пути или источника.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { FileEntry } from "@/types/sftp";
import type { PanelSource } from "@/types/panel";

/** Загрузчик детей директории по абсолютному пути (привязан к источнику). */
export type LoadChildren = (path: string) => Promise<FileEntry[]>;

/** Состояние загрузки детей одного узла дерева. */
export interface TreeNodeState {
  readonly loading: boolean;
  readonly error: string | null;
  /** Загруженные дети (или `null`, пока не загружены). */
  readonly children: readonly FileEntry[] | null;
}

/** Публичное API дерева. */
export interface FileTreeController {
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
  rootPath: string,
  loadChildren: LoadChildren,
): FileTreeController {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [nodes, setNodes] = useState<ReadonlyMap<string, TreeNodeState>>(new Map());

  // Актуальный loadChildren через ref: смена ссылки-загрузчика (напр. при
  // ре-рендере родителя) не должна инвалидировать колбэки дерева.
  const loadRef = useRef(loadChildren);
  useEffect(() => {
    loadRef.current = loadChildren;
  }, [loadChildren]);

  // Актуальный набор узлов через ref — читаем в toggle без включения `nodes`
  // в зависимости (иначе toggle менял бы ссылку на каждый ответ загрузки).
  const nodesRef = useRef(nodes);
  useEffect(() => {
    nodesRef.current = nodes;
  }, [nodes]);

  // Сброс дерева при смене корня/источника — новый контекст навигации.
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
            error: e instanceof Error ? e.message : String(e),
            children: null,
          });
          return next;
        });
      },
    );
  }, []);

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

  return { isExpanded, nodeState, toggle };
}
