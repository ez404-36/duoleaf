import type { JSX } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FileEntry } from "@/types/sftp";
import type { PanelSource } from "@/types/panel";
import { LOCAL_SOURCE } from "@/types/panel";
import type { ViewContent } from "@/types/fsView";
import type { AttrChange } from "@/types/attrs";
import type { PanelId } from "@/types/panel";
import type { LoadDir, PanelController } from "@/hooks/usePanel";
import { usePanel } from "@/hooks/usePanel";
import { usePanelTabs } from "@/hooks/usePanelTabs";
import { actionForEvent, isEditableTarget, requiresTarget } from "@/lib/panelShortcuts";
import { joinPath, parentPath } from "@/lib/fsPath";
import type { DragPayload } from "@/lib/dragPayload";
import { isSameLocation } from "@/lib/dragPayload";
import { useSettings } from "@/settings/useSettings";
import type { SearchHit } from "@/types/search";
import type { ArchiveSource } from "@/services/archive";
import type { DiskUsage, MountPoint } from "@/services/fs";
import type { ConnectResult } from "@/services/sshInventory";
import type { HostKeyDecision } from "@/types/hostKey";
import { FilePanel } from "./FilePanel";
import { FileViewer } from "./FileViewer";
import { PropertiesDialog } from "./PropertiesDialog";
import { SearchDialog } from "./SearchDialog";
import { ArchiveDialog } from "./ArchiveDialog";
import type { ArchiveMode } from "./ArchiveDialog";
import { PromptDialog } from "./PromptDialog";
import { ConfirmDialog } from "./ConfirmDialog";
import { HostKeyPrompt } from "./HostKeyPrompt";
import { PasswordPrompt } from "./PasswordPrompt";
import { FunctionKeyBar } from "./FunctionKeyBar";
import type { FunctionKeyActions } from "./FunctionKeyBar";
import { PanelTabsBar } from "./PanelTabsBar";
import { HostSelector } from "./HostSelector";
import { ViewModeToolbar } from "./ViewModeToolbar";
import { StatusBar } from "./StatusBar";
import { computePanelStats } from "@/lib/panelStats";
import type { PanelActions } from "./PanelActionsBar";
import type { ContextMenuItem } from "./ContextMenu";
import styles from "./DualPanelManager.module.css";

/** Ожидающий ответа prompt-запрос (Promise-мост к {@link PromptDialog}). */
interface PendingPrompt {
  readonly title: string;
  readonly initialValue?: string;
  readonly confirmLabel?: string;
  readonly resolve: (value: string | null) => void;
}

/** Ожидающий ответа confirm-запрос (Promise-мост к {@link ConfirmDialog}). */
interface PendingConfirm {
  readonly message: string;
  readonly resolve: (ok: boolean) => void;
}

