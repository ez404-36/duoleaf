import type { JSX } from "react";
import { useCallback, useEffect, useState } from "react";
import type { FileEntry } from "@/types/sftp";
import type { PanelSource } from "@/types/panel";
import { LOCAL_SOURCE } from "@/types/panel";
import type { ViewContent } from "@/types/fsView";
import type { AttrChange } from "@/types/attrs";
import type { PanelId } from "@/types/panel";
import type { LoadDir } from "@/hooks/usePanel";
import { usePanel } from "@/hooks/usePanel";
import { actionForEvent, requiresTarget } from "@/lib/panelShortcuts";
import { joinPath, parentPath } from "@/lib/fsPath";
import { targetOf } from "@/types/bookmarks";
import type { Bookmark } from "@/types/bookmarks";
import type { SearchHit } from "@/types/search";
import type { ArchiveSource } from "@/services/archive";
import { FilePanel } from "./FilePanel";
import { FileViewer } from "./FileViewer";
import { PropertiesDialog } from "./PropertiesDialog";
import { BookmarksBar } from "./BookmarksBar";
import { SearchDialog } from "./SearchDialog";
import { ArchiveDialog } from "./ArchiveDialog";
import type { ArchiveMode } from "./ArchiveDialog";
import styles from "./DualPanelManager.module.css";

/** Инъекция зависимостей менеджера (для тестируемости без Tauri). */
export interface DualPanelDeps {
  readonly loadDir: LoadDir;
  readonly viewFile: (source: PanelSource, path: string) => Promise<ViewContent>;
  readonly makeDir: (source: PanelSource, path: string) => Promise<void>;
  readonly deletePath: (source: PanelSource, path: string, isDir: boolean) => Promise<void>;
  readonly copyEntries: (
    from: PanelSource,
    to: PanelSource,
    fromDir: string,
    toDir: string,
    entries: readonly FileEntry[],
    move: boolean,
  ) => Promise<void>;
  /** Применяет изменение атрибутов записи. */
  readonly setAttrs: (source: PanelSource, path: string, change: AttrChange) => Promise<void>;
  /** Читает цель симлинка. */
  readonly readLink: (source: PanelSource, path: string) => Promise<string>;
  /** Запрос имени у пользователя (кастомный prompt-провайдер). */
  readonly promptName: (title: string) => Promise<string | null>;
  /** Подтверждение действия (кастомный confirm-провайдер). */
  readonly confirm: (message: string) => Promise<boolean>;
}

export interface DualPanelManagerProps {
  readonly deps: DualPanelDeps;
  readonly leftSource?: PanelSource;
  readonly rightSource?: PanelSource;
  readonly initialPath: string;
  /** Репортер ошибок операций (обычно toast). Ошибки не роняют UI. */
  readonly onError?: (message: string) => void;
}

interface ViewerState {
  readonly name: string;
  readonly content: ViewContent | null;
  readonly error: string | null;
}

interface PropsState {
  readonly entry: FileEntry;
  readonly path: string;
  readonly source: PanelSource;
  readonly symlinkTarget: string | null;
}

export function DualPanelManager({
  deps,
  leftSource = LOCAL_SOURCE,
  rightSource = LOCAL_SOURCE,
  initialPath,
  onError,
}: DualPanelManagerProps): JSX.Element {
  const left = usePanel(leftSource, initialPath, deps.loadDir);
  const right = usePanel(rightSource, initialPath, deps.loadDir);
  const [activeId, setActiveId] = useState<PanelId>("left");
  const [viewer, setViewer] = useState<ViewerState | null>(null);
  const [propsState, setPropsState] = useState<PropsState | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [archiveMode, setArchiveMode] = useState<ArchiveMode | null>(null);

  const activePanel = activeId === "left" ? left : right;
  const otherPanel = activeId === "left" ? right : left;

  const openViewer = useCallback(
    async (entry: FileEntry) => {
      if (entry.kind === "directory") {
        return;
      }
      setViewer({ name: entry.name, content: null, error: null });
      try {
        const content = await deps.viewFile(
          activePanel.source,
          joinPath(activePanel.path, entry.name),
        );
        setViewer({ name: entry.name, content, error: null });
      } catch (e) {
        setViewer({
          name: entry.name,
          content: null,
          error: e instanceof Error ? e.message : String(e),
        });
      }
    },
    [deps, activePanel],
  );

  const targetsOf = useCallback((): FileEntry[] => {
    const selected = activePanel.selectedEntries();
    if (selected.length > 0) {
      return selected;
    }
    const cursor = activePanel.entries.find((e) => e.name === activePanel.cursor);
    return cursor ? [cursor] : [];
  }, [activePanel]);

  // Сообщает об ошибке операции через onError (обычно toast). Ошибки операций
  // не должны ронять UI — перехватываются и репортятся единообразно.
  const reportError = useCallback(
    (e: unknown) => {
      onError?.(e instanceof Error ? e.message : String(e));
    },
    [onError],
  );

  const runCopyOrMove = useCallback(
    async (move: boolean) => {
      const entries = targetsOf();
      if (entries.length === 0) {
        return;
      }
      try {
        await deps.copyEntries(
          activePanel.source,
          otherPanel.source,
          activePanel.path,
          otherPanel.path,
          entries,
          move,
        );
        await otherPanel.reload();
        if (move) {
          await activePanel.reload();
        }
      } catch (e) {
        reportError(e);
      }
    },
    [deps, activePanel, otherPanel, targetsOf, reportError],
  );

  const runMkdir = useCallback(async () => {
    const name = await deps.promptName("Имя новой директории");
    if (name === null || name === "") {
      return;
    }
    try {
      await deps.makeDir(activePanel.source, joinPath(activePanel.path, name));
      await activePanel.reload();
    } catch (e) {
      reportError(e);
    }
  }, [deps, activePanel, reportError]);

  const runDelete = useCallback(async () => {
    const entries = targetsOf();
    if (entries.length === 0) {
      return;
    }
    const ok = await deps.confirm(`Удалить ${entries.length} объект(ов)?`);
    if (!ok) {
      return;
    }
    try {
      for (const entry of entries) {
        await deps.deletePath(
          activePanel.source,
          joinPath(activePanel.path, entry.name),
          entry.kind === "directory",
        );
      }
      await activePanel.reload();
    } catch (e) {
      reportError(e);
    }
  }, [deps, activePanel, targetsOf, reportError]);

  const runView = useCallback(async () => {
    const entries = targetsOf();
    const file = entries.find((e) => e.kind !== "directory");
    if (file) {
      await openViewer(file);
    }
  }, [targetsOf, openViewer]);

  const sameSource = useCallback(
    (bookmark: Bookmark): boolean => {
      const src = activePanel.source;
      if (bookmark.kind === "local") {
        return src.kind === "local";
      }
      return src.kind === "remote" && src.alias === bookmark.alias;
    },
    [activePanel],
  );

  const openBookmark = useCallback(
    (bookmark: Bookmark): void => {
      // Навигация в пределах текущего источника активной панели. Смена
      // источника панели (local↔remote) — отдельная фича вне Фазы 5.
      if (sameSource(bookmark)) {
        void activePanel.navigateTo(bookmark.path);
      }
    },
    [activePanel, sameSource],
  );

  const openSearchHit = useCallback(
    (hit: SearchHit): void => {
      // Переходим в директорию найденной записи (родитель для файла, сам путь
      // для директории), затем закрываем диалог.
      const dir = hit.isDir ? hit.path : parentPath(hit.path);
      void activePanel.navigateTo(dir);
      setSearchOpen(false);
    },
    [activePanel],
  );

  const runArchive = useCallback(() => {
    const entries = targetsOf();
    if (entries.length === 0) {
      return;
    }
    const sources: ArchiveSource[] = entries.map((e) => ({
      name: e.name,
      path: joinPath(activePanel.path, e.name),
    }));
    setArchiveMode({ kind: "create", sources });
  }, [targetsOf, activePanel]);

  const runExtract = useCallback(() => {
    const entries = targetsOf();
    const archive = entries.find((e) => e.kind !== "directory");
    if (!archive) {
      return;
    }
    setArchiveMode({
      kind: "extract",
      archivePath: joinPath(activePanel.path, archive.name),
      archiveName: archive.name,
    });
  }, [targetsOf, activePanel]);

  const runProperties = useCallback(async () => {
    const entries = targetsOf();
    const entry = entries[0];
    if (!entry) {
      return;
    }
    const path = joinPath(activePanel.path, entry.name);
    let symlinkTarget: string | null = null;
    if (entry.kind === "symlink") {
      symlinkTarget = await deps.readLink(activePanel.source, path).catch(() => null);
    }
    setPropsState({ entry, path, source: activePanel.source, symlinkTarget });
  }, [targetsOf, activePanel, deps]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (viewer !== null || propsState !== null || searchOpen || archiveMode !== null) {
        return; // модалы перехватывают свои клавиши
      }
      const action = actionForEvent(e.key, e.altKey);
      if (action === null) {
        return;
      }
      if (requiresTarget(action) && targetsOf().length === 0) {
        return;
      }
      e.preventDefault();
      switch (action) {
        case "view":
          void runView();
          break;
        case "copy":
          void runCopyOrMove(false);
          break;
        case "move":
          void runCopyOrMove(true);
          break;
        case "mkdir":
          void runMkdir();
          break;
        case "delete":
          void runDelete();
          break;
        case "up":
          void activePanel.navigateUp();
          break;
        case "refresh":
          void activePanel.reload();
          break;
        case "properties":
          void runProperties();
          break;
        case "search":
          setSearchOpen(true);
          break;
        case "archive":
          runArchive();
          break;
        case "extract":
          runExtract();
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    viewer,
    propsState,
    searchOpen,
    archiveMode,
    targetsOf,
    runView,
    runCopyOrMove,
    runMkdir,
    runDelete,
    runProperties,
    runArchive,
    runExtract,
    activePanel,
  ]);

  return (
    <div className={styles.manager} data-testid="dual-panel">
      <div className={styles.bookmarks}>
        <BookmarksBar
          currentTarget={targetOf(activePanel.source, activePanel.path)}
          onOpen={openBookmark}
        />
      </div>
      <FilePanel
        panel={left}
        active={activeId === "left"}
        onActivate={() => setActiveId("left")}
        onOpenFile={(entry) => void openViewer(entry)}
      />
      <FilePanel
        panel={right}
        active={activeId === "right"}
        onActivate={() => setActiveId("right")}
        onOpenFile={(entry) => void openViewer(entry)}
      />
      {viewer !== null && (
        <FileViewer
          name={viewer.name}
          content={viewer.content}
          error={viewer.error}
          onClose={() => setViewer(null)}
        />
      )}
      {propsState !== null && (
        <PropertiesDialog
          entry={propsState.entry}
          path={propsState.path}
          symlinkTarget={propsState.symlinkTarget}
          onApply={async (change) => {
            await deps.setAttrs(propsState.source, propsState.path, change);
            await activePanel.reload();
          }}
          onClose={() => setPropsState(null)}
        />
      )}
      {searchOpen && (
        <SearchDialog
          source={activePanel.source}
          root={activePanel.path}
          onOpenHit={openSearchHit}
          onClose={() => setSearchOpen(false)}
        />
      )}
      {archiveMode !== null && (
        <ArchiveDialog
          source={activePanel.source}
          dir={activePanel.path}
          mode={archiveMode}
          onDone={() => void activePanel.reload()}
          onClose={() => setArchiveMode(null)}
        />
      )}
    </div>
  );
}