/** Инъекция зависимостей менеджера (для тестируемости без Tauri). */
export interface DualPanelDeps {
  readonly loadDir: LoadDir;
  readonly viewFile: (source: PanelSource, path: string) => Promise<ViewContent>;
  readonly makeDir: (source: PanelSource, path: string) => Promise<void>;
  readonly deletePath: (source: PanelSource, path: string, isDir: boolean) => Promise<void>;
  /**
   * Перемещает запись в системную корзину (только local — SFTP не имеет
   * корзины). Для remote-источника реализация должна отклонять промис с
   * понятным сообщением (см. `defaultPanelDeps.ts`).
   */
  readonly trashPath: (source: PanelSource, path: string) => Promise<void>;
  /** Переименовывает запись (from → to, оба абсолютные пути). */
  readonly renamePath: (source: PanelSource, from: string, to: string) => Promise<void>;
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
  /**
   * Запрос имени у пользователя. Необязателен: если не задан, менеджер
   * использует встроенный кастомный {@link PromptDialog} (Promise-мост).
   * Оставлен в интерфейсе для DI-тестов, которым удобнее подменить провайдер.
   */
  readonly promptName?: (title: string) => Promise<string | null>;
  /**
   * Подтверждение действия. Необязателен: по умолчанию встроенный
   * {@link ConfirmDialog}. См. {@link promptName}.
   */
  readonly confirm?: (message: string) => Promise<boolean>;
  /**
   * Считает количество записей директории (для колонки «Размер» директорий
   * в {@link FilePanel}). Необязателен: если не задан, директории показывают
   * `<DIR>` как раньше. Вызывается лениво, точечно на видимую директорию.
   */
   readonly countEntries?: (source: PanelSource, path: string) => Promise<number>;
  /**
   * Свободное/общее место ФС источника (показатель в шапке {@link FilePanel}).
   * Необязателен: если не задан, показатель не отображается. Возвращает `null`,
   * когда статистика недоступна (Windows-ФС / сервер без `statvfs@openssh.com`)
   * — тогда показатель тоже скрыт. Вызывается лениво при смене пути/источника.
   */
  readonly diskUsage?: (source: PanelSource, path: string) => Promise<DiskUsage | null>;
  /**
   * Перечисляет диски/точки монтирования локальной ФС для селектора дисков
   * ({@link DiskSelector}) над путём {@link FilePanel}. Необязателен: если не
   * задан, селектор дисков не отображается. Не зависит от источника панели —
   * селектор рендерится только для local-панелей.
   */
  readonly listDisks?: () => Promise<MountPoint[]>;
  /**
   * Подключается (или переиспользует сессию) к SSH-хосту `alias` для смены
   * источника панели через {@link HostSelector}. Двухфазный TOFU-флоу:
   * `trustUnknown=false` сначала; если host-key требует подтверждения,
   * возвращается `connected: false` + решение — менеджер покажет
   * {@link HostKeyPrompt} и, при согласии пользователя, повторит вызов с
   * `trustUnknown=true`. Необязателен: если не задан, переключение на
   * remote-источник происходит немедленно без подключения/TOFU (полезно для
   * DI-тестов, которым не важен реальный коннект).
   */
  readonly connect?: (alias: string, trustUnknown: boolean) => Promise<ConnectResult>;
  /**
   * Сохраняет пароль хоста `alias` в системном keychain. Вызывается перед
   * повторным `connect`, когда предыдущая попытка вернула
   * `needsPassword: true` (см. {@link PasswordPrompt}). Необязателен: без
   * `connect` (DI-тесты без реального подключения) не используется.
   */
  readonly setPassword?: (alias: string, password: string) => Promise<void>;
  /**
   * Домашняя директория remote-пользователя на хосте `alias` — используется
   * как стартовый путь панели при переключении на этот источник (иначе
   * панель осталась бы на пути, который был у неё до переключения — обычно
   * локальный домашний каталог, которого не существует на сервере). Требует
   * уже открытой сессии (вызывается сразу после успешного `connect`).
   * Необязателен: без него панель после переключения на remote остаётся на
   * прежнем пути (текущее поведение для DI-тестов без реального backend).
   */
  readonly remoteHomeDir?: (alias: string) => Promise<string>;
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
  leftSource: initialLeftSource = LOCAL_SOURCE,
  rightSource: initialRightSource = LOCAL_SOURCE,
  initialPath,
  onError,
}: DualPanelManagerProps): JSX.Element {
  // Источник панели — изменяемое состояние (не фиксированный проп), чтобы
  // HostSelector мог переключать панель между local и SSH-хостами в рантайме.
  // usePanel сам перезагружает листинг при смене source (эффект внутри хука).
  const [leftSource, setLeftSource] = useState<PanelSource>(initialLeftSource);
  const [rightSource, setRightSource] = useState<PanelSource>(initialRightSource);
  // Целевой путь после смены источника для конкретной стороны (переключение
  // вкладки с другим источником — см. usePanelTabs/changeSourceToPath). Ref, а
  // не state: значение потребляется один раз в resolveInitialPath на следующей
  // загрузке источника и не должно вызывать ре-рендер. `null` — использовать
  // обычный стартовый путь (home).
  const pendingPathRef = useRef<{ left: string | null; right: string | null }>({
    left: null,
    right: null,
  });
  // Стартовый путь для нового source панели: для local — фиксированный
  // `initialPath` (домашняя директория текущего ОС-пользователя, вычисленная
  // один раз в AppShell); для remote — домашняя директория пользователя на
  // сервере (`deps.remoteHomeDir`), т.к. `initialPath` почти наверняка не
  // существует на удалённой машине. Без `deps.remoteHomeDir` (DI-тесты) —
  // фолбэк на `initialPath`, как раньше. Если для стороны задан pending-путь
  // (переключение вкладки на другой источник), он имеет приоритет над home.
  const resolveInitialPathFor = useCallback(
    (side: PanelId) =>
      (source: PanelSource): Promise<string> => {
        const pending = pendingPathRef.current[side];
        if (pending !== null) {
          pendingPathRef.current[side] = null;
          return Promise.resolve(pending);
        }
        if (source.kind === "local" || deps.remoteHomeDir === undefined) {
          return Promise.resolve(initialPath);
        }
        return deps.remoteHomeDir(source.alias);
      },
    [deps, initialPath],
  );
  const resolveLeftPath = useMemo(() => resolveInitialPathFor("left"), [resolveInitialPathFor]);
  const resolveRightPath = useMemo(() => resolveInitialPathFor("right"), [resolveInitialPathFor]);
  const left = usePanel(leftSource, initialPath, deps.loadDir, resolveLeftPath);
  const right = usePanel(rightSource, initialPath, deps.loadDir, resolveRightPath);
  const [activeId, setActiveId] = useState<PanelId>("left");
  const [viewer, setViewer] = useState<ViewerState | null>(null);
  const [propsState, setPropsState] = useState<PropsState | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [archiveMode, setArchiveMode] = useState<ArchiveMode | null>(null);
  const [pendingPrompt, setPendingPrompt] = useState<PendingPrompt | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  // Ожидающий подтверждения TOFU-запрос (host-key unknown/changed) для смены
  // источника панели `pendingSide` на `alias`.
  const [pendingHostKey, setPendingHostKey] = useState<{
    readonly side: PanelId;
    readonly alias: string;
    readonly decision: HostKeyDecision;
  } | null>(null);
  // Ожидающий ввода пароля запрос (agent/ключ не сработали) для смены
  // источника панели `side` на `alias`. `busy`/`error` — состояние текущей
  // попытки подключения с введённым паролем (см. submitPendingPassword).
  const [pendingPassword, setPendingPassword] = useState<{
    readonly side: PanelId;
    readonly alias: string;
    readonly busy: boolean;
    readonly error: string | null;
  } | null>(null);

  const { t } = useSettings();
  const activePanel = activeId === "left" ? left : right;

  // Встроенные prompt/confirm через Promise-мост к кастомным диалогам. Если
  // `deps` предоставляет свои реализации (DI-тесты) — используем их; иначе
  // показываем PromptDialog/ConfirmDialog. Нативные window.* не используются.
  const uiPromptRich = useCallback(
    (
      title: string,
      opts?: { initialValue?: string; confirmLabel?: string },
    ): Promise<string | null> => {
      return new Promise((resolve) => {
        setPendingPrompt({
          title,
          ...(opts?.initialValue !== undefined ? { initialValue: opts.initialValue } : {}),
          ...(opts?.confirmLabel !== undefined ? { confirmLabel: opts.confirmLabel } : {}),
          resolve,
        });
      });
    },
    [],
  );
  const uiPrompt = useCallback(
    (title: string): Promise<string | null> => uiPromptRich(title),
    [uiPromptRich],
  );

  const uiConfirm = useCallback((message: string): Promise<boolean> => {
    return new Promise((resolve) => {
      setPendingConfirm({ message, resolve });
    });
  }, []);

  const promptName = deps.promptName ?? uiPrompt;
  const confirm = deps.confirm ?? uiConfirm;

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

  // Цель операции для конкретной панели: выделенные записи, иначе запись под
  // курсором. Параметризовано панелью (кнопки левой/правой независимы).
  const targetsOfPanel = useCallback((panel: PanelController): FileEntry[] => {
    const selected = panel.selectedEntries();
    if (selected.length > 0) {
      return selected;
    }
    const cursor = panel.entries.find((e) => e.name === panel.cursor);
    return cursor ? [cursor] : [];
  }, []);

  // Цель активной панели (для клавиатурных шорткатов).
  const targetsOf = useCallback(
    (): FileEntry[] => targetsOfPanel(activePanel),
    [targetsOfPanel, activePanel],
  );

  const panelOf = useCallback(
    (id: PanelId): PanelController => (id === "left" ? left : right),
    [left, right],
  );
  const otherOf = useCallback(
    (id: PanelId): PanelController => (id === "left" ? right : left),
    [left, right],
  );

  // Сообщает об ошибке операции через onError (обычно toast). Ошибки операций
  // не должны ронять UI — перехватываются и репортятся единообразно.
  const reportError = useCallback(
    (e: unknown) => {
      onError?.(e instanceof Error ? e.message : String(e));
    },
    [onError],
  );

  const setSourceOf = useCallback((id: PanelId, source: PanelSource): void => {
    if (id === "left") {
      setLeftSource(source);
    } else {
      setRightSource(source);
    }
  }, []);

  // Смена источника панели `side` с переходом на конкретный `path` после
  // перезагрузки листинга (для восстановления вкладки с другим источником, см.
  // usePanelTabs). Кладём целевой путь в pending-ref (его прочитает
  // resolveInitialPath при следующей загрузке источника) и меняем source —
  // usePanel сам перезагрузит листинг уже на нужном пути, а не на home.
  const changeSourceToPathFor = useCallback(
    (side: PanelId) =>
      (source: PanelSource, path: string): void => {
        pendingPathRef.current[side] = path;
        setSourceOf(side, source);
      },
    [setSourceOf],
  );
  const changeLeftSourceToPath = useMemo(
    () => changeSourceToPathFor("left"),
    [changeSourceToPathFor],
  );
  const changeRightSourceToPath = useMemo(
    () => changeSourceToPathFor("right"),
    [changeSourceToPathFor],
  );

  // Вкладки директорий (folder tabs) — по одной панели вкладок на сторону.
  // «Живой» usePanel отражает активную вкладку; usePanelTabs хранит снимки
  // остальных и приводит живую панель к выбранной вкладке (F1).
  const leftTabs = usePanelTabs(left, leftSource, changeLeftSourceToPath);
  const rightTabs = usePanelTabs(right, rightSource, changeRightSourceToPath);
  const tabsOf = useCallback(
    (id: PanelId) => (id === "left" ? leftTabs : rightTabs),
    [leftTabs, rightTabs],
  );

  // Смена источника панели `side` через HostSelector. Local — переключаем
  // немедленно (не требует подключения). Remote — двухфазный TOFU-флоу:
  // если deps.connect не предоставлен (DI-тест), переключаем сразу без
  // подключения; иначе сначала пробуем с trustUnknown=false — если host-key
  // требует подтверждения, показываем HostKeyPrompt; если аутентификация не
  // удалась (agent/ключ не сработали), показываем PasswordPrompt — прежде чем
  // менять источник панели.
  const changeSource = useCallback(
    async (side: PanelId, source: PanelSource) => {
      if (source.kind === "local" || deps.connect === undefined) {
        setSourceOf(side, source);
        return;
      }
      try {
        const result = await deps.connect(source.alias, false);
        if (result.connected) {
          setSourceOf(side, source);
          return;
        }
        if (result.hostKeyDecision !== null) {
          setPendingHostKey({ side, alias: source.alias, decision: result.hostKeyDecision });
        } else if (result.needsPassword) {
          setPendingPassword({ side, alias: source.alias, busy: false, error: null });
        }
      } catch (e) {
        reportError(e);
      }
    },
    [deps, setSourceOf, reportError],
  );

  // Пользователь подтвердил TOFU-запрос (unknown/changed) — повторяем
  // подключение с trustUnknown=true (принимает и сохраняет ключ в
  // known_hosts). При успехе переключаем источник панели; если host-key
  // принят, но аутентификация не удалась — показываем PasswordPrompt.
  const confirmPendingHostKey = useCallback(async () => {
    if (pendingHostKey === null || deps.connect === undefined) {
      setPendingHostKey(null);
      return;
    }
    const { side, alias } = pendingHostKey;
    setPendingHostKey(null);
    try {
      const result = await deps.connect(alias, true);
      if (result.connected) {
        setSourceOf(side, { kind: "remote", alias });
      } else if (result.needsPassword) {
        setPendingPassword({ side, alias, busy: false, error: null });
      }
    } catch (e) {
      reportError(e);
    }
  }, [pendingHostKey, deps, setSourceOf, reportError]);

  const rejectPendingHostKey = useCallback(() => {
    setPendingHostKey(null);
  }, []);

  // Пользователь ввёл пароль в PasswordPrompt: сохраняем его в keychain
  // (deps.setPassword), затем повторяем connect с trustUnknown=true (host-key
  // для этого alias уже был принят на предыдущем шаге — Password-метод
  // цепочки теперь найдёт сохранённый пароль). Неверный пароль — сервер
  // снова вернёт needsPassword: true, диалог остаётся открытым с ошибкой
  // (позволяя попробовать другой пароль), а не закрывается с toast.
  const submitPendingPassword = useCallback(
    async (password: string) => {
      if (pendingPassword === null || deps.connect === undefined) {
        setPendingPassword(null);
        return;
      }
      const { side, alias } = pendingPassword;
      setPendingPassword((cur) => (cur === null ? null : { ...cur, busy: true, error: null }));
      try {
        if (deps.setPassword !== undefined) {
          await deps.setPassword(alias, password);
        }
        const result = await deps.connect(alias, true);
        if (result.connected) {
          setSourceOf(side, { kind: "remote", alias });
          setPendingPassword(null);
          return;
        }
        if (result.needsPassword) {
          setPendingPassword({ side, alias, busy: false, error: t("passwordPrompt.authFailed") });
          return;
        }
        // host-key внезапно снова требует подтверждения (напр. сменился
        // между попытками) — переключаемся на TOFU-флоу вместо зависания.
        setPendingPassword(null);
        if (result.hostKeyDecision !== null) {
          setPendingHostKey({ side, alias, decision: result.hostKeyDecision });
        }
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        setPendingPassword({ side, alias, busy: false, error: message });
      }
    },
    [pendingPassword, deps, setSourceOf, t],
  );

  const cancelPendingPassword = useCallback(() => {
    setPendingPassword(null);
  }, []);

  // Копирование/перемещение из панели `fromId` в противоположную. Кнопки
  // тулбара задают направление явно; шорткаты — из активной панели.
  const copyOrMoveFrom = useCallback(
    async (fromId: PanelId, move: boolean) => {
      const from = panelOf(fromId);
      const to = otherOf(fromId);
      const entries = targetsOfPanel(from);
      if (entries.length === 0) {
        return;
      }
      try {
        await deps.copyEntries(from.source, to.source, from.path, to.path, entries, move);
        await to.reload();
        if (move) {
          await from.reload();
        }
      } catch (e) {
        reportError(e);
      }
    },
    [deps, panelOf, otherOf, targetsOfPanel, reportError],
  );

  const mkdirIn = useCallback(
    async (id: PanelId) => {
      const panel = panelOf(id);
      const name = await promptName(t("panel.mkdir.prompt"));
      if (name === null || name === "") {
        return;
      }
      try {
        await deps.makeDir(panel.source, joinPath(panel.path, name));
        await panel.reload();
      } catch (e) {
        reportError(e);
      }
    },
    [deps, panelOf, promptName, t, reportError],
  );

  const deleteIn = useCallback(
    async (id: PanelId) => {
      const panel = panelOf(id);
      const entries = targetsOfPanel(panel);
      if (entries.length === 0) {
        return;
      }
      const ok = await confirm(t("panel.delete.confirm", { count: entries.length }));
      if (!ok) {
        return;
      }
      try {
        for (const entry of entries) {
          await deps.deletePath(
            panel.source,
            joinPath(panel.path, entry.name),
            entry.kind === "directory",
          );
        }
        await panel.reload();
      } catch (e) {
        reportError(e);
      }
    },
    [deps, panelOf, targetsOfPanel, confirm, t, reportError],
  );

  // Перемещение в системную корзину (Delete / кнопка контекстного меню
  // «В корзину»). Как и delete — с подтверждением. На платформах/окружениях
  // без поддержки корзины ошибка репортится через onError (toast-warning), не
  // как краш — пользователь может воспользоваться безвозвратным удалением.
  const trashIn = useCallback(
    async (id: PanelId) => {
      const panel = panelOf(id);
      const entries = targetsOfPanel(panel);
      if (entries.length === 0) {
        return;
      }
      const ok = await confirm(t("panel.trash.confirm", { count: entries.length }));
      if (!ok) {
        return;
      }
      try {
        for (const entry of entries) {
          await deps.trashPath(panel.source, joinPath(panel.path, entry.name));
        }
        await panel.reload();
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        reportError(new Error(t("panel.trash.unsupported", { message })));
      }
    },
    [deps, panelOf, targetsOfPanel, confirm, t, reportError],
  );

  // Переименование записи по месту (Shift+F6 / кнопка). Берётся одна цель —
  // запись под курсором или первая выделенная. Диалог предзаполнен текущим
  // именем; пустое имя или имя без изменений — no-op.
  const renameIn = useCallback(
    async (id: PanelId) => {
      const panel = panelOf(id);
      const entry = targetsOfPanel(panel)[0];
      if (entry === undefined) {
        return;
      }
      const next = await uiPromptRich(t("rename.prompt", { name: entry.name }), {
        initialValue: entry.name,
        confirmLabel: t("dialog.rename"),
      });
      if (next === null || next === "" || next === entry.name) {
        return;
      }
      try {
        await deps.renamePath(
          panel.source,
          joinPath(panel.path, entry.name),
          joinPath(panel.path, next),
        );
        await panel.reload();
      } catch (e) {
        reportError(e);
      }
    },
    [deps, panelOf, targetsOfPanel, uiPromptRich, t, reportError],
  );

  // Обёртки «из активной панели» для клавиатурных шорткатов.
  const runCopyOrMove = useCallback(
    (move: boolean) => copyOrMoveFrom(activeId, move),
    [copyOrMoveFrom, activeId],
  );
  const runMkdir = useCallback(() => mkdirIn(activeId), [mkdirIn, activeId]);
  const runDelete = useCallback(() => deleteIn(activeId), [deleteIn, activeId]);
  const runTrash = useCallback(() => trashIn(activeId), [trashIn, activeId]);
  const runRename = useCallback(() => renameIn(activeId), [renameIn, activeId]);
  // Ctrl+A: выделяет все записи активной панели (шорткат ОС-проводников).
  const runSelectAll = useCallback(() => activePanel.selectAll(), [activePanel]);

  const runView = useCallback(async () => {
    const entries = targetsOf();
    const file = entries.find((e) => e.kind !== "directory");
    if (file) {
      await openViewer(file);
    }
  }, [targetsOf, openViewer]);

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

  // Открывает диалог свойств для конкретной записи конкретной панели —
  // используется и клавиатурным шорткатом (через `runProperties`, всегда
  // активная панель), и контекстным меню (панель/запись под курсором ПКМ,
  // не обязательно активная).
  const openPropertiesFor = useCallback(
    async (panel: PanelController, entry: FileEntry) => {
      const path = joinPath(panel.path, entry.name);
      let symlinkTarget: string | null = null;
      if (entry.kind === "symlink") {
        symlinkTarget = await deps.readLink(panel.source, path).catch(() => null);
      }
      setPropsState({ entry, path, source: panel.source, symlinkTarget });
    },
    [deps],
  );

  const runProperties = useCallback(async () => {
    const entries = targetsOf();
    const entry = entries[0];
    if (!entry) {
      return;
    }
    await openPropertiesFor(activePanel, entry);
  }, [targetsOf, activePanel, openPropertiesFor]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (
        viewer !== null ||
        propsState !== null ||
        searchOpen ||
        archiveMode !== null ||
        pendingPrompt !== null ||
        pendingConfirm !== null
      ) {
        return; // модалы перехватывают свои клавиши
      }
      if (isEditableTarget(e.target)) {
        return; // фокус в строке пути/поле ввода — не перехватываем шорткаты
      }
      // Навигация курсором стрелками (без Ctrl/Alt). Обычные стрелки двигают
      // курсор и заменяют выделение; Shift+стрелки расширяют выделение. Скролл
      // видимой области к позиции курсора делает сама панель (FilePanel).
      if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !e.altKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        activePanel.moveCursor(e.key === "ArrowDown" ? "down" : "up", e.shiftKey);
        return;
      }
      const action = actionForEvent(e.key, e.altKey, e.shiftKey, e.ctrlKey || e.metaKey);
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
        case "trash":
          void runTrash();
          break;
        case "rename":
          void runRename();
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
        case "selectAll":
          runSelectAll();
          break;
        case "filter":
          // Ctrl+F — фокус поля inline-фильтра активной панели (мост через
          // счётчик-сигнал requestFilterFocus, FilePanel реагирует эффектом).
          activePanel.requestFilterFocus();
          break;
        case "newTab":
          // Ctrl+T — новая вкладка активной панели (дубль текущего пути).
          tabsOf(activeId).newTab();
          break;
        case "closeTab":
          // Ctrl+W — закрыть активную вкладку. preventDefault выше не даёт
          // webview закрыть окно приложения. Последняя вкладка не закрывается.
          tabsOf(activeId).closeTab(tabsOf(activeId).activeTabId);
          break;
        case "nextTab":
          // Ctrl+Tab — следующая вкладка активной панели по кругу.
          tabsOf(activeId).nextTab();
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
    pendingPrompt,
    pendingConfirm,
    targetsOf,
    runView,
    runCopyOrMove,
    runMkdir,
    runDelete,
    runTrash,
    runRename,
    runProperties,
    runArchive,
    runExtract,
    runSelectAll,
    activePanel,
    tabsOf,
    activeId,
  ]);

  // Действия тулбара для панели `side`. Клик по кнопке делает панель активной
  // (консистентность с курсором/выделением), затем выполняет направленную
  // операцию. `hasTarget` — есть ли что копировать/перемещать/удалять в панели.
  const actionsFor = useCallback(
    (side: PanelId): PanelActions => {
      const panel = panelOf(side);
      return {
        onBack: () => {
          setActiveId(side);
          void panel.navigateBack();
        },
        onForward: () => {
          setActiveId(side);
          void panel.navigateForward();
        },
        canGoBack: panel.canGoBack,
        canGoForward: panel.canGoForward,
        onReload: () => {
          setActiveId(side);
          void panel.reload();
        },
        onMkdir: () => {
          setActiveId(side);
          void mkdirIn(side);
        },
        onCopy: () => {
          setActiveId(side);
          void copyOrMoveFrom(side, false);
        },
        onDelete: () => {
          setActiveId(side);
          void deleteIn(side);
        },
        onRename: () => {
          setActiveId(side);
          void renameIn(side);
        },
        hasTarget: targetsOfPanel(panel).length > 0,
      };
    },
    [mkdirIn, copyOrMoveFrom, deleteIn, renameIn, targetsOfPanel, panelOf],
  );

  const leftActions = actionsFor("left");
  const rightActions = actionsFor("right");

  // Действия строки функциональных клавиш (F-bar) — «из активной панели»,
  // переиспользуют те же run*, что и клавиатурные шорткаты (без дублирования
  // логики). hasTarget завязан на targetsOf() (активная панель).
  const functionKeyActions: FunctionKeyActions = {
    onView: () => void runView(),
    onCopy: () => void runCopyOrMove(false),
    onMove: () => void runCopyOrMove(true),
    onMkdir: () => void runMkdir(),
    onDelete: () => void runDelete(),
    hasTarget: targetsOf().length > 0,
  };

  // Сводка активной панели для статус-бара (в стиле Total Commander):
  // выделено/всего файлов и папок, размер выделенных/всех файлов. Чистое
  // вычисление из уже существующего состояния панели (computePanelStats).
  const activeStats = computePanelStats(activePanel.sortedEntries, activePanel.selected);

  // Обёртки countDir «из этой панели» — привязывают countEntries к source
  // конкретной панели. undefined, если deps не предоставляет countEntries
  // (тогда FilePanel не считает объекты, директории показывают <DIR>).
  const countDirFor = useCallback(
    (panel: PanelController): ((dir: string) => Promise<number>) | undefined => {
      const countEntries = deps.countEntries;
      if (countEntries === undefined) {
        return undefined;
      }
      return (dir: string) => countEntries(panel.source, dir);
    },
    [deps],
  );
  const leftCountDir = countDirFor(left);
  const rightCountDir = countDirFor(right);

  // Обёртки diskUsage «из этой панели» — привязывают загрузчик места к source
  // конкретной панели. undefined, если deps не предоставляет diskUsage (тогда
  // FilePanel не показывает индикатор свободного места).
  //
  // Ссылки МЕМОИЗИРУЮТСЯ по [deps.diskUsage, source]: без этого на каждый рендер
  // менеджера (в т.ч. при смене курсора/выделения) создавалась новая функция →
  // эффект useDiskUsage перезапускался, сбрасывал показатель в null и грузил
  // заново. Это давало мелькающий «артефакт» вверху панели (индикатор свободного
  // места исчезал и появлялся), из-за чего высота шапки на миг менялась и
  // казалось, что панель «прыгает».
  const leftDiskUsage = useMemo(() => {
    const diskUsage = deps.diskUsage;
    return diskUsage === undefined
      ? undefined
      : (dir: string) => diskUsage(leftSource, dir);
  }, [deps.diskUsage, leftSource]);
  const rightDiskUsage = useMemo(() => {
    const diskUsage = deps.diskUsage;
    return diskUsage === undefined
      ? undefined
      : (dir: string) => diskUsage(rightSource, dir);
  }, [deps.diskUsage, rightSource]);

  // Пункты контекстного меню (ПКМ) для записи панели `side`: Переименовать /
  // В корзину / Удалить безвозвратно / Свойства. Клик ПКМ уже выделил ровно
  // эту запись (см. `FilePanel.onRowContextMenu`), поэтому направленные
  // операции (renameIn/trashIn/deleteIn) сработают именно над ней.
  const contextMenuItemsFor = useCallback(
    (side: PanelId) =>
      (entry: FileEntry): ContextMenuItem[] => [
        {
          key: "rename",
          label: t("contextMenu.rename"),
          onSelect: () => void renameIn(side),
        },
        {
          key: "trash",
          label: t("contextMenu.trash"),
          onSelect: () => void trashIn(side),
        },
        {
          key: "delete",
          label: t("contextMenu.deletePermanently"),
          danger: true,
          onSelect: () => void deleteIn(side),
        },
        {
          key: "properties",
          label: t("contextMenu.properties"),
          onSelect: () => void openPropertiesFor(panelOf(side), entry),
        },
      ],
    [t, renameIn, trashIn, deleteIn, openPropertiesFor, panelOf],
  );

  // Приём drop в панель `targetId`: копирование перетащенных записей из
  // источника payload в `targetDir`. DnD — всегда copy (источник не трогаем).
  // Копирование в ту же директорию того же источника игнорируется.
  const dropInto = useCallback(
    (targetId: PanelId, targetDir: string, payload: DragPayload): void => {
      const to = panelOf(targetId);
      if (isSameLocation(payload, to.source, targetDir)) {
        return;
      }
      const entries: FileEntry[] = payload.entries.map((e) => ({
        name: e.name,
        kind: e.kind,
        size: null,
        uid: null,
        gid: null,
        permissions: null,
        atime: null,
        mtime: null,
        birthtime: null,
      }));
      void (async () => {
        try {
          await deps.copyEntries(payload.source, to.source, payload.dir, targetDir, entries, false);
          await to.reload();
        } catch (e) {
          reportError(e);
        }
      })();
    },
    [deps, panelOf, reportError],
  );

  return (
    <div className={styles.manager} data-testid="dual-panel">
      <div className={styles.viewModeBar}>
        <ViewModeToolbar />
      </div>
      <div className={styles.panelColumn}>
        <div className={styles.hostBar}>
          <HostSelector
            source={left.source}
            onSelect={(source) => void changeSource("left", source)}
          />
        </div>
        <PanelTabsBar
          tabs={leftTabs.tabs}
          activeTabId={leftTabs.activeTabId}
          onSelect={(id) => {
            setActiveId("left");
            leftTabs.selectTab(id);
          }}
          onClose={leftTabs.closeTab}
          onNew={() => {
            setActiveId("left");
            leftTabs.newTab();
          }}
          idSuffix="left"
        />
        <FilePanel
          panel={left}
          active={activeId === "left"}
          onActivate={() => setActiveId("left")}
          onOpenFile={(entry) => void openViewer(entry)}
          listDir={(dir) => deps.loadDir(left.source, dir)}
          loadChildren={(dir) => deps.loadDir(left.source, dir)}
          idSuffix="left"
          actions={leftActions}
          onDropEntries={(dir, payload) => dropInto("left", dir, payload)}
          contextMenuItems={contextMenuItemsFor("left")}
          {...(leftCountDir !== undefined ? { countDir: leftCountDir } : {})}
          {...(leftDiskUsage !== undefined ? { diskUsage: leftDiskUsage } : {})}
          {...(deps.listDisks !== undefined ? { listDisks: deps.listDisks } : {})}
        />
      </div>
      <div className={styles.panelColumn}>
        <div className={styles.hostBar}>
          <HostSelector
            source={right.source}
            onSelect={(source) => void changeSource("right", source)}
          />
        </div>
        <PanelTabsBar
          tabs={rightTabs.tabs}
          activeTabId={rightTabs.activeTabId}
          onSelect={(id) => {
            setActiveId("right");
            rightTabs.selectTab(id);
          }}
          onClose={rightTabs.closeTab}
          onNew={() => {
            setActiveId("right");
            rightTabs.newTab();
          }}
          idSuffix="right"
        />
        <FilePanel
          panel={right}
          active={activeId === "right"}
          onActivate={() => setActiveId("right")}
          onOpenFile={(entry) => void openViewer(entry)}
          listDir={(dir) => deps.loadDir(right.source, dir)}
          loadChildren={(dir) => deps.loadDir(right.source, dir)}
          idSuffix="right"
          actions={rightActions}
          onDropEntries={(dir, payload) => dropInto("right", dir, payload)}
          contextMenuItems={contextMenuItemsFor("right")}
          {...(rightCountDir !== undefined ? { countDir: rightCountDir } : {})}
          {...(rightDiskUsage !== undefined ? { diskUsage: rightDiskUsage } : {})}
          {...(deps.listDisks !== undefined ? { listDisks: deps.listDisks } : {})}
        />
      </div>
      <div className={styles.functionKeys}>
        <FunctionKeyBar actions={functionKeyActions} />
      </div>
      <div className={styles.statusBar}>
        <StatusBar stats={activeStats} />
      </div>
      {pendingHostKey !== null && (
        <HostKeyPrompt
          host={pendingHostKey.alias}
          decision={pendingHostKey.decision}
          onConfirm={() => void confirmPendingHostKey()}
          onReject={rejectPendingHostKey}
        />
      )}
      {pendingPassword !== null && (
        <PasswordPrompt
          host={pendingPassword.alias}
          busy={pendingPassword.busy}
          error={pendingPassword.error}
          onSubmit={(password) => void submitPendingPassword(password)}
          onCancel={cancelPendingPassword}
        />
      )}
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
      {pendingPrompt !== null && (
        <PromptDialog
          title={pendingPrompt.title}
          initialValue={pendingPrompt.initialValue ?? ""}
          confirmLabel={pendingPrompt.confirmLabel ?? t("dialog.ok")}
          onSubmit={(value) => {
            pendingPrompt.resolve(value);
            setPendingPrompt(null);
          }}
          onCancel={() => {
            pendingPrompt.resolve(null);
            setPendingPrompt(null);
          }}
        />
      )}
      {pendingConfirm !== null && (
        <ConfirmDialog
          message={pendingConfirm.message}
          danger
          confirmLabel={t("dialog.delete")}
          onConfirm={() => {
            pendingConfirm.resolve(true);
            setPendingConfirm(null);
          }}
          onCancel={() => {
            pendingConfirm.resolve(false);
            setPendingConfirm(null);
          }}
        />
      )}
    </div>
  );
}
