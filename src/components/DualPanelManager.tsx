import type { JSX, RefObject, SetStateAction } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FileEntry } from "@/types/sftp";
import type { PanelSource, RemoteSource } from "@/types/panel";
import { LOCAL_SOURCE, sameSource } from "@/types/panel";
import type { DuoleafLinkEvent, DuoleafLinkStatus } from "@/types/duoleafLink";
import type { ViewContent } from "@/types/fsView";
import type { ToastVariant } from "@/toast/ToastContext";
import type { AttrChange } from "@/types/attrs";
import type { PanelId } from "@/types/panel";
import { FsError } from "@/types/fsError";
import type { LoadDir, PanelController } from "@/hooks/usePanel";
import { usePanel } from "@/hooks/usePanel";
import { usePanelTabs } from "@/hooks/usePanelTabs";
import { useLocalDisks } from "@/hooks/useLocalDisks";
import { useDirWriteCheck } from "@/hooks/useDirWriteCheck";
import { useDiskUsage } from "@/hooks/useDiskUsage";
import {
  actionForEvent,
  isEditableTarget,
  requiresTarget,
  requiresWritableParent,
} from "@/lib/panelShortcuts";
import { canModifyEntries } from "@/lib/writeAccess";
import { columnsForTileGrid } from "@/lib/gridColumns";
import { baseName, isRoot, joinPath, PARENT_DIR_NAME, parentPath } from "@/lib/fsPath";
import { fsErrorText } from "@/lib/fsErrorText";
import { formatSize } from "@/lib/fileSort";
import { canEditInApp, canViewInApp, type EditableFileRef } from "@/lib/viewableFile";
import type { DragPayload } from "@/lib/dragPayload";
import { sameDisk } from "@/lib/sameDisk";
import { DropActionDialog, type DropAction } from "./DropActionDialog";
import { isSameLocation } from "@/lib/dragPayload";
import { useSettings } from "@/settings/useSettings";
import type { SearchHit } from "@/types/search";
import { isSupportedArchiveName, type ArchiveSource } from "@/services/archive";
import type { DirWriteCheck, DiskUsage, MtpListing, MountPoint } from "@/services/fs";
import type { ConnectResult } from "@/services/sshInventory";
import { newConnectOperationId } from "@/services/sshInventory";
import type { HostKeyDecision } from "@/types/hostKey";
import type { Bookmark, BookmarkTarget } from "@/types/bookmarks";
import { findBookmarkForTarget, sourceOfTarget, targetOf } from "@/types/bookmarks";
import * as historyService from "@/services/history";
import * as bookmarksService from "@/services/bookmarks";
import * as recentFilesService from "@/services/recentFiles";
import type { RecentFileAction } from "@/types/recentFiles";
import type { SavedPanelSession } from "@/settings/sessionStore";
import { loadPanelSession, savePanelSession } from "@/settings/sessionStore";
import {
  DUOLEAF_LINK_TARGET_HISTORY_LIMIT,
  loadDuoleafLinkTarget,
  loadDuoleafLinkTargetHistory,
  pushDuoleafLinkTargetHistory,
} from "@/settings/settingsStore";
import { FilePanel } from "./FilePanel";
import { FileViewer } from "./FileViewer";
import { FileEditor } from "./FileEditor";
import { PropertiesDialog } from "./PropertiesDialog";
import { SearchDialog } from "./SearchDialog";
import { ArchiveDialog } from "./ArchiveDialog";
import type { ArchiveMode } from "./ArchiveDialog";
import { DuoleafLinkDialog } from "./DuoleafLinkDialog";
import { PromptDialog } from "./PromptDialog";
import { ConfirmDialog } from "./ConfirmDialog";
import { HostKeyPrompt } from "./HostKeyPrompt";
import { PasswordPrompt } from "./PasswordPrompt";
import { FunctionKeyBar } from "./FunctionKeyBar";
import type { FunctionKeyActions } from "./FunctionKeyBar";
import { MultiRenameDialog } from "./MultiRenameDialog";
import type { RenamePair } from "./MultiRenameDialog";
import { PanelTabsBar } from "./PanelTabsBar";
import { HostSelector } from "./HostSelector";
import { UserSelector } from "./UserSelector";
import { DiskSelector } from "./DiskSelector";
import { PanelSidebar } from "./PanelSidebar";
import { ViewModeToolbar } from "./ViewModeToolbar";
import { StatusBar } from "./StatusBar";
import { FavoritesDialog } from "./FavoritesDialog";
import { HistoryDialog } from "./HistoryDialog";
import type { HotlistDialogKind, HotlistTab } from "./HotlistDialog";
import { ApplicationPickerDialog } from "./ApplicationPickerDialog";
import type { ApplicationPickerDeps } from "./ApplicationPickerDialog";
import type { SystemApplication } from "@/services/applications";
import EyeIcon from "@/assets/icons/eye.svg?react";
import FolderIcon from "@/assets/icons/folder.svg?react";
import CopyIcon from "@/assets/icons/copy.svg?react";
import CutIcon from "@/assets/icons/cut.svg?react";
import PasteIcon from "@/assets/icons/paste.svg?react";
import PencilIcon from "@/assets/icons/pencil.svg?react";
import TrashIcon from "@/assets/icons/trash.svg?react";
import PropertiesIcon from "@/assets/icons/properties.svg?react";
import TerminalIcon from "@/assets/icons/terminal.svg?react";
import BookmarkAddIcon from "@/assets/icons/bookmark-add.svg?react";
import StarIcon from "@/assets/icons/star.svg?react";
import SelectAllIcon from "@/assets/icons/select-all.svg?react";
import NewFolderIcon from "@/assets/icons/new-folder.svg?react";
import ArchiveIcon from "@/assets/icons/archive.svg?react";
import ArchiveExtractIcon from "@/assets/icons/archive-extract.svg?react";
import { Button } from "@/ui/Button";
import { computePanelStats, countGroupTargets } from "@/lib/panelStats";
import type { PanelActions } from "./PanelActionsBar";
import {
  type ContextMenuEntry,
  type ContextMenuSeparator,
} from "./ContextMenu";
import styles from "./DualPanelManager.module.css";

/** Сайдбар дефолтных папок имеет смысл только у источников с home (local/SSH). */
function sidebarSupported(source: PanelSource): boolean {
  return source.kind === "local" || source.kind === "remote";
}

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

/** Решение по вопросу «Сохранить перед закрытием?» в редакторе F4. */
type EditorCloseDecision = "save" | "discard" | "cancel";

/** Ожидающий ответа запрос закрытия редактора (трёхисходный Promise-мост). */
interface PendingEditorClose {
  readonly resolve: (decision: EditorCloseDecision) => void;
}

/**
 * Внутренний файловый буфер обмена (Ctrl+C/X/V). Хранит источник, директорию и
 * записи на момент копирования/вырезания, а также режим. `cut` помечает записи
 * для перемещения (они затемняются в панели-источнике до вставки); `copy` —
 * для копирования (буфер переиспользуется, вставок может быть несколько).
 */
interface Clipboard {
  readonly source: PanelSource;
  readonly dir: string;
  readonly entries: readonly FileEntry[];
  readonly mode: "copy" | "cut";
}

/** Стабильная пустая ссылка для панелей без cut-записей (не меняется между рендерами). */
const EMPTY_CUT_NAMES: ReadonlySet<string> = new Set();

/** Диалог архивации привязан к конкретной панели: операции идут в её директорию. */
interface ArchiveDialogState {
  readonly panel: PanelController;
  readonly mode: ArchiveMode;
}

/** Архивация поддерживается local и remote; device/MTP-источники не участвуют. */
function supportsArchive(source: PanelSource): boolean {
  return source.kind === "local" || source.kind === "remote";
}

/** Разделитель смысловых групп контекстного меню. */
function menuSeparator(key: string): ContextMenuSeparator {
  return { key, separator: true };
}

/**
 * Иконки типовых действий контекстного меню. Отсутствие иконки — тоже
 * осознанное состояние: не рисуем неоднозначный символ там, где он не
 * помогает распознать действие быстрее текста.
 */
const MENU_ICONS = {
  open: <FolderIcon aria-hidden="true" />,
  openFile: <EyeIcon aria-hidden="true" />,
  copy: <CopyIcon aria-hidden="true" />,
  cut: <CutIcon aria-hidden="true" />,
  paste: <PasteIcon aria-hidden="true" />,
  rename: <PencilIcon aria-hidden="true" />,
  trash: <TrashIcon aria-hidden="true" />,
  delete: <TrashIcon aria-hidden="true" />,
  properties: <PropertiesIcon aria-hidden="true" />,
  terminal: <TerminalIcon aria-hidden="true" />,
  bookmarkAdd: <BookmarkAddIcon aria-hidden="true" />,
  bookmarkRemove: <StarIcon aria-hidden="true" />,
  selectAll: <SelectAllIcon aria-hidden="true" />,
  mkdir: <NewFolderIcon aria-hidden="true" />,
  archiveCreate: <ArchiveIcon aria-hidden="true" />,
  archiveExtract: <ArchiveExtractIcon aria-hidden="true" />,
};

/** По симлинку ОС сама может открыть целевой файл; специальные записи — нет. */
function canOpenWithDefaultApp(entry: FileEntry): boolean {
  return entry.kind === "file" || entry.kind === "symlink";
}

/** Приложение ОС может получить папку так же, как файл; специальные записи — нет. */
function canOpenWithApplication(entry: FileEntry): boolean {
  return entry.kind === "directory" || entry.kind === "file" || entry.kind === "symlink";
}

/** Инъекция зависимостей менеджера (для тестируемости без Tauri). */
export interface DualPanelDeps {
  readonly loadDir: LoadDir;
  readonly viewFile: (source: PanelSource, path: string) => Promise<ViewContent>;
  /**
   * Открывает файл системным приложением по умолчанию (двойной клик и пункт
   * контекстного меню). Поддерживается только local: ОС открывает путь,
   * находящийся на машине приложения. Необязателен: если не задан, файл
   * открывается встроенным просмотрщиком (старое поведение/тесты).
   */
  readonly openFileWithDefault?: (source: PanelSource, path: string) => Promise<void>;
  /** Читает системный реестр приложений для пункта «Открыть с помощью». */
  readonly listApplications?: () => Promise<SystemApplication[]>;
  /**
   * Открывает путь приложением из backend-реестра. Поддерживается только
   * local: приложение запускается на машине Duoleaf.
   */
  readonly openFileWithApplication?: (
    source: PanelSource,
    path: string,
    applicationId: string,
  ) => Promise<void>;
  /**
   * Открывает системный терминал в локальной директории (контекстное меню
   * фона панели). Необязателен для DI-тестов; пункт остаётся виден, но
   * заблокирован, если реализация не задана или путь нелокальный.
   */
  readonly openTerminal?: (path: string) => Promise<void>;
  /**
   * Записывает текстовое содержимое в файл (сохранение из редактора F4). Только
   * local — для remote-источника реализация должна отклонять промис с понятным
   * сообщением (см. `defaultPanelDeps.ts`), как `trashPath`.
   */
  readonly writeFile: (source: PanelSource, path: string, contents: string) => Promise<void>;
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
  /** Создаёт символическую ссылку linkPath → sourcePath (только локальная ФС). */
  readonly createSymlink: (sourcePath: string, linkPath: string) => Promise<void>;
  readonly copyEntries: (
    from: PanelSource,
    to: PanelSource,
    fromDir: string,
    toDir: string,
    entries: readonly FileEntry[],
    move: boolean,
    /** Агрегированный прогресс пакета; опционален для DI-тестов. */
    transfer?: CopyTransferHandlers,
  ) => Promise<void>;
  /** Отменяет активную копию по backend id. */
  readonly cancelTransfer?: (id: string) => Promise<void>;
  /** Применяет изменение атрибутов записи. */
  readonly setAttrs: (source: PanelSource, path: string, change: AttrChange) => Promise<void>;
  /** Читает цель симлинка. */
  readonly readLink: (source: PanelSource, path: string) => Promise<string>;
  /**
   * Копирует текст в системный буфер обмена (пункт контекстного меню
   * «Копировать полный путь»). Необязателен: если не задан, пункт меню не
   * отображается (DI-тестам, которым не важна эта функция, не нужно её
   * подделывать).
   */
  readonly copyToClipboard?: (text: string) => Promise<void>;
  /**
   * Метаданные одной записи (lstat, без следования по симлинку) — нужно для
   * диалога свойств, открытого без уже готового `FileEntry` из листинга
   * панели (напр. по результату поиска в {@link SearchDialog}).
   */
  readonly statPath: (source: PanelSource, path: string) => Promise<FileEntry>;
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
   * Проверяет право на запись в директорию источника — гейт кнопок
   * удаления/переименования/корзины (эти операции разрешаются ядром по правам
   * **родительской** директории). Необязателен: если не задан, гейтинг не
   * применяется вовсе (permissive-деградация — кнопки ведут себя как раньше).
   * Вызывается лениво при смене пути/источника; ошибка деградирует в «права
   * неизвестны», т.е. тоже permissive (см. `hooks/useDirWriteCheck`).
   */
  readonly checkWriteAccess?: (source: PanelSource, path: string) => Promise<DirWriteCheck>;
  /**
   * Перечисляет диски/точки монтирования локальной ФС для селектора дисков
   * ({@link DiskSelector}) над путём {@link FilePanel}. Необязателен: если не
   * задан, селектор дисков не отображается. Не зависит от источника панели —
   * селектор рендерится только для local-панелей.
   */
  readonly listDisks?: () => Promise<MountPoint[]>;
  /** Перечень телефонов по USB/MTP (доступные + недоступные с причиной). */
  readonly listMtpDevices?: () => Promise<MtpListing>;
  /** «Извлечь» телефон из пула приложения (контекстное меню селектора). */
  readonly disconnectMtpDevice?: (deviceId: string) => Promise<boolean>;
  /**
   * Монтирует ещё не смонтированный диск селектора ({@link DiskSelector},
   * `mounted: false`, только Linux/UDisks2) — возвращает путь монтирования, в
   * который менеджер переходит. Необязателен: без него клик по несмонтированному
   * диску не выполняет действия.
   */
  readonly mountDisk?: (device: string) => Promise<string>;
  /**
   * Размонтирует подключённый диск селектора ({@link DiskSelector}, пункт
   * «Размонтировать» контекстного меню). Необязателен: без него пункт
   * «Размонтировать» не отображается в меню.
   */
  readonly unmountDisk?: (device: string) => Promise<void>;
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
  readonly connect?: (
    alias: string,
    trustUnknown: boolean,
    userOverride?: string,
    /** id попытки для backend-реестра отмены (см. `cancelConnect`). */
    connectId?: string,
  ) => Promise<ConnectResult>;
  /**
   * Отменяет активную попытку подключения по id (кнопка «Отмена» в бейдже
   * «Подключение к {alias}…»). Необязателен: без него отмена только сбрасывает
   * UI попытки (stale-guard не применит поздний результат), backend-handshake
   * доживает до естественного завершения.
   */
  readonly cancelConnect?: (connectId: string) => Promise<boolean>;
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
  readonly remoteHomeDir?: (alias: string, user?: string) => Promise<string>;
  /**
   * Домашняя директория локального пользователя — для сайдбара панели
   * ({@link PanelSidebar}). Необязателен: без него local-сайдбар пуст
   * (DI-тесты/среда без backend).
   */
  readonly localHomeDir?: () => Promise<string | null>;
  /**
   * Подписка на события канала Duoleaf Link (`duoleafLink://event`). Нужна
   * менеджеру для живого обновления панелей на device-источнике: событие
   * `deviceDirListed` (телефон прислал снимок расшаренной папки) перезагружает
   * их листинг без пере-выбора источника вручную. Необязателен: если не
   * задан (DI-тесты), панели обновляются только пере-выбором источника.
   */
  readonly listenLinkEvents?: (
    onEvent: (event: DuoleafLinkEvent) => void,
  ) => Promise<() => void>;
}

export interface DualPanelManagerProps {
  readonly deps: DualPanelDeps;
  readonly leftSource?: PanelSource;
  readonly rightSource?: PanelSource;
  readonly initialPath: string;
  /** Репортер ошибок операций (обычно toast, `error`-вариант). Ошибки не роняют UI. */
  readonly onError?: (message: string) => void;
  /**
   * Уведомление не-ошибочного характера (успех/предупреждение/инфо) — обычно
   * toast с соответствующим вариантом. Необязателен: если не задан, сообщение
   * уходит в {@link onError} как фолбэк (обратная совместимость).
   */
  readonly notify?: (message: string, variant: ToastVariant) => void;
  /**
   * Диалог Duoleaf Link открыт (состоянием владеет AppShell — диалог не должен
   * теряться при внутренних ре-рендерах менеджера). Необязателен для
   * обратной совместимости DI-тестов.
   */
  readonly duoleafLinkOpen?: boolean;
  /** Закрытие диалога Duoleaf Link (сервер продолжает работать до idle-автостопа). */
  readonly onDuoleafLinkClose?: () => void;
  /**
   * Текущая локальная цель для быстрого header-toggle. Менеджер держит ее
   * свежей при навигации; состояние в ref, чтобы не перерисовывать шапку.
   */
  readonly duoleafLinkTargetRef?: RefObject<string | null>;
  /** Синхронизация статуса канала с header-переключателем. */
  readonly onDuoleafLinkStatusChanged?: (next: SetStateAction<DuoleafLinkStatus | null>) => void;
  /**
   * Диалог Directory Hotlist открыт (состоянием владеет AppShell, потому что
   * кнопка ★ вынесена в его шапку). Необязателен для DI-тестов: без пропов
   * менеджер сохраняет прежнее внутреннее состояние и Ctrl+D работает.
   */
  readonly hotlistOpen?: boolean;
  /**
   * Какая из отдельных модалок быстрого доступа открыта (кнопки живут в
   * AppShell). Значение важно только при `hotlistOpen=true`; по умолчанию
   * шорткат Ctrl+D и F-bar открывают избранное.
   */
  readonly hotlistKind?: HotlistDialogKind;
  /** Открытие Hotlist из шортката Ctrl+D (кнопка живёт в AppShell). */
  readonly onHotlistOpen?: (kind: HotlistDialogKind) => void;
  /** Закрытие диалога Hotlist. */
  readonly onHotlistClose?: () => void;
}

interface ViewerState {
  readonly name: string;
  readonly path: string;
  readonly source: PanelSource;
  readonly file: EditableFileRef;
  readonly content: ViewContent | null;
  readonly error: string | null;
}

/** Цель, для которой открыт диалог «Открыть с помощью». */
interface ApplicationPickerState {
  readonly name: string;
  readonly path: string;
  readonly source: PanelSource;
  readonly entryKind: FileEntry["kind"];
}

/** Колбэки агрегированного прогресса пакетной операции F5/F6/DnD. */
export interface CopyTransferHandlers {
  /** Вызывается один раз: сколько файлов войдёт в пакет и это копия/move. */
  readonly onStartBatch: (fileCount: number, move: boolean) => void;
  /** Начало очередного файла: index начинается с 1. */
  readonly onFileStart: (
    id: string,
    name: string,
    fileIndex: number,
    fileCount: number,
    move: boolean,
  ) => void;
  /** Агрегированный байтовый прогресс по уже завершённым + текущему файлу. */
  readonly onProgress: (id: string, transferred: number, total: number | null) => void;
  /** Завершение/прерывание всего пакета: UI должен скрыть индикатор. */
  readonly onEnd: () => void;
}

/** Активная файловая передача для индикатора F5/F6/DnD. */
interface ActiveTransfer {
  /** Backend id текущего файла; null, пока операция не дошла до копирования файла. */
  readonly id: string | null;
  readonly name: string;
  readonly move: boolean;
  readonly fileIndex: number;
  readonly fileCount: number;
  readonly transferred: number;
  readonly total: number | null;
}

/** Состояние открытого редактора F4 (только local text-файл). */
interface EditorState {
  readonly name: string;
  readonly path: string;
  readonly source: PanelSource;
  readonly initialText: string;
}

interface PropsState {
  readonly entry: FileEntry;
  readonly path: string;
  readonly source: PanelSource;
  readonly symlinkTarget: string | null;
}

/**
 * Хранилище сессий вкладок панелей («Сохранять открытые вкладки после
 * перезапуска», `settings/sessionStore`). `localStorage` недоступен вне
 * браузера (SSR/некоторые тестовые окружения) — тот же паттерн деградации,
 * что в `usePanelColumns`/`SettingsProvider`.
 */
function tabsStorage(): Storage | undefined {
  return typeof localStorage === "undefined" ? undefined : localStorage;
}

/** Элемент bootstrap-очереди подключений при старте (см. `bootstrapQueueRef`). */
interface BootstrapEntry {
  readonly side: PanelId;
  readonly source: PanelSource;
  readonly path: string;
}

/**
 * Строит bootstrap-элемент для панели `side` из активной вкладки сохранённой
 * сессии, если она remote — иначе пустой массив (local не требует
 * подключения/TOFU, `leftSource`/`rightSource` уже инициализированы её путём
 * напрямую). Возвращает массив (не `| null`), чтобы вызывающий код мог просто
 * `.concat()` без доп. фильтрации `null`.
 */
function bootstrapEntryFor(
  side: PanelId,
  session: SavedPanelSession | null,
): readonly BootstrapEntry[] {
  if (session === null) {
    return [];
  }
  const tab = session.tabs[session.activeIndex];
  if (tab === undefined || tab.source.kind !== "remote") {
    return [];
  }
  return [{ side, source: tab.source, path: tab.path }];
}

/**
 * Начальное состояние блокировки листинга панели (см. `unverifiedRemoteRef`):
 * восстановленная из сессии remote-вкладка блокируется до подтверждённого
 * подключения, вместе с её целевым путём. `null` — блокировки нет (local или
 * сессии нет вовсе).
 */
function unverifiedRemoteFor(session: SavedPanelSession | null): { readonly path: string } | null {
  if (session === null) {
    return null;
  }
  const tab = session.tabs[session.activeIndex];
  return tab !== undefined && tab.source.kind === "remote" ? { path: tab.path } : null;
}

/**
 * Начальная запись `pendingPathRef` для панели: источник и путь активной
 * вкладки сохранённой сессии, чтобы первая же загрузка панели пришла именно
 * туда (а не на `initialPath`). `null` — сессии нет, используется обычный
 * стартовый путь.
 */
function pendingPathFor(
  session: SavedPanelSession | null,
): { readonly source: PanelSource; readonly path: string } | null {
  if (session === null) {
    return null;
  }
  const tab = session.tabs[session.activeIndex];
  return tab === undefined ? null : { source: tab.source, path: tab.path };
}

export function DualPanelManager({
  deps,
  leftSource: initialLeftSource = LOCAL_SOURCE,
  rightSource: initialRightSource = LOCAL_SOURCE,
  initialPath,
  onError,
  notify: notifyProp,
  duoleafLinkOpen = false,
  onDuoleafLinkClose,
  duoleafLinkTargetRef,
  onDuoleafLinkStatusChanged,
  hotlistOpen: hotlistOpenProp,
  hotlistKind: hotlistKindProp,
  onHotlistOpen,
  onHotlistClose,
}: DualPanelManagerProps): JSX.Element {
  const {
    t,
    showHidden,
    foldersFirst,
    viewMode,
    keymap,
    showFunctionKeyBar,
    functionKeyBarActions,
    restoreTabsOnStartup,
  } = useSettings();
  const panelDisplayOptions = useMemo(
    () => ({ showHidden, foldersFirst }),
    [showHidden, foldersFirst],
  );
  // Сохранённые сессии вкладок обеих панелей («Сохранять открытые вкладки
  // после перезапуска») — читаются РОВНО ОДИН РАЗ при монтировании (лениво
  // через useState-инициализатор, до объявления `leftSource`/`rightSource`
  // ниже — их начальное значение берётся из source активной вкладки сессии),
  // а не реактивно на каждое изменение `restoreTabsOnStartup`: включение/
  // выключение настройки посреди сессии не должно ретроактивно подгружать/
  // выгружать уже открытые вкладки — это применяется только к БУДУЩИМ
  // запускам приложения (см. `usePanelTabs` `onPersist`, который стартует/
  // останавливает запись сразу вместе с тумблером). `tabsStorage()` — тот же
  // паттерн деградации `localStorage`, что в `usePanelColumns`/`useSettings`
  // (недоступен вне браузера/SSR); функция, а не ref — обращение к ref во
  // время рендера запрещено (`react-hooks/refs`), а useState-инициализатор
  // выполняется именно во время рендера.
  const [leftInitialSession] = useState<SavedPanelSession | null>(() =>
    restoreTabsOnStartup ? loadPanelSession(tabsStorage(), "left") : null,
  );
  const [rightInitialSession] = useState<SavedPanelSession | null>(() =>
    restoreTabsOnStartup ? loadPanelSession(tabsStorage(), "right") : null,
  );
  // Источник панели — изменяемое состояние (не фиксированный проп), чтобы
  // HostSelector мог переключать панель между local и SSH-хостами в рантайме.
  // usePanel сам перезагружает листинг при смене source (эффект внутри хука).
  // Из сохранённой сессии источник активной вкладки применяется СРАЗУ — и для
  // local, и для remote: панель должна восстановиться «как есть» (тот же хост,
  // пользователь, путь, набор вкладок). Для remote при этом взводится
  // `unverifiedRemoteRef` — до успешного bootstrap-подключения (см.
  // `processBootstrapQueue`) реальная загрузка листинга блокируется в
  // `loadDirFor`, иначе `trustUnknown: true` внутри `fs.listDir` принял бы
  // любой ключ хоста в обход TOFU.
  const [leftSource, setLeftSource] = useState<PanelSource>(
    () => leftInitialSession?.tabs[leftInitialSession.activeIndex]?.source ?? initialLeftSource,
  );
  const [rightSource, setRightSource] = useState<PanelSource>(
    () => rightInitialSession?.tabs[rightInitialSession.activeIndex]?.source ?? initialRightSource,
  );
  // Целевой путь после смены источника для конкретной стороны (переключение
  // вкладки с другим источником — см. usePanelTabs/changeSourceToPath). Ref, а
  // не state: значение потребляется в resolveInitialPath на следующей загрузке
  // источника и не должно вызывать ре-рендер. `null` — использовать обычный
  // стартовый путь (home). Изначально — путь активной вкладки сохранённой
  // сессии (для любого источника): даже если листинг заблокирован до
  // подтверждения подключения, панель должна показывать ИМЕННО этот путь, а не
  // home удалённого пользователя.
  //
  // Хранится вместе с `source`, для которого путь предназначен, и НЕ
  // обнуляется при чтении: эффект смены источника в `usePanel` может
  // выполниться для одного и того же source несколько раз (React StrictMode в
  // dev монтирует компоненты дважды). При деструктивном чтении второй прогон
  // получал бы `null` и уводил панель на `initialPath` — в частности, терялся
  // диск восстановленной сессии, и список её вкладок пропадал из виду (группа
  // «хост + диск» считалась уже для другого диска). Запись сбрасывается только
  // при выдаче пути ДРУГОМУ источнику (см. `resolveInitialPathFor`).
  const pendingPathRef = useRef<
    Record<PanelId, { readonly source: PanelSource; readonly path: string } | null>
  >({
    left: pendingPathFor(leftInitialSession),
    right: pendingPathFor(rightInitialSession),
  });
  // Очередь bootstrap-подключений к remote-источникам АКТИВНЫХ вкладок обеих
  // панелей (заполняется один раз при монтировании, см. эффект ниже) —
  // обрабатывается строго ПОСЛЕДОВАТЕЛЬНО (не более одного диалога
  // HostKeyPrompt/PasswordPrompt одновременно: `pendingHostKey`/`pendingPassword`
  // — синглтон-состояние, не массив). Максимум 2 элемента (по одному на
  // панель) — только АКТИВНЫЕ вкладки бутстрапятся проактивно; остальные
  // remote-вкладки той же сохранённой сессии подключаются лениво при
  // переключении на них (как и раньше — F1-деградация `usePanelTabs.restoreTab`).
  const bootstrapQueueRef = useRef<readonly BootstrapEntry[]>(
    bootstrapEntryFor("left", leftInitialSession).concat(
      bootstrapEntryFor("right", rightInitialSession),
    ),
  );
  // Панели, чей ТЕКУЩИЙ remote-источник ещё не подтверждён подключением в этом
  // запуске: пользователь отклонил host-key / отменил ввод пароля при
  // восстановлении сохранённой сессии (см. `processBootstrapQueue`). Источник и
  // путь такой панели восстанавливаются «как есть» (хост, пользователь, вкладки
  // видны — этого требует UX восстановления сессии), но РЕАЛЬНЫЙ листинг
  // грузить нельзя: `fs.listDir` всегда шлёт `trustUnknown: true` (см.
  // services/fs.ts), и без установленной сессии это молча приняло бы любой (в
  // т.ч. подменённый) ключ хоста — обход только что данного пользователем
  // отказа. Поэтому загрузка перехватывается `loadDirFor` ниже и отклоняется с
  // доменной ошибкой, а панель показывает её вместе с кнопкой «Подключиться»
  // (`FilePanel.onReconnect` → `retryConnection`).
  //
  // Хранит ЦЕЛЕВОЙ путь восстановленной вкладки, а не просто флаг: при
  // неуспешной загрузке `usePanel` НЕ коммитит путь (`loadPath` вызывает
  // `setPath` только на успех), поэтому `panel.path` остаётся на стартовом
  // `initialPath`, а не на восстановленном. Без сохранённого здесь пути
  // повторное подключение (`retryConnection`) увело бы панель не туда.
  //
  // Ref, а не state: значение читается внутри `loadDirFor` в момент вызова и не
  // должно менять идентичность колбэка (иначе `usePanel` пересоздавал бы
  // `loadPath` и перезапускал загрузку на каждое изменение флага). Снятие
  // блокировки всегда сопровождается сменой ССЫЛКИ `source` (см.
  // `applySourceChange`), что и триггерит перезагрузку штатным эффектом
  // `usePanel`.
  const unverifiedRemoteRef = useRef<Record<PanelId, { readonly path: string } | null>>({
    left: unverifiedRemoteFor(leftInitialSession),
    right: unverifiedRemoteFor(rightInitialSession),
  });
  // Путь панели на момент последней смены источника (до handshake и первой
  // загрузки). `panel.path` коммитится только успешной загрузкой, поэтому
  // равенство `panel.path` с этой записью в `retryConnection` означает: первая
  // загрузка после смены источника не удалась, и в `panel.path` всё ещё путь
  // ПРЕДЫДУЩЕГО источника (напр. локальная папка `C:\Users\<user>`), который
  // нельзя отправлять на новый remote-сервер как целевой. Ref, а не state:
  // читается внутри `retryConnection` в момент клика и не должно менять
  // идентичность колбэков.
  const preSwitchPathRef = useRef<Record<PanelId, string | null>>({
    left: null,
    right: null,
  });
  // Не-ошибочное уведомление (успех/предупреждение/инфо). Использует `notify`,
  // если задан; иначе — фолбэк на `onError` (обратная совместимость), где вариант
  // теряется. Отделено от `reportError`, чтобы успех сохранения не красился как
  // ошибка (см. toast-варианты). Определено до `resolveInitialPathFor`:
  // деградация home-резолва (см. ниже) репортит warning через него.
  const notify = useCallback(
    (message: string, variant: ToastVariant) => {
      if (notifyProp !== undefined) {
        notifyProp(message, variant);
      } else {
        onError?.(message);
      }
    },
    [notifyProp, onError],
  );

  // Стартовый путь для нового source панели: для local — фиксированный
  // `initialPath` (домашняя директория текущего ОС-пользователя, вычисленная
  // один раз в AppShell); для remote — домашняя директория пользователя на
  // сервере (`deps.remoteHomeDir`), т.к. `initialPath` почти наверняка не
  // существует на удалённой машине; для phone — корень "/" (листинг телефона
  // строится из снимка с относительными ключами, "" — корень расшаренной
  // папки, а `initialPath` — локальный путь, которого на телефоне нет). Без
  // `deps.remoteHomeDir` (DI-тесты) remote деградирует на `initialPath`, как
  // раньше. Если для стороны задан pending-путь (переключение вкладки на
  // другой источник — либо, при первом маунте, восстановленный путь
  // сохранённой сессии), он имеет приоритет над home.
  const resolveInitialPathFor = useCallback(
    (side: PanelId) =>
      (source: PanelSource): Promise<string> => {
        const pending = pendingPathRef.current[side];
        // Запись действительна только для источника, которому предназначалась;
        // для него она НЕ расходуется (см. документацию `pendingPathRef` —
        // повторный прогон эффекта на том же источнике должен получить тот же
        // путь). Как только источник сменился — запись устарела и стирается.
        if (pending !== null) {
          if (sameSource(pending.source, source)) {
            return Promise.resolve(pending.path);
          }
          pendingPathRef.current[side] = null;
        }
        if (source.kind === "device") {
          return Promise.resolve("/");
        }
        if (source.kind !== "remote" || deps.remoteHomeDir === undefined) {
          return Promise.resolve(initialPath);
        }
        return deps.remoteHomeDir(source.alias, source.user).catch(() => {
          // Домашнюю директорию remote-пользователя определить не удалось
          // (напр. сервер не разворачивает "." в `SSH_FXP_REALPATH`, или
          // сессия оборвалась сразу после handshake). Без фолбэка промис
          // реджектился бы, `usePanel` не коммитил путь, и панель оставалась
          // бы с путём ПРЕДЫДУЩЕГО (локального) источника: строка пути
          // показывала бы локальную папку (визуально — «текущая папка из
          // соседнего окна»), а блок ошибки сообщал бы «Путь не найден» про
          // путь, который на сервер вообще не отправлялся. Корень "/"
          // существует на любом SFTP-сервере, поэтому панель остаётся
          // рабочей; причина деградации уходит в warning-toast (ожидаемый
          // отказ деградирует, а не ломает панель — см. AGENTS.md).
          notify(t("panel.remoteHomeDegraded", { alias: source.alias }), "warning");
          return "/";
        });
      },
    [deps, initialPath, notify, t],
  );
  const resolveLeftPath = useMemo(() => resolveInitialPathFor("left"), [resolveInitialPathFor]);
  const resolveRightPath = useMemo(() => resolveInitialPathFor("right"), [resolveInitialPathFor]);

  // Загрузчик листинга панели `side` с guard-ом на неподтверждённый
  // remote-источник (см. `unverifiedRemoteRef`): пока пользователь не прошёл
  // TOFU/парольный флоу для восстановленного из сессии хоста, реальный
  // `deps.loadDir` не вызывается — вместо этого промис отклоняется доменной
  // ошибкой `sshAuthFailed`, и `usePanel` показывает её штатным путём
  // (`panel.error` → блок ошибки `FilePanel` + кнопка «Подключиться»).
  // Оборачивать нужно именно загрузчик, а не источник: панель обязана
  // показывать восстановленные хост/пользователя/путь/вкладки «как есть».
  const loadDirFor = useCallback(
    (side: PanelId): LoadDir =>
      (source, path) => {
        if (source.kind === "remote" && unverifiedRemoteRef.current[side] !== null) {
          return Promise.reject(
            new FsError("sshAuthFailed", `нет подтверждённой сессии для ${source.alias}`),
          );
        }
        return deps.loadDir(source, path);
      },
    [deps],
  );
  const loadLeftDir = useMemo(() => loadDirFor("left"), [loadDirFor]);
  const loadRightDir = useMemo(() => loadDirFor("right"), [loadDirFor]);
  // Best-effort запись истории посещений (Directory Hotlist, Ctrl+D) — не
  // блокирует и не роняет навигацию при сбое (напр. недоступен config_dir).
  // `usePanel` вызывает это только на успешный коммит ЯВНОЙ навигации (не на
  // стартовую загрузку при смене источника), см. `usePanel.onNavigate`.
  const recordHistory = useCallback((source: PanelSource, path: string): void => {
    void historyService.pushHistory(targetOf(source, path)).catch(() => {
      // Сбой записи истории — не критично для навигации, молча игнорируем
      // (как и остальные фоновые best-effort операции проекта).
    });
  }, []);

  // Best-effort запись недавних файлов (вкладка «Недавние файлы» Hotlist) —
  // тот же принцип, что `recordHistory`: фоновая, не роняет открытие/правку.
  const recordRecentFile = useCallback(
    (source: PanelSource, path: string, action: RecentFileAction): void => {
      if (source.kind === "device" || source.kind === "mtp") {
        return;
      }
      void recentFilesService.pushRecentFile(targetOf(source, path), action).catch(() => {});
    },
    [],
  );

  const left = usePanel(
    leftSource,
    initialPath,
    loadLeftDir,
    resolveLeftPath,
    panelDisplayOptions,
    recordHistory,
  );
  const right = usePanel(
    rightSource,
    initialPath,
    loadRightDir,
    resolveRightPath,
    panelDisplayOptions,
    recordHistory,
  );
  const [activeId, setActiveId] = useState<PanelId>("left");
  /**
   * Видимость сайдбара дефолтных папок ({@link PanelSidebar}) — своя на каждую
   * панель. Кнопка-переключатель — в тулбаре каждой панели ({@link FilePanel},
   * левее «Назад»/«Вперёд») и управляет сайдбаром только своей панели.
   * Не персистится — это UI-преференс сессии, как и состояние других тулбаров.
   */
  const [sidebarOpen, setSidebarOpen] = useState<Record<PanelId, boolean>>({
    left: false,
    right: false,
  });
  const toggleSidebar = useCallback((id: PanelId): void => {
    setSidebarOpen((prev) => ({ ...prev, [id]: !prev[id] }));
  }, []);
  const [activeTransfer, setActiveTransfer] = useState<ActiveTransfer | null>(null);
  const [viewer, setViewer] = useState<ViewerState | null>(null);
  const [applicationPicker, setApplicationPicker] = useState<ApplicationPickerState | null>(null);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [propsState, setPropsState] = useState<PropsState | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  // Модалки быстрого доступа управляются шапкой AppShell. Внутренний fallback
  // нужен тестам и прямому использованию менеджера: Ctrl+D остаётся его зоной
  // ответственности и всегда открывает избранное.
  const [internalHotlistOpen, setInternalHotlistOpen] = useState(false);
  const hotlistOpen = hotlistOpenProp ?? internalHotlistOpen;
  const hotlistKind = hotlistOpen ? (hotlistKindProp ?? "favorites") : "favorites";
  const openHotlist = useCallback(() => {
    if (onHotlistOpen === undefined) {
      setInternalHotlistOpen(true);
    } else {
      onHotlistOpen("favorites");
    }
  }, [onHotlistOpen]);
  const closeHotlist = useCallback(() => {
    if (onHotlistClose === undefined) {
      setInternalHotlistOpen(false);
    } else {
      onHotlistClose();
    }
  }, [onHotlistClose]);
  // Последняя активная вкладка каждой модалки запоминается между открытиями
  // (сессия). Не персистится в localStorage — это UI-преференс сессии.
  const [favoritesTab, setFavoritesTab] = useState<HotlistTab>("folders");
  const [historyTab, setHistoryTab] = useState<HotlistTab>("folders");
  const [archiveState, setArchiveState] = useState<ArchiveDialogState | null>(null);
  // Записи для группового переименования (Multi-Rename Tool). Диалог хранит
  // ссылку на панель, к которой относятся записи (не обязательно активная —
  // может быть открыт из контекстного меню другой панели).
  const [multiRenameState, setMultiRenameState] = useState<{
    readonly panel: PanelController;
    readonly entries: readonly FileEntry[];
    /** Имена ВСЕХ записей директории на момент открытия — для конфликтов с невыделенными соседями. */
    readonly siblingNames: ReadonlySet<string>;
  } | null>(null);
  const [pendingPrompt, setPendingPrompt] = useState<PendingPrompt | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [pendingEditorClose, setPendingEditorClose] = useState<PendingEditorClose | null>(null);
  // Ожидающий подтверждения TOFU-запрос (host-key unknown/changed) для смены
  // источника панели `pendingSide` на `alias`. `path` — если задан, переход
  // после успешного подключения идёт не на home, а на конкретный путь
  // (открытие remote-цели из Hotlist/закладок, отличной от текущего источника
  // активной панели — см. `openBookmarkTarget`); `undefined` — обычный флоу
  // HostSelector (переход на домашнюю директорию remote-пользователя).
  const [pendingHostKey, setPendingHostKey] = useState<{
    readonly side: PanelId;
    readonly alias: string;
    readonly decision: HostKeyDecision;
    readonly path?: string;
    /** SSH-пользователь сессии (см. `UserSelector`), если он переопределён. */
    readonly userOverride?: string;
    /**
     * Вызывается после ЛЮБОГО разрешения этого запроса (подтверждение,
     * отклонение, или переход в PasswordPrompt) — используется bootstrap-
     * очередью восстановления сохранённых remote-вкладок при старте
     * (`processBootstrapQueue`), чтобы продолжить со следующим хостом в
     * очереди независимо от исхода текущего. Тот же паттерн Promise-моста
     * через колбэк в состоянии, что и `PendingPrompt.resolve`/
     * `PendingConfirm.resolve` в этом же файле. `undefined` для обычного
     * интерактивного флоу (HostSelector/Hotlist/закладки) — там продолжать
     * нечего.
     */
    readonly onSettled?: () => void;
  } | null>(null);
  // Ожидающий ввода пароля запрос (agent/ключ не сработали) для смены
  // источника панели `side` на `alias`. `busy`/`error` — состояние текущей
  // попытки подключения с введённым паролем (см. submitPendingPassword).
  // `path` — см. документацию `pendingHostKey`.
  const [pendingPassword, setPendingPassword] = useState<{
    readonly side: PanelId;
    readonly alias: string;
    readonly busy: boolean;
    readonly error: string | null;
    readonly path?: string;
    /** SSH-пользователь сессии (см. `UserSelector`), если он переопределён. */
    readonly userOverride?: string;
    /** См. документацию `pendingHostKey.onSettled` — тот же механизм для bootstrap-очереди. */
    readonly onSettled?: () => void;
  } | null>(null);
  // Идущее SSH-подключение панели (handshake `connect` ещё в полёте, источник
  // панели ещё не сменён): side → remote-источник, к которому подключаемся;
  // `null` — подключения нет. Файл-панель на это время показывает лоадер
  // вместо старого листинга — без него долгий handshake выглядит как зависание
  // приложения (см. `FilePanel.connectingSource`). Во время
  // HostKeyPrompt/PasswordPrompt лоадер скрыт: диалоги сами показывают
  // busy-состояние и требуют ввода пользователя.
  const [connecting, setConnecting] = useState<
    Record<PanelId, { source: RemoteSource; id: string } | null>
  >({
    left: null,
    right: null,
  });
  // Зеркало id текущих попыток: stale-guard после `await connect` — если
  // пользователь отменил попытку (cancelConnecting обнулил id), поздний
  // результат (успех/TOFU/пароль) НЕ должен менять панель. Ref, а не state,
  // чтобы проверка была синхронной и не зависела от рендера.
  const connectingIdsRef = useRef<Record<PanelId, string | null>>({
    left: null,
    right: null,
  });
  // Любой SSH-handshake блокирует смену хоста/пользователя: иначе во время
  // полета можно начать второе подключение и получить гонку источников/вкладок.
  const connectingInProgress = connecting.left !== null || connecting.right !== null;
  // Внутренний файловый буфер обмена (Ctrl+C/X/V). `null` — буфер пуст.
  const [clipboard, setClipboard] = useState<Clipboard | null>(null);
  // Ожидающий выбор действия drop (модал после отпускания мыши).
  const [dropAction, setDropAction] = useState<{
    readonly source: PanelSource;
    readonly fromDir: string;
    readonly targetId: PanelId;
    readonly targetDir: string;
    readonly entries: FileEntry[];
    readonly linkAvailable: boolean;
  } | null>(null);

  const activePanel = activeId === "left" ? left : right;

  // Выделение — эксклюзивно на одну панель: как только активной становится одна
  // сторона (пользователь кликнул/начал выделять в ней), выделение
  // ПРОТИВОПОЛОЖНОЙ панели сбрасывается. Это исключает класс багов, когда
  // направленные операции (копирование/удаление/буфер обмена) видят «залипшее»
  // выделение в неактивной панели. Ставим `clearSelection` только если там
  // реально что-то выделено — иначе лишний ре-рендер и сброс якоря без нужды.
  // Клавиатурные/кликовые операции всегда работают с активной панелью, поэтому
  // сброс неактивной безопасен.
  const inactivePanel = activeId === "left" ? right : left;

  // Быстрый toggle в шапке стартует без открытия диалога, поэтому путь
  // текущей локальной панели должен обновляться на каждой навигации, а не
  // только при открытии диалога.
  useEffect(() => {
    if (duoleafLinkTargetRef === undefined) {
      return;
    }
    const activeLocal = activePanel.source.kind === "local" ? activePanel.path : null;
    duoleafLinkTargetRef.current =
      activeLocal ?? (inactivePanel.source.kind === "local" ? inactivePanel.path : initialPath);
  }, [duoleafLinkTargetRef, activePanel, inactivePanel, initialPath]);

  // ── Duoleaf Link (диалог «Устройство») ─────────────────────────────────────────
  // Дефолтная цель приёма: папка активной ЛОКАЛЬНОЙ панели; если активная
  // remote — локальная папка второй панели, иначе домашняя директория.
  // Персист используется только для сохранения явно применённого выбора,
  // а не как приоритетный дефолт: в поле всегда попадает текущий путь.
  const duoleafLinkInitialTarget = useMemo(() => {
    const activeLocal = activePanel.source.kind === "local" ? activePanel.path : null;
    if (activeLocal !== null) {
      return activeLocal;
    }
    const inactiveLocal = inactivePanel.source.kind === "local" ? inactivePanel.path : null;
    return inactiveLocal ?? initialPath;
    // Пересчёт только на открытие диалога: цель не должна «убегать» при
    // навигации панелей, пока диалог открыт.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duoleafLinkOpen, initialPath]);

  /**
   * История применённых целей на момент открытия. Один старый формат хранит
   * только последнюю цель — мигрируем её в начало списка без отдельной записи.
   */
  const duoleafLinkInitialTargetHistory = useMemo(() => {
    const history = loadDuoleafLinkTargetHistory(tabsStorage());
    const legacy = loadDuoleafLinkTarget(tabsStorage());
    if (legacy === null) {
      return history;
    }
    return [legacy, ...history.filter((path) => path !== legacy)].slice(
      0,
      DUOLEAF_LINK_TARGET_HISTORY_LIMIT,
    );
    // История тоже снимается один раз при открытии диалога.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duoleafLinkOpen]);

  /** Персист применённой цели Duoleaf Link (последний выбор переживает рестарт). */
  const onDuoleafLinkTargetApplied = useCallback((root: string) => {
    pushDuoleafLinkTargetHistory(tabsStorage(), root);
  }, []);

  /**
   * Папка приёма изменилась (uploadDone): перезагружаются локальные панели,
   * показывающие ту же папку. Корень приходит каноническим из backend —
   * трейлинг-слэш нормализуется перед сравнением.
   */
  const onDuoleafLinkEntriesChanged = useCallback(
    (dir: string) => {
      const normalize = (p: string): string => p.replace(/\/+$/, "") || "/";
      const target = normalize(dir);
      for (const panel of [left, right]) {
        if (panel.source.kind === "local" && normalize(panel.path) === target) {
          void panel.reload();
        }
      }
    },
    [left, right],
  );

  /** Листинг локальной директории для автодополнения пути цели Duoleaf Link. */
  const duoleafLinkListDir = useCallback(
    (dir: string) => deps.loadDir(LOCAL_SOURCE, dir),
    [deps],
  );

  // ── Живое обновление device-панелей (Duoleaf Link) ───────────────────────────
  // Событие `deviceDirListed` (телефон прислал снимок расшаренной папки)
  // перезагружает панели на phone-источнике: без этого панель, выбранная ДО
  // расшаривания, оставалась бы пустой до ручного пере-выбора источника.
  // Свежие панели достаются через ref: подписка живёт весь маунт, и замыкание
  // не должно зависеть от идентичности panel-объектов каждого рендера.
  const linkPanelsReloadRef = useRef<() => void>(() => {});
  useEffect(() => {
    linkPanelsReloadRef.current = () => {
      for (const panel of [left, right]) {
        if (panel.source.kind === "device") {
          void panel.reload();
        }
      }
    };
  });

  const listenLinkEvents = deps.listenLinkEvents;
  useEffect(() => {
    if (listenLinkEvents === undefined) {
      return;
    }
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listenLinkEvents((event) => {
      if (event.kind === "deviceDirListed") {
        linkPanelsReloadRef.current();
      }
    })
      .then((off) => {
        if (disposed) {
          off();
        } else {
          unlisten = off;
        }
      })
      .catch(() => {
        // Без подписки панели обновляются пере-выбором источника вручную.
      });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [listenLinkEvents]);
  const inactiveHasSelection = inactivePanel.selected.size > 0;
  const clearInactiveSelection = inactivePanel.clearSelection;
  useEffect(() => {
    if (inactiveHasSelection) {
      clearInactiveSelection();
    }
  }, [activeId, inactiveHasSelection, clearInactiveSelection]);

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

  // Трёхисходный вопрос «Сохранить перед закрытием?» для редактора F4 (save/
  // discard/cancel) через отдельный Promise-мост к ConfirmDialog с вторичной
  // кнопкой. Escape/оверлей на диалоге = cancel (остаться в редакторе).
  const confirmEditorClose = useCallback((): Promise<EditorCloseDecision> => {
    return new Promise((resolve) => {
      setPendingEditorClose({ resolve });
    });
  }, []);

  const promptName = deps.promptName ?? uiPrompt;
  const confirm = deps.confirm ?? uiConfirm;

  const openViewerFrom = useCallback(
    async (panel: PanelController, entry: FileEntry) => {
      if (entry.kind === "directory") {
        return;
      }
      const path = joinPath(panel.path, entry.name);
      const source = panel.source;
      setViewer({ name: entry.name, path, source, file: entry, content: null, error: null });
      try {
        const content = await deps.viewFile(source, path);
        setViewer({ name: entry.name, path, source, file: entry, content, error: null });
        recordRecentFile(source, path, "opened");
      } catch (e) {
        setViewer({
          name: entry.name,
          path,
          source,
          file: entry,
          content: null,
          error: fsErrorText(e, t),
        });
      }
    },
    [deps, t, recordRecentFile],
  );

  /** Просмотр записи активной панели (шорткаты и старые вызовы). */
  const openViewer = useCallback(
    async (entry: FileEntry): Promise<void> => openViewerFrom(activePanel, entry),
    [activePanel, openViewerFrom],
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

  // Права на запись в текущую директорию каждой панели — гейт кнопок
  // удаления/переименования/корзины. `null` (нет загрузчика, идёт загрузка,
  // ошибка) означает «неизвестно» → permissive, см. `lib/writeAccess`.
  const leftWriteCheck = useDirWriteCheck(deps.checkWriteAccess, leftSource, left.path);
  const rightWriteCheck = useDirWriteCheck(deps.checkWriteAccess, rightSource, right.path);
  const writeCheckOf = useCallback(
    (side: PanelId): DirWriteCheck | null => (side === "left" ? leftWriteCheck : rightWriteCheck),
    [leftWriteCheck, rightWriteCheck],
  );
  // Разрешают ли права изменять ВСЕ цели панели (одна недоступная цель
  // блокирует всю групповую операцию — безопаснее частичного сбоя).
  const canModifyIn = useCallback(
    (side: PanelId): boolean =>
      canModifyEntries(writeCheckOf(side), targetsOfPanel(panelOf(side))),
    [writeCheckOf, targetsOfPanel, panelOf],
  );
  // Создание записи зависит только от права записи в саму директорию; наличие
  // выделения/курсора для него не требуется, поэтому `canModifyIn` не подходит.
  const canCreateIn = useCallback(
    (side: PanelId): boolean => {
      const check = writeCheckOf(side);
      return check === null || check.writable;
    },
    [writeCheckOf],
  );

  // Сообщает об ошибке операции через onError (обычно toast). Ошибки операций
  // не должны ронять UI — перехватываются и репортятся единообразно. Ошибки
  // ФС (`FsError`) переводятся по коду, а не показываются техническим текстом
  // от ОС/сервера (см. `lib/fsErrorText`).
  const reportError = useCallback(
    (e: unknown) => {
      onError?.(fsErrorText(e, t));
    },
    [onError, t],
  );

  // Пытается открыть файл системным приложением по умолчанию. Возвращает
  // `true`, если вызов был сделан (включая случай, когда ассоциированное
  // приложение/открытие упало — ошибка уже показана), иначе `false`.
  const openWithDefaultFrom = useCallback(
    async (panel: PanelController, entry: FileEntry): Promise<boolean> => {
      const openFileWithDefault = deps.openFileWithDefault;
      if (
        openFileWithDefault === undefined ||
        panel.source.kind !== "local" ||
        !canOpenWithDefaultApp(entry)
      ) {
        return false;
      }
      const path = joinPath(panel.path, entry.name);
      try {
        await openFileWithDefault(panel.source, path);
        recordRecentFile(panel.source, path, "opened");
      } catch (e) {
        reportError(e);
      }
      return true;
    },
    [deps.openFileWithDefault, recordRecentFile, reportError],
  );

  /** Открывает диалог выбора приложения только для пути текущей машины. */
  const openApplicationPickerFrom = useCallback(
    (panel: PanelController, entry: FileEntry): void => {
      if (
        panel.source.kind !== "local" ||
        !canOpenWithApplication(entry)
      ) {
        return;
      }
      setApplicationPicker({
        name: entry.name,
        path: joinPath(panel.path, entry.name),
        source: panel.source,
        entryKind: entry.kind,
      });
    },
    [],
  );

  const applicationPickerDeps = useMemo(
    (): ApplicationPickerDeps | undefined =>
      deps.listApplications === undefined || deps.openFileWithApplication === undefined
        ? undefined
        : {
            list: deps.listApplications,
            open: (_path, applicationId) => {
              const picker = applicationPicker;
              if (picker === null) {
                return Promise.resolve();
              }
              const openFileWithApplication = deps.openFileWithApplication;
              if (openFileWithApplication === undefined) {
                return Promise.resolve();
              }
              return openFileWithApplication(
                picker.source,
                picker.path,
                applicationId,
              )
                .then(() => {
                  if (picker.entryKind !== "directory") {
                    recordRecentFile(picker.source, picker.path, "opened");
                  }
                })
                .catch((error: unknown) => {
                  reportError(error);
                });
            },
          },
    [
      deps.listApplications,
      deps.openFileWithApplication,
      applicationPicker,
      recordRecentFile,
      reportError,
    ],
  );

  // Общий обработчик активации файла: системное приложение — для local, если
  // провайдер открыт; встроенный просмотрщик — для remote/MTP и тестового DI.
  const openFileFrom = useCallback(
    async (panel: PanelController, entry: FileEntry): Promise<void> => {
      if (await openWithDefaultFrom(panel, entry)) {
        return;
      }
      await openViewer(entry);
    },
    [openWithDefaultFrom, openViewer],
  );

  // Передачи публикуют backend-событие `transfer://progress`; индикатор живёт
  // в менеджере, потому что один вызов F5/F6/DnD копирует несколько файлов.
  const transferHandlers = useMemo(
    (): CopyTransferHandlers => ({
      onStartBatch: (fileCount, move) => {
        setActiveTransfer({
          id: null,
          name: "",
          move,
          fileIndex: 1,
          fileCount,
          transferred: 0,
          total: null,
        });
      },
      onFileStart: (id, name, fileIndex, fileCount, move) => {
        setActiveTransfer({
          id,
          name,
          move,
          fileIndex,
          fileCount,
          transferred: 0,
          total: null,
        });
      },
      onProgress: (id, transferred, total) => {
        setActiveTransfer((current) =>
          current?.id === id ? { ...current, transferred, total } : current,
        );
      },
      onEnd: () => {
        setActiveTransfer(null);
      },
    }),
    [],
  );

  const cancelActiveTransfer = useCallback(async () => {
    const id = activeTransfer?.id;
    if (id === null || id === undefined) {
      return;
    }
    try {
      await deps.cancelTransfer?.(id);
    } catch (e) {
      reportError(e);
    }
  }, [activeTransfer, deps, reportError]);

  // Избранное — для кнопок в строках и пунктов контекстного меню «Добавить/
  // Удалить из закладок» (ПКМ по записи). Загружаются лениво при первом монтировании
  // и кэшируются локально; каждая мутация (add/remove) обновляет и backend, и
  // этот кэш, чтобы следующий ПКМ по той же записи сразу увидел актуальное
  // состояние без повторного round-trip к backend. `FavoritesDialog` читает
  // закладки отдельно (свой независимый список) — здесь нужен только текущий
  // снимок для решения «показать add или remove».
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  useEffect(() => {
    let cancelled = false;
    bookmarksService
      .listBookmarks()
      .then((list) => {
        if (!cancelled) {
          setBookmarks(list);
        }
      })
      .catch(() => {
        // Недоступность списка закладок не должна ронять панель — пункт
        // меню деградирует к «Добавить» (найдётся undefined), как если бы
        // закладок не было вовсе.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Переключает закладку для `target`: добавляет, если её ещё нет, иначе
  // удаляет существующую. Ошибка репортится через onError (как остальные
  // операции), успех/дубликат — через notify (toast, не error).
  const toggleBookmark = useCallback(
    async (
      target: BookmarkTarget,
      entryKind: Bookmark["entryKind"] = "directory",
    ): Promise<void> => {
      const existing = findBookmarkForTarget(bookmarks, target);
      try {
        if (existing !== undefined) {
          await bookmarksService.removeBookmark(existing.id);
          setBookmarks((cur) => cur.filter((b) => b.id !== existing.id));
          notify(t("bookmarks.remove", { name: existing.name }), "success");
          return;
        }
        const list = await bookmarksService.listBookmarks();
        const id = await bookmarksService.addBookmark(target, undefined, entryKind);
        // Backend идемпотентен: add для уже сохранённой цели возвращает id
        // существующей записи вместо дубликата. Совпадение
        // с id из списка, снятого непосредственно перед add — сигнал того,
        // что закладка добавилась кем-то параллельно (напр. другой панелью)
        // между рендером меню и кликом — редко, но не должно тихо молчать.
        const existingConcurrent = list.find((b) => b.id === id);
        if (existingConcurrent !== undefined) {
          notify(t("bookmarks.addDuplicate", { name: existingConcurrent.name }), "info");
          setBookmarks(list);
          return;
        }
        setBookmarks(await bookmarksService.listBookmarks());
        notify(t("bookmarks.add"), "success");
      } catch (e) {
        reportError(e);
      }
    },
    [bookmarks, notify, t, reportError],
  );

  /** Переключает избранное для объекта строки панели (каталог или файл). */
  const toggleFavoriteForEntry = useCallback(
    (target: BookmarkTarget, entryKind: "directory" | "file"): void => {
      void toggleBookmark(target, entryKind);
    },
    [toggleBookmark],
  );

  // Ошибка монтирования диска через DiskSelector (отклонённая авторизация,
  // устройство исчезло, демон UDisks2 недоступен) — ожидаемый сбой, не крах:
  // показываем toast-предупреждением (см. AGENTS.md), не error-репортом.
  const onDiskMountError = useCallback(
    (message: string) => {
      notify(message, "warning");
    },
    [notify],
  );

  // Открывает файл в редакторе F4. Только текстовые файлы: содержимое читается
  // через тот же `viewFile` (детект text/binary/image/toolarge на backend). Если
  // это не простой текст — открываем read-only во `FileViewer` + предупреждение
  // (правка бинарных/больших/картинок не поддерживается). Remote-источник тоже
  // деградирует в просмотр: запись доступна только для local (см. deps.writeFile).
  const openEditor = useCallback(
    async (entry: FileEntry) => {
      if (entry.kind === "directory") {
        return;
      }
      const path = joinPath(activePanel.path, entry.name);
      const source = activePanel.source;
      let content: ViewContent;
      try {
        content = await deps.viewFile(source, path);
      } catch (e) {
        reportError(e);
        return;
      }
      if (content.kind !== "text" || source.kind !== "local") {
        // Не редактируемый (бинарный/большой/изображение) или не-local: показываем
        // предупреждение и открываем read-only просмотр вместо редактора.
        notify(t("editor.notEditable", { name: entry.name }), "warning");
        setViewer({ name: entry.name, path, source, file: entry, content, error: null });
        return;
      }
      setEditor({ name: entry.name, path, source, initialText: content.text });
    },
    [deps, activePanel, reportError, notify, t],
  );

  // Сохранение из редактора: пишет содержимое через deps.writeFile, показывает
  // success-toast и перезагружает панели того же источника (обновить размер/mtime
  // в листинге). При ошибке промис отклоняется — FileEditor покажет её inline и
  // не закроется.
  const saveEditor = useCallback(
    async (text: string) => {
      if (editor === null) {
        return;
      }
      await deps.writeFile(editor.source, editor.path, text);
      notify(t("editor.saved", { name: editor.name }), "success");
      recordRecentFile(editor.source, editor.path, "edited");
      if (left.source.kind === editor.source.kind) {
        void left.reload();
      }
      if (right.source.kind === editor.source.kind) {
        void right.reload();
      }
      // Обновляем базовую линию, чтобы после сохранения флаг «изменено» сбросился.
      setEditor((prev) => (prev === null ? null : { ...prev, initialText: text }));
    },
    [editor, deps, notify, t, left, right, recordRecentFile],
  );

  // Переключение «Просмотр → Редактирование» по кнопке в FileViewer. Содержимое
  // уже загружено в состоянии просмотрщика (text), повторное чтение не нужно.
  // Кнопка показывается только для редактируемого файла (text + local), поэтому
  // здесь лишь defensive-проверка; при несоответствии — no-op.
  const editFromViewer = useCallback(() => {
    if (viewer === null || viewer.content === null || viewer.content.kind !== "text") {
      return;
    }
    if (!canEditInApp(viewer.file, viewer.source)) {
      return;
    }
    setEditor({
      name: viewer.name,
      path: viewer.path,
      source: viewer.source,
      initialText: viewer.content.text,
    });
    setViewer(null);
  }, [viewer]);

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
        pendingPathRef.current[side] = { source, path };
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

  // Список локальных дисков — один на менеджер (не per-панель: обе панели
  // видят одну и ту же локальную ФС), для группировки вкладок «хост + диск»
  // в usePanelTabs (см. lib/diskRoot.tabGroupKey) — без него вкладки на
  // разных локальных дисках смешивались бы в одном списке.
  const localDisks = useLocalDisks(deps.listDisks);

  // Персистенция сессии вкладок панели `side` (`settings/sessionStore`) — вызывается
  // `usePanelTabs` при каждом изменении состава/pinned/активной вкладки. `undefined`
  // (настройка выключена) отключает подписку эффекта внутри хука на изменения
  // (см. документацию параметра `onPersist` в `usePanelTabs`). Стабилизировано через
  // `useMemo` per-side (как `changeLeftSourceToPath`/`changeRightSourceToPath` ниже) —
  // иначе `usePanelTabs` получал бы новую ссылку колбэка на каждый рендер и его
  // persist-эффект перезапускался бы без реальной необходимости.
  const onPersistSessionFor = useCallback(
    (side: PanelId) =>
      restoreTabsOnStartup
        ? (session: SavedPanelSession): void => {
            savePanelSession(tabsStorage(), side, session);
          }
        : undefined,
    [restoreTabsOnStartup],
  );
  const onPersistLeftSession = useMemo(
    () => onPersistSessionFor("left"),
    [onPersistSessionFor],
  );
  const onPersistRightSession = useMemo(
    () => onPersistSessionFor("right"),
    [onPersistSessionFor],
  );

  // Вкладки директорий (folder tabs) — по одной панели вкладок на сторону.
  // «Живой» usePanel отражает активную вкладку; usePanelTabs хранит снимки
  // остальных и приводит живую панель к выбранной вкладке (F1). Список видимых
  // вкладок фильтруется по группе «хост + диск» текущей активной вкладки.
  // `leftInitialSession`/`rightInitialSession` (см. выше) — при их наличии
  // хук стартует НЕ с одной вкладки на `panel`, а с полным восстановленным
  // списком (все `hydrated: false`, реальный листинг ещё не загружен).
  const leftTabs = usePanelTabs(
    left,
    leftSource,
    changeLeftSourceToPath,
    localDisks,
    leftInitialSession ?? undefined,
    onPersistLeftSession,
  );
  const rightTabs = usePanelTabs(
    right,
    rightSource,
    changeRightSourceToPath,
    localDisks,
    rightInitialSession ?? undefined,
    onPersistRightSession,
  );
  const tabsOf = useCallback(
    (id: PanelId) => (id === "left" ? leftTabs : rightTabs),
    [leftTabs, rightTabs],
  );

  // Открывает директорию `entry` панели `side` в новой вкладке этой же
  // панели (средний клик по строке — см. FilePanel.onOpenInNewTab). Не меняет
  // выделение/текущую вкладку до открытия — просто добавляет новую и
  // активирует её (как newTab, но на конкретном пути).
  const openInNewTabFor = useCallback(
    (side: PanelId) =>
      (entry: FileEntry): void => {
        const panel = panelOf(side);
        setActiveId(side);
        tabsOf(side).openPathInNewTab(joinPath(panel.path, entry.name));
      },
    [panelOf, tabsOf],
  );

  // Применяет успешную смену источника панели `side` на `source`: если задан
  // `path`, использует changeSourceToPathFor (переход на конкретный путь после
  // перезагрузки листинга — открытие remote-цели из Hotlist/закладок с ДРУГИМ
  // источником, см. `openBookmarkTarget`); иначе — обычный `setSourceOf`
  // (переход на home, как в HostSelector).
  const applySourceChange = useCallback(
    (side: PanelId, source: PanelSource, path?: string): void => {
      // Источник применяется только после УСПЕШНОГО подключения (см.
      // `changeSource`/`confirmPendingHostKey`/`submitPendingPassword`), поэтому
      // здесь же снимается блокировка листинга, взведённая при восстановлении
      // сессии или отказе от bootstrap-подключения (см. `unverifiedRemoteRef`).
      unverifiedRemoteRef.current[side] = null;
      // Фиксируем путь панели ДО смены источника (первая загрузка нового
      // источника ещё не могла закоммитить путь — коммит только на успех),
      // чтобы `retryConnection` мог отличить «первая загрузка не удалась»
      // от «соединение оборвалось после успешной навигации» (см. ref).
      preSwitchPathRef.current[side] = panelOf(side).path;
      if (path !== undefined) {
        changeSourceToPathFor(side)(source, path);
      } else {
        setSourceOf(side, source);
      }
    },
    [changeSourceToPathFor, setSourceOf, panelOf],
  );

  // Смена источника панели `side` через HostSelector/UserSelector (или
  // Hotlist/закладки — см. `openBookmarkTarget`; или bootstrap-очередь
  // восстановления сохранённых remote-вкладок при старте, см.
  // `processBootstrapQueue` — тогда передан `onSettled`). Local — переключаем
  // немедленно (не требует подключения). Remote — двухфазный TOFU-флоу: если
  // deps.connect не предоставлен (DI-тест), переключаем сразу без
  // подключения; иначе сначала пробуем с trustUnknown=false — если host-key
  // требует подтверждения, показываем HostKeyPrompt; если аутентификация не
  // удалась (agent/ключ не сработали), показываем PasswordPrompt — прежде чем
  // менять источник панели. `path` (опционально) — целевой путь после смены
  // источника (для HostSelector не используется, только для
  // Hotlist/закладок/bootstrap). `source.user` (см. `UserSelector`), если
  // задан, передаётся как `userOverride` в `connect` — смена пользователя
  // того же alias открывает НЕЗАВИСИМУЮ сессию (см. `TransportManager`).
  // `onSettled`, если задан, вызывается СРАЗУ при немедленном успехе/local
  // (bootstrap продолжает со следующим элементом очереди без дожидания
  // диалога) — при показе HostKeyPrompt/PasswordPrompt он переносится в их
  // state и будет вызван позже, при разрешении конкретного диалога.
  const changeSource = useCallback(
    async (side: PanelId, source: PanelSource, path?: string, onSettled?: () => void) => {
      // phone-источник подключается мгновенно (без SSH-handshake).
      if (source.kind !== "remote" || deps.connect === undefined) {
        applySourceChange(side, source, path);
        onSettled?.();
        return;
      }
      const connectId = newConnectOperationId();
      connectingIdsRef.current[side] = connectId;
      setConnecting((cur) => ({ ...cur, [side]: { source, id: connectId } }));
      try {
        const result = await deps.connect(source.alias, false, source.user, connectId);
        // Отмена попытки: UI уже сброшен, поздний результат (в т.ч. успешный)
        // применять нельзя — пользователь мог успеть выбрать другой хост.
        if (connectingIdsRef.current[side] !== connectId) {
          return;
        }
        if (result.connected) {
          applySourceChange(side, source, path);
          onSettled?.();
          return;
        }
        if (result.hostKeyDecision !== null) {
          setPendingHostKey({
            side,
            alias: source.alias,
            decision: result.hostKeyDecision,
            ...(path !== undefined ? { path } : {}),
            ...(source.user !== undefined ? { userOverride: source.user } : {}),
            ...(onSettled !== undefined ? { onSettled } : {}),
          });
        } else if (result.needsPassword) {
          setPendingPassword({
            side,
            alias: source.alias,
            busy: false,
            error: null,
            ...(path !== undefined ? { path } : {}),
            ...(source.user !== undefined ? { userOverride: source.user } : {}),
            ...(onSettled !== undefined ? { onSettled } : {}),
          });
        } else {
          // Ни host-key-запроса, ни пароля не требуется, но и `connected`
          // не `true` — неожиданная форма результата (защитный случай);
          // продолжаем очередь, чтобы одна аномалия не заблокировала
          // остальные bootstrap-подключения навсегда.
          onSettled?.();
        }
      } catch (e) {
        reportError(e);
        onSettled?.();
      } finally {
        // Сбрасываем только «свою» попытку: если пользователь успел начать
        // новое подключение той же панели, его состояние не трогаем.
        if (connectingIdsRef.current[side] === connectId) {
          connectingIdsRef.current[side] = null;
          setConnecting((cur) => (cur[side]?.id === connectId ? { ...cur, [side]: null } : cur));
        }
      }
    },
    [deps, applySourceChange, reportError],
  );

  // Отмена активной попытки подключения (кнопка «Отмена» в бейдже панели):
  // сбрасываем попытку немедленно (панель возвращается к прежнему источнику),
  // backend-handshake прерывается через deps.cancelConnect (реестр токенов
  // `ssh_connect_cancel`). Сбой RPC отмены не влияет на корректность — поздний
  // результат попытки всё равно игнорируется stale-guard'ом в `changeSource`.
  const cancelConnecting = useCallback(
    (side: PanelId) => {
      const id = connectingIdsRef.current[side];
      if (id === null) {
        return;
      }
      connectingIdsRef.current[side] = null;
      setConnecting((cur) => (cur[side]?.id === id ? { ...cur, [side]: null } : cur));
      deps.cancelConnect?.(id).catch(() => undefined);
    },
    [deps],
  );

  // Смена SSH-пользователя сессии панели `side` через UserSelector: строит
  // remote-источник с тем же alias, но новым `user`, и прогоняет его через
  // тот же changeSource (TOFU/PasswordPrompt-флоу при необходимости — смена
  // пользователя может потребовать отдельной аутентификации). На local
  // UserSelector — только инфо-индикатор (задизейбленный триггер, popover не
  // открывается), onSelect оттуда не вызывается — этот guard всё равно
  // остаётся defensive no-op на случай прямого вызова.
  const changeUserFor = useCallback(
    (side: PanelId, source: PanelSource) =>
      (user: string): void => {
        if (source.kind !== "remote") {
          return;
        }
        void changeSource(side, { kind: "remote", alias: source.alias, user }, undefined);
      },
    [changeSource],
  );

  // Повторное подключение к remote-источнику панели `side` после сбоя
  // листинга (кнопка «Подключиться» в блоке ошибки {@link FilePanel} — см.
  // `FilePanel.onReconnect`). Типичный кейс: сессия сохранённой remote-вкладки
  // не пережила перезапуск приложения — пользователь отклонил/отменил
  // bootstrap-подключение при старте, и вкладка восстановлена «как есть»
  // (хост/пользователь/путь/pinned видны), но листинг заблокирован
  // (`unverifiedRemoteRef`) и вместо него показана ошибка.
  //
  // Прогоняет ТЕКУЩИЙ источник панели через обычный двухфазный
  // TOFU/password-флоу `changeSource`, передавая ТЕКУЩИЙ путь панели как
  // целевой: без него `resolveInitialPath` увёл бы панель на домашнюю
  // директорию удалённого пользователя, потеряв восстановленный путь вкладки.
  // Источник передаётся НОВЫМ объектом — та же ссылка не изменила бы state, и
  // эффект перезагрузки листинга в `usePanel` не сработал бы. No-op для
  // local-источника (кнопка для него не рендерится — defensive guard).
  const retryConnection = useCallback(
    (side: PanelId): void => {
      const panel = panelOf(side);
      const source = panel.source;
      if (source.kind !== "remote") {
        return;
      }
      const blocked = unverifiedRemoteRef.current[side];
      // Целевой путь:
      // 1) из состояния блокировки восстановленной сессии, если оно есть —
      //    там хранится именно восстановленный путь вкладки (сам `panel.path`
      //    при этом может указывать на стартовый `initialPath`, см.
      //    документацию `unverifiedRemoteRef`);
      // 2) иначе — текущий путь панели, но ТОЛЬКО если он изменился с момента
      //    последней смены источника: равенство с `preSwitchPathRef`
      //    означает, что первая загрузка нового источника не удалась и в
      //    `panel.path` всё ещё путь прежнего (напр. локального) источника.
      //    Отправлять его на remote-сервер как целевой нельзя — это
      //    повторяло бы баг «панель после подключения просит у сервера
      //    локальный путь соседней панели и отвечает „Путь не найден"». В
      //    этом случае целевой путь не задаём: `resolveInitialPath` снова
      //    вернёт home (или корень-фолбэк, или pending-путь вкладки/закладки).
      const preSwitchPath = preSwitchPathRef.current[side];
      void changeSource(
        side,
        { ...source },
        blocked?.path ?? (panel.path !== preSwitchPath ? panel.path : undefined),
      );
    },
    [panelOf, changeSource],
  );

  // Пользователь подтвердил TOFU-запрос (unknown/changed) — повторяем
  // подключение с trustUnknown=true (принимает и сохраняет ключ в
  // known_hosts). При успехе переключаем источник панели (на `path`, если
  // задан); если host-key принят, но аутентификация не удалась — показываем
  // PasswordPrompt. `onSettled` (см. `pendingHostKey.onSettled`) вызывается в
  // КАЖДОЙ финальной ветке (успех/переход в PasswordPrompt/ошибка) — но НЕ
  // при переходе в PasswordPrompt, если она сама уже несёт тот же
  // `onSettled` дальше (иначе bootstrap-очередь продолжилась бы ДО того, как
  // пользователь реально закончит с PasswordPrompt).
  const confirmPendingHostKey = useCallback(async () => {
    if (pendingHostKey === null || deps.connect === undefined) {
      setPendingHostKey(null);
      return;
    }
    const { side, alias, path, userOverride, onSettled } = pendingHostKey;
    setPendingHostKey(null);
    const source: RemoteSource = {
      kind: "remote",
      alias,
      ...(userOverride !== undefined ? { user: userOverride } : {}),
    };
    const connectId = newConnectOperationId();
    connectingIdsRef.current[side] = connectId;
    setConnecting((cur) => ({ ...cur, [side]: { source, id: connectId } }));
    try {
      const result = await deps.connect(alias, true, userOverride, connectId);
      if (connectingIdsRef.current[side] !== connectId) {
        return;
      }
      if (result.connected) {
        applySourceChange(side, source, path);
        onSettled?.();
      } else if (result.needsPassword) {
        setPendingPassword({
          side,
          alias,
          busy: false,
          error: null,
          ...(path !== undefined ? { path } : {}),
          ...(userOverride !== undefined ? { userOverride } : {}),
          ...(onSettled !== undefined ? { onSettled } : {}),
        });
      } else {
        onSettled?.();
      }
    } catch (e) {
      reportError(e);
      onSettled?.();
    } finally {
      if (connectingIdsRef.current[side] === connectId) {
        connectingIdsRef.current[side] = null;
        setConnecting((cur) => (cur[side]?.id === connectId ? { ...cur, [side]: null } : cur));
      }
    }
  }, [pendingHostKey, deps, applySourceChange, reportError]);

  const rejectPendingHostKey = useCallback(() => {
    pendingHostKey?.onSettled?.();
    setPendingHostKey(null);
  }, [pendingHostKey]);

  // Пользователь ввёл пароль в PasswordPrompt: сохраняем его в keychain
  // (deps.setPassword), затем повторяем connect с trustUnknown=true (host-key
  // для этого alias уже был принят на предыдущем шаге — Password-метод
  // цепочки теперь найдёт сохранённый пароль). Неверный пароль — сервер
  // снова вернёт needsPassword: true, диалог остаётся открытым с ошибкой
  // (позволяя попробовать другой пароль), а не закрывается с toast — поэтому
  // `onSettled` здесь НЕ вызывается при `needsPassword` (пользователь ещё не
  // закончил с этим диалогом), только при финальном исходе (успех/сбой/новый
  // host-key-запрос).
  const submitPendingPassword = useCallback(
    async (password: string) => {
      if (pendingPassword === null || deps.connect === undefined) {
        setPendingPassword(null);
        return;
      }
      const { side, alias, path, userOverride, onSettled } = pendingPassword;
      setPendingPassword((cur) => (cur === null ? null : { ...cur, busy: true, error: null }));
      const connectId = newConnectOperationId();
      connectingIdsRef.current[side] = connectId;
      try {
        if (deps.setPassword !== undefined) {
          await deps.setPassword(alias, password);
        }
        const result = await deps.connect(alias, true, userOverride, connectId);
        // Промпт закрыли, пока повторный connect был в полёте: поздний
        // результат применять нельзя — и панель не переключать, и не оживлять
        // закрытый промпт setPendingPassword-ом.
        if (connectingIdsRef.current[side] !== connectId) {
          return;
        }
        if (result.connected) {
          applySourceChange(
            side,
            { kind: "remote", alias, ...(userOverride !== undefined ? { user: userOverride } : {}) },
            path,
          );
          setPendingPassword(null);
          onSettled?.();
          return;
        }
        if (result.needsPassword) {
          setPendingPassword({
            side,
            alias,
            busy: false,
            error: t("passwordPrompt.authFailed"),
            ...(path !== undefined ? { path } : {}),
            ...(userOverride !== undefined ? { userOverride } : {}),
            ...(onSettled !== undefined ? { onSettled } : {}),
          });
          return;
        }
        // host-key внезапно снова требует подтверждения (напр. сменился
        // между попытками) — переключаемся на TOFU-флоу вместо зависания.
        setPendingPassword(null);
        if (result.hostKeyDecision !== null) {
          setPendingHostKey({
            side,
            alias,
            decision: result.hostKeyDecision,
            ...(path !== undefined ? { path } : {}),
            ...(userOverride !== undefined ? { userOverride } : {}),
            ...(onSettled !== undefined ? { onSettled } : {}),
          });
        } else {
          onSettled?.();
        }
      } catch (e) {
        // Сбой сохранения пароля / повторного подключения переводится по коду
        // (`sshAuthFailed`, `sshHostNotFound`, ошибки ФС), а не показывается
        // техническим текстом от ОС/чужой библиотеки. Диалог остаётся открытым
        // с ошибкой (как и needsPassword) — onSettled НЕ вызывается здесь.
        setPendingPassword({
          side,
          alias,
          busy: false,
          error: fsErrorText(e, t),
          ...(path !== undefined ? { path } : {}),
          ...(userOverride !== undefined ? { userOverride } : {}),
          ...(onSettled !== undefined ? { onSettled } : {}),
        });
      } finally {
        if (connectingIdsRef.current[side] === connectId) {
          connectingIdsRef.current[side] = null;
        }
      }
    },
    [pendingPassword, deps, applySourceChange, t],
  );

  const cancelPendingPassword = useCallback(() => {
    const { side } = pendingPassword ?? {};
    pendingPassword?.onSettled?.();
    setPendingPassword(null);
    // Если retry-connect ещё в полёте — отменяем и его (тот же механизм, что
    // у бейджа подключения; state-сброс — no-op, бейдж тут не показывается).
    if (side !== undefined) {
      cancelConnecting(side);
    }
  }, [pendingPassword, cancelConnecting]);

  // Ref на актуальную версию `processBootstrapQueue` — нужен, чтобы функция
  // могла рекурсивно вызвать САМА СЕБЯ через `onSettled`-колбэк, переданный в
  // `changeSource`, не создавая цикл объявления (`processBootstrapQueue`
  // не может ссылаться на переменную с тем же именем до её объявления).
  // Обновляется эффектом (не в теле рендера — мутация ref во время рендера
  // запрещена, `react-hooks/refs`), поэтому колбэк, зафиксированный в
  // замыкании `onSettled` до обновления ref, всё равно вызовет актуальную
  // версию к моменту фактического обращения (после await внутри `changeSource`).
  const processBootstrapQueueRef = useRef<() => void>(() => {});

  // Обрабатывает СЛЕДУЮЩИЙ элемент bootstrap-очереди (`bootstrapQueueRef`,
  // заполненной один раз при монтировании из активных вкладок сохранённых
  // сессий — см. документацию `bootstrapQueueRef` выше). Строго
  // последовательно: `pendingHostKey`/`pendingPassword` — синглтон-состояние,
  // поэтому одновременно может обрабатываться только один хост (максимум 2
  // диалога подряд — по одному на панель). Каждый элемент прогоняется через
  // ОБЫЧНЫЙ `changeSource` (тот же двухфазный TOFU/password-флоу, что и
  // HostSelector) с `path` элемента и колбэком `onSettled`, который убирает
  // текущий элемент из очереди и рекурсивно обрабатывает следующий —
  // независимо от исхода (успех/отклонение/ошибка), см. документацию
  // `changeSource`'s `onSettled` параметра и `pendingHostKey.onSettled`.
  const processBootstrapQueue = useCallback((): void => {
    const [next, ...rest] = bootstrapQueueRef.current;
    if (next === undefined) {
      return;
    }
    bootstrapQueueRef.current = rest;
    // Копия объекта источника, а не та же ссылка: `leftSource`/`rightSource`
    // уже инициализированы ИМЕННО этим объектом (из сохранённой сессии), и
    // `setSourceOf` с той же ссылкой не изменил бы state — эффект перезагрузки
    // листинга в `usePanel` не сработал бы, и панель осталась бы с ошибкой
    // блокировки, несмотря на успешно установленную сессию.
    void changeSource(next.side, { ...next.source }, next.path, () =>
      processBootstrapQueueRef.current(),
    );
  }, [changeSource]);

  useEffect(() => {
    processBootstrapQueueRef.current = processBootstrapQueue;
  }, [processBootstrapQueue]);

  // Запускает bootstrap-очередь РОВНО ОДИН РАЗ при монтировании (пустой массив
  // зависимостей корректен: обращение идёт через `processBootstrapQueueRef`,
  // а не напрямую к `processBootstrapQueue` — линтер не требует его в deps.
  // Повторный запуск очереди при смене `changeSource`/`deps` был бы неверен —
  // очередь уже частично/полностью обработана к этому моменту,
  // `bootstrapQueueRef.current` — источник истины о том, что осталось).
  // Эффект, а не вызов в теле рендера — synchronization с внешней системой
  // (открытие SSH-сессий), допустимое использование эффекта.
  useEffect(() => {
    processBootstrapQueueRef.current();
  }, []);

  // Открывает запись Hotlist/закладки (`target`) в АКТИВНОЙ панели —
  // консистентно с SearchHit (навигация в текущей активной
  // вкладке, см. docs/plans/tc-parity-ui.md). Если целевой источник совпадает
  // с текущим источником активной панели — просто переход по пути; если
  // отличается (напр. закладка на другой remote-хост, или local↔remote) —
  // полная смена источника через `changeSource` (тот же двухфазный
  // TOFU/PasswordPrompt-флоу, что и HostSelector), с переходом на `target.path`
  // после успешного подключения.
  const openBookmarkTarget = useCallback(
    (target: BookmarkTarget): void => {
      const targetSource = sourceOfTarget(target);
      const panel = activePanel;
      if (sameSource(targetSource, panel.source)) {
        void panel.navigateTo(target.path);
        return;
      }
      void changeSource(activeId, targetSource, target.path);
    },
    [activePanel, activeId, changeSource],
  );

  // Открывает файл из вкладки «Недавние файлы» Hotlist в просмотрщике по цели
  // (source + путь файла), независимо от активной панели — как `openViewer`, но
  // из готового пути, а не записи под курсором. Записывает файл в недавние.
  const openFileByTarget = useCallback(
    (target: BookmarkTarget): void => {
      const source = sourceOfTarget(target);
      const name = baseName(target.path);
      const file: EditableFileRef = { name, kind: "file", size: null };
      setViewer({ name, path: target.path, source, file, content: null, error: null });
      void deps
        .viewFile(source, target.path)
        .then((content) => {
          setViewer({ name, path: target.path, source, file, content, error: null });
          recordRecentFile(source, target.path, "opened");
        })
        .catch((e: unknown) => {
          setViewer({
            name,
            path: target.path,
            source,
            file,
            content: null,
            error: e instanceof Error ? e.message : String(e),
          });
        });
    },
    [deps, recordRecentFile],
  );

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
        await deps.copyEntries(
          from.source,
          to.source,
          from.path,
          to.path,
          entries,
          move,
          transferHandlers,
        );
        if (move) {
          for (const entry of entries) {
            if (entry.kind !== "directory") {
              recordRecentFile(to.source, joinPath(to.path, entry.name), "moved");
            }
          }
        }
        await to.reload();
        if (move) {
          await from.reload();
        }
      } catch (e) {
        reportError(e);
      }
    },
    [deps, panelOf, otherOf, targetsOfPanel, reportError, transferHandlers, recordRecentFile],
  );

  // Копирование/вырезание цели панели `id` во внутренний буфер обмена
  // (Ctrl+C / Ctrl+X / контекстное меню). Пустая цель — no-op (буфер не
  // трогаем). Записи и директория-источник фиксируются на момент вызова.
  const clipboardCopyFrom = useCallback(
    (id: PanelId, mode: "copy" | "cut") => {
      const panel = panelOf(id);
      const entries = targetsOfPanel(panel);
      if (entries.length === 0) {
        return;
      }
      setClipboard({ source: panel.source, dir: panel.path, entries, mode });
    },
    [panelOf, targetsOfPanel],
  );

  // Вставка буфера в директорию панели `id` (Ctrl+V / контекстное меню).
  // Переиспользует `deps.copyEntries` (тот же путь, что F5/F6 и DnD). `cut`
  // выполняет перемещение (move=true), `copy` — копирование. Вставка cut в ту
  // же директорию того же источника — no-op (перемещать некуда); вставка copy
  // туда же создаёт дубликат (backend сам не перезапишет — имена совпадут, но
  // это ответственность backend/пользователя, как и при F5 в ту же папку).
  // После успешного cut буфер очищается и перечитываются все видимые панели,
  // чьи (source, dir) совпадают с источником или приёмником. copy оставляет
  // буфер (можно вставлять многократно).
  const pasteInto = useCallback(
    async (id: PanelId) => {
      const clip = clipboard;
      if (clip === null) {
        return;
      }
      const to = panelOf(id);
      const move = clip.mode === "cut";
      const samePlace = sameSource(clip.source, to.source) && clip.dir === to.path;
      if (move && samePlace) {
        return;
      }
      try {
        await deps.copyEntries(
          clip.source,
          to.source,
          clip.dir,
          to.path,
          clip.entries,
          move,
          transferHandlers,
        );
        if (move) {
          for (const entry of clip.entries) {
            if (entry.kind !== "directory") {
              recordRecentFile(to.source, joinPath(to.path, entry.name), "moved");
            }
          }
        }
        // Перечитываем обе стороны, если их текущий вид совпадает с приёмником
        // (появились новые записи) или с источником cut (записи исчезли).
        for (const panel of [left, right]) {
          const isTarget = sameSource(panel.source, to.source) && panel.path === to.path;
          const isCutSource =
            move && sameSource(panel.source, clip.source) && panel.path === clip.dir;
          if (isTarget || isCutSource) {
            await panel.reload();
          }
        }
        if (move) {
          setClipboard(null);
        }
      } catch (e) {
        reportError(e);
      }
    },
    [clipboard, deps, panelOf, left, right, reportError, transferHandlers, recordRecentFile],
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
          if (entry.kind !== "directory") {
            recordRecentFile(panel.source, joinPath(panel.path, entry.name), "deleted");
          }
        }
        await panel.reload();
      } catch (e) {
        reportError(e);
      }
    },
    [deps, panelOf, targetsOfPanel, confirm, t, reportError, recordRecentFile],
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
          if (entry.kind !== "directory") {
            recordRecentFile(panel.source, joinPath(panel.path, entry.name), "deleted");
          }
        }
        await panel.reload();
      } catch (e) {
        const message = fsErrorText(e, t);
        reportError(new Error(t("panel.trash.unsupported", { message })));
      }
    },
    [deps, panelOf, targetsOfPanel, confirm, t, reportError, recordRecentFile],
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

  // Открывает диалог группового переименования (Multi-Rename Tool) для
  // конкретной панели/записей — используется и клавиатурным шорткатом
  // (Ctrl+M, всегда активная панель), и контекстным меню (панель/запись под
  // курсором ПКМ, не обязательно активная). Доступен и для одной записи (как
  // в Total Commander).
  const openMultiRenameFor = useCallback(
    (panel: PanelController, entries: readonly FileEntry[]) => {
      if (entries.length === 0) {
        return;
      }
      // Полный листинг директории на момент открытия — нужен плану для
      // детекции конфликта с записями, не входящими в выделение (иначе
      // MultiRenameDialog.buildRenamePlan видит только entries и может
      // построить план, тихо перезаписывающий соседний файл при выполнении).
      const siblingNames = new Set(panel.entries.map((e) => e.name));
      setMultiRenameState({ panel, entries, siblingNames });
    },
    [],
  );

  // Выполняет пары переименования, накопленные MultiRenameDialog (уже в
  // безопасном порядке — см. planSafeExecutionOrder). Порядок ВАЖЕН: более
  // поздние пары могут зависеть от успеха более ранних (напр. в свопе a↔b
  // шаг 2 "b→a" рассчитывает, что имя "a" уже освобождено шагом 1 "a→temp").
  // Поэтому при первой же ошибке цикл ОСТАНАВЛИВАЕТСЯ, а не продолжает —
  // backend `rename()` молча перезаписывает существующую цель, и продолжение
  // после сбоя зависимого шага рискует затереть данные вместо явной ошибки.
  // Независимые (не связанные цепочкой) переименования просто не попадут в
  // оставшуюся часть последовательности и потребуют повторного запуска —
  // это безопасный компромисс по сравнению с тихой перезаписью.
  const runMultiRename = useCallback(
    async (pairs: readonly RenamePair[]) => {
      if (multiRenameState === null) {
        return;
      }
      const { panel } = multiRenameState;
      const failures: string[] = [];
      for (const pair of pairs) {
        try {
          await deps.renamePath(
            panel.source,
            joinPath(panel.path, pair.from),
            joinPath(panel.path, pair.to),
          );
        } catch (e) {
          const message = fsErrorText(e, t);
          failures.push(t("multiRename.errorFor", { name: pair.from, message }));
          break;
        }
      }
      await panel.reload();
      for (const failure of failures) {
        onError?.(failure);
      }
    },
    [multiRenameState, deps, t, onError],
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
  const runOpenMultiRename = useCallback(
    () => openMultiRenameFor(activePanel, targetsOf()),
    [openMultiRenameFor, activePanel, targetsOf],
  );
  // Ctrl+A: выделяет все записи активной панели (шорткат ОС-проводников).
  const runSelectAll = useCallback(() => activePanel.selectAll(), [activePanel]);

  // Обёртки буфера обмена «из активной панели» для клавиатурных шорткатов.
  const runClipCopy = useCallback(
    () => clipboardCopyFrom(activeId, "copy"),
    [clipboardCopyFrom, activeId],
  );
  const runClipCut = useCallback(
    () => clipboardCopyFrom(activeId, "cut"),
    [clipboardCopyFrom, activeId],
  );
  const runClipPaste = useCallback(() => pasteInto(activeId), [pasteInto, activeId]);

  /**
   * Восстановление «полной» подсветки панели при смене фокуса (Tab/Ctrl+
   * стрелки). Панель может остаться с «голым» курсором (обводка без заливки):
   * выделение неактивной панели сбрасывается при переключении, а после
   * навигации loadPath очищает выделение, сохраняя курсор. Панель с выделением
   * не трогаем; курсор без выделения заполняем; без видимого курсора —
   * первая видимая строка: «..» в режиме списка (путь не корень), иначе
   * первая запись.
   */
  const ensureFocusCursor = useCallback(
    (target: PanelController): void => {
      if (target.selected.size > 0) {
        return;
      }
      const hasUpRow =
        viewMode === "list" &&
        !isRoot(target.path) &&
        !target.sortedEntries.some((e) => e.name === PARENT_DIR_NAME);
      const cursor = target.cursor;
      const cursorVisible =
        cursor !== null &&
        (cursor === PARENT_DIR_NAME ? hasUpRow : target.sortedEntries.some((e) => e.name === cursor));
      if (cursorVisible) {
        // Курсор уже на видимой строке — сохраняем позицию и добавляем заливку
        // (в Set выделения «..» не попадает, ей заливку даёт сам ряд).
        if (cursor === PARENT_DIR_NAME) {
          target.clearSelection();
        } else {
          target.selectOnly(cursor);
        }
        return;
      }
      const first = hasUpRow ? PARENT_DIR_NAME : target.sortedEntries[0]?.name;
      if (first === undefined) {
        return;
      }
      target.setCursor(first);
      if (first === PARENT_DIR_NAME) {
        // «..» не выбирается (как и при стрелочной навигации на неё) — только
        // подсветка курсора, выделение не трогаем.
        target.clearSelection();
      } else {
        target.selectOnly(first);
      }
    },
    [viewMode],
  );

  // Переключение фокуса на другую панель (Tab и кнопка/шорткат switchPanel):
  // активируем её и подсвечиваем первую строку, если там нечего подсвечивать.
  const switchPanelFocus = useCallback(
    () => {
      const target = activeId === "left" ? right : left;
      setActiveId(activeId === "left" ? "right" : "left");
      ensureFocusCursor(target);
    },
    [activeId, left, right, ensureFocusCursor],
  );

  const runView = useCallback(async () => {
    const entries = targetsOf();
    const file = entries.find((e) => e.kind !== "directory");
    if (file) {
      await openViewer(file);
    }
  }, [targetsOf, openViewer]);

  // F4: редактирование первого не-директория цели активной панели.
  const runEdit = useCallback(async () => {
    const entries = targetsOf();
    const file = entries.find((e) => e.kind !== "directory");
    if (file) {
      await openEditor(file);
    }
  }, [targetsOf, openEditor]);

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

  // Открывает диалог свойств для записи — результата поиска (пункт «Свойства»
  // контекстного меню SearchDialog). В отличие от openPropertiesFor (панель),
  // для хита нет готового FileEntry из листинга — читаем метаданные точечно
  // через lstat (без следования по симлинку, как в панели).
  const openPropertiesForHit = useCallback(
    async (hit: SearchHit): Promise<void> => {
      const source = activePanel.source;
      const entry = await deps.statPath(source, hit.path).catch((e: unknown) => {
        reportError(e);
        return null;
      });
      if (entry === null) {
        return;
      }
      let symlinkTarget: string | null = null;
      if (entry.kind === "symlink") {
        symlinkTarget = await deps.readLink(source, hit.path).catch(() => null);
      }
      setPropsState({ entry, path: hit.path, source, symlinkTarget });
      setSearchOpen(false);
    },
    [activePanel, deps, reportError],
  );

  // Диалоги архивации для конкретной панели — используется и клавиатурным
  // шорткатом (всегда активная панель), и контекстным меню (панель под ПКМ,
  // не обязательно активная).
  const runArchive = useCallback(
    (panel: PanelController = activePanel) => {
      if (!supportsArchive(panel.source)) {
        return;
      }
      const entries = targetsOfPanel(panel);
      if (entries.length === 0) {
        return;
      }
      const sources: ArchiveSource[] = entries.map((e) => ({
        name: e.name,
        path: joinPath(panel.path, e.name),
      }));
      setArchiveState({ panel, mode: { kind: "create", sources } });
    },
    [targetsOfPanel, activePanel],
  );

  const runExtract = useCallback(
    (panel: PanelController = activePanel, entry?: FileEntry) => {
      if (!supportsArchive(panel.source)) {
        return;
      }
      const archive =
        entry !== undefined && isSupportedArchiveName(entry.name)
          ? entry
          : targetsOfPanel(panel).find(
              (e) => e.kind !== "directory" && isSupportedArchiveName(e.name),
            );
      if (!archive) {
        return;
      }
      setArchiveState({
        panel,
        mode: {
          kind: "extract",
          archivePath: joinPath(panel.path, archive.name),
          archiveName: archive.name,
        },
      });
    },
    [targetsOfPanel, activePanel],
  );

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

  // Свойства текущей директории панели: `statPath` читает метаданные точечно,
  // как для результата поиска. Ошибка не ломает панель и показывается toast-ом.
  const openDirectoryProperties = useCallback(
    async (panel: PanelController): Promise<void> => {
      const entry = await deps.statPath(panel.source, panel.path).catch((e: unknown) => {
        reportError(e);
        return null;
      });
      if (entry === null) {
        return;
      }
      let symlinkTarget: string | null = null;
      if (entry.kind === "symlink") {
        symlinkTarget = await deps.readLink(panel.source, panel.path).catch(() => null);
      }
      setPropsState({ entry, path: panel.path, source: panel.source, symlinkTarget });
    },
    [deps, reportError],
  );

  // Открывает системный терминал по произвольному пути панели. Общая точка
  // для меню фона (текущая директория) и меню директории (её полный путь).
  const openTerminalForPath = useCallback(
    (path: string): void => {
      const openTerminal = deps.openTerminal;
      if (openTerminal === undefined) {
        return;
      }
      void openTerminal(path).catch(reportError);
    },
    [deps.openTerminal, reportError],
  );

  // Копирует готовый путь в системный буфер обмена. Ошибка записи в буфер
  // (напр. нет разрешения ОС) репортится тем же каналом, что и файловые
  // операции; успех показывает success-toast (см. editor.saved).
  const copyPathToClipboard = useCallback(
    async (path: string): Promise<void> => {
      if (deps.copyToClipboard === undefined) {
        return;
      }
      try {
        await deps.copyToClipboard(path);
        notify(t("contextMenu.pathCopied"), "success");
      } catch (e) {
        reportError(e);
      }
    },
    [deps, notify, reportError, t],
  );

  // Копирует полный путь записи (панель + имя) — пункт контекстного меню
  // «Копировать полный путь». Для фона используется `copyPathToClipboard`.
  const copyPathFor = useCallback(
    async (panel: PanelController, entry: FileEntry) => {
      await copyPathToClipboard(joinPath(panel.path, entry.name));
    },
    [copyPathToClipboard],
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
        editor !== null ||
        propsState !== null ||
        searchOpen ||
        hotlistOpen ||
        archiveState !== null ||
        multiRenameState !== null ||
        pendingPrompt !== null ||
        pendingConfirm !== null ||
        pendingEditorClose !== null
      ) {
        return; // модалы перехватывают свои клавиши
      }
      if (isEditableTarget(e.target)) {
        return; // фокус в строке пути/поле ввода — не перехватываем шорткаты
      }
      // Навигация курсором стрелками (без Ctrl/Alt). Обычные стрелки двигают
      // курсор и заменяют выделение; Shift+стрелки расширяют выделение. Скролл
      // видимой области к позиции курсора делает сама панель (FilePanel).
      // В режиме плиток (tilesSmall/tilesLarge) работают все четыре стрелки:
      // Left/Right — на соседнюю плитку, Up/Down — на строку сетки (число
      // колонок меряется по факту раскладки DOM активной панели); в
      // списке/дереве Left/Right не привязаны (моделируют одномерный порядок).
      const isArrow =
        e.key === "ArrowDown" ||
        e.key === "ArrowUp" ||
        e.key === "ArrowLeft" ||
        e.key === "ArrowRight";
      if (isArrow && !e.altKey && !e.ctrlKey && !e.metaKey) {
        const isTiles = viewMode === "tilesSmall" || viewMode === "tilesLarge";
        if (!isTiles && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
          return;
        }
        e.preventDefault();
        const direction =
          e.key === "ArrowDown"
            ? "down"
            : e.key === "ArrowUp"
              ? "up"
              : e.key === "ArrowRight"
                ? "right"
                : "left";
        const columns = isTiles
          ? columnsForTileGrid(
              document.querySelector<HTMLElement>(`[data-testid="panel-tiles-${activeId}"]`),
            )
          : 1;
        // Строка «..» отрисована только в режиме списка (плитки/дерево её не
        // показывают), поэтому курсор может вставать на неё только там.
        activePanel.moveCursor(direction, e.shiftKey, columns, !isTiles);
        return;
      }
      // Enter — активация записи под курсором (эквивалент двойного клика):
      // «..» — на уровень вверх, директория — переход внутрь, файл — открытие
      // (системное приложение или встроенный просмотрщик). Только обычный
      // Enter: Alt+Enter — «Свойства» (keymap), модифицированные Enter не
      // перехватываем.
      if (e.key === "Enter" && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        const cursor = activePanel.cursor;
        if (cursor === null) {
          return;
        }
        e.preventDefault();
        if (cursor === PARENT_DIR_NAME && !isRoot(activePanel.path)) {
          void activePanel.navigateUp();
          return;
        }
        const entry = activePanel.entries.find((x) => x.name === cursor);
        if (entry === undefined) {
          return;
        }
        if (entry.kind === "directory") {
          void activePanel.navigateInto(entry);
        } else {
          void openFileFrom(activePanel, entry);
        }
        return;
      }
      const action = actionForEvent(
        keymap,
        e.key,
        e.altKey,
        e.shiftKey,
        e.ctrlKey || e.metaKey,
        e.code,
      );
      if (action === null) {
        return;
      }
      if (requiresTarget(action) && targetsOf().length === 0) {
        return;
      }
      // F3 повторяет доступность кнопки «Просмотр»: заведомо неподдерживаемый
      // формат остаётся для системного приложения, а не уходит в hex-превью.
      if (action === "view") {
        const file = targetsOf().find((entry) => entry.kind !== "directory");
        if (file === undefined || !canViewInApp(file)) {
          return;
        }
      }
      // F4 повторяет доступность кнопки «Редактировать»: редактор работает
      // только с локальным текстом.
      if (action === "edit") {
        const file = targetsOf().find((entry) => entry.kind !== "directory");
        if (file === undefined || !canEditInApp(file, activePanel.source)) {
          return;
        }
      }
      // Тот же гейт по правам, что у кнопок тулбара/F-bar/контекстного меню:
      // клавиша и кнопка — одно действие (`runDelete`/`runTrash`/`runRename`),
      // поэтому F8 не должен выполнять то, что кнопка показывает недоступным.
      // Проверка идёт по АКТИВНОЙ панели — шорткаты всегда работают над ней.
      if (requiresWritableParent(action) && !canModifyIn(activeId)) {
        // preventDefault не вызываем: действие не наше — пусть клавиша ведёт
        // себя как непривязанная, а не «съедается» молча.
        return;
      }
      e.preventDefault();
      switch (action) {
        case "view":
          void runView();
          break;
        case "edit":
          void runEdit();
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
        case "switchPanel":
          // Tab — переключить фокус на другую панель (стандарт TC/FAR/MC).
          switchPanelFocus();
          break;
        case "focusLeftPanel":
          // Ctrl+Left — направленный переход в левую панель.
          setActiveId("left");
          ensureFocusCursor(left);
          break;
        case "focusRightPanel":
          // Ctrl+Right — направленный переход в правую панель.
          setActiveId("right");
          ensureFocusCursor(right);
          break;
        case "multiRename":
          // Ctrl+M — групповое переименование (Multi-Rename Tool) для цели
          // активной панели.
          runOpenMultiRename();
          break;
        case "clipCopy":
          // Ctrl+C — копировать цель активной панели в буфер обмена.
          runClipCopy();
          break;
        case "clipCut":
          // Ctrl+X — вырезать цель активной панели в буфер обмена.
          runClipCut();
          break;
        case "clipPaste":
          // Ctrl+V — вставить буфер в текущую директорию активной панели.
          void runClipPaste();
          break;
        case "hotlist":
          // Ctrl+D — Directory Hotlist (быстрый доступ к закладкам/истории).
          openHotlist();
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    viewer,
    editor,
    propsState,
    searchOpen,
    hotlistOpen,
    openHotlist,
    archiveState,
    multiRenameState,
    pendingPrompt,
    pendingConfirm,
    pendingEditorClose,
    targetsOf,
    runView,
    runEdit,
    runCopyOrMove,
    runMkdir,
    runDelete,
    runTrash,
    runRename,
    runProperties,
    runArchive,
    runExtract,
    runSelectAll,
    runOpenMultiRename,
    runClipCopy,
    runClipCut,
    runClipPaste,
    openFileFrom,
    activePanel,
    left,
    right,
    switchPanelFocus,
    ensureFocusCursor,
    tabsOf,
    activeId,
    viewMode,
    keymap,
    canModifyIn,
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
        onSearch: () => {
          // Активируем панель `side`, чтобы диалог поиска (рендерится ниже от
          // `activePanel`) взял её путь корнем обхода — поиск всегда идёт от
          // директории панели, чья кнопка нажата, а не от прежде активной.
          setActiveId(side);
          setSearchOpen(true);
        },
        hasTarget: targetsOfPanel(panel).length > 0,
        canModify: canModifyIn(side),
      };
    },
    [mkdirIn, copyOrMoveFrom, deleteIn, renameIn, targetsOfPanel, panelOf, canModifyIn],
  );

  const leftActions = actionsFor("left");
  const rightActions = actionsFor("right");

  // Действия строки функциональных клавиш (F-bar) — «из активной панели»,
  // переиспользуют те же run*/обработчики, что и клавиатурные шорткаты (без
  // дублирования логики, тот же свитч действий, что и в useEffect ниже).
  // Полная карта по ВСЕМ PanelAction — какие из них реально показываются
  // кнопками, решает настраиваемый `functionKeyBarActions` (см. рендер).
  const functionKeyActions: FunctionKeyActions = {
    view: () => void runView(),
    edit: () => void runEdit(),
    copy: () => void runCopyOrMove(false),
    move: () => void runCopyOrMove(true),
    mkdir: () => void runMkdir(),
    delete: () => void runDelete(),
    trash: () => void runTrash(),
    rename: () => void runRename(),
    up: () => void activePanel.navigateUp(),
    refresh: () => void activePanel.reload(),
    properties: () => void runProperties(),
    search: () => setSearchOpen(true),
    archive: () => runArchive(),
    extract: () => runExtract(),
    selectAll: () => runSelectAll(),
    filter: () => activePanel.requestFilterFocus(),
    newTab: () => tabsOf(activeId).newTab(),
    closeTab: () => tabsOf(activeId).closeTab(tabsOf(activeId).activeTabId),
    nextTab: () => tabsOf(activeId).nextTab(),
    switchPanel: switchPanelFocus,
    focusLeftPanel: () => setActiveId("left"),
    focusRightPanel: () => setActiveId("right"),
    multiRename: () => runOpenMultiRename(),
    clipCopy: () => runClipCopy(),
    clipCut: () => runClipCut(),
    clipPaste: () => void runClipPaste(),
    hotlist: openHotlist,
  };
  const functionKeyBarHasTarget = targetsOf().length > 0;
  const functionKeyBarViewTarget = targetsOf().find((entry) => entry.kind !== "directory");
  const functionKeyBarCanView =
    functionKeyBarViewTarget !== undefined && canViewInApp(functionKeyBarViewTarget);
  const functionKeyBarCanEdit =
    functionKeyBarViewTarget !== undefined &&
    canEditInApp(functionKeyBarViewTarget, activePanel.source);
  // Гейт delete/trash/rename в F-bar — по правам активной панели.
  const functionKeyBarCanModify = canModifyIn(activeId);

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
  // индикатор свободного места в верхней строке `.topBar` не отображается).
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
  // Значения свободного/общего места (рендерятся в `.topBar`, справа —
  // индикатор поднят из FilePanel в общую строку хост/user/disk-селекторов,
  // см. docs/ui-conventions.md — «Двухпанельный менеджер»).
  const leftUsage = useDiskUsage(leftDiskUsage, left.path);
  const rightUsage = useDiskUsage(rightDiskUsage, right.path);

  // Источник верхней полосы панели: во время подключения (TOFU/password-флоу
  // ещё в процессе) показываем ЦЕЛЬ, а не старый источник — иначе селектор
  // хоста/пользователя продолжает писать «Локальная ФС»/локального юзера,
  // пока бейдж ниже уже пишет «Подключение к {alias}…» (FilePanel.
  // connectingSource). При сбое connecting сбрасывается — полоса честно
  // возвращается к текущему источнику.
  const leftTopSource = connecting.left?.source ?? left.source;
  const rightTopSource = connecting.right?.source ?? right.source;

  // Имена записей, помеченных как «вырезанные» (cut), для затемнения — только
  // для панели, чей (source, path) совпадает с источником cut-буфера. Ссылки
  // МЕМОИЗИРУЮТСЯ по стабильным зависимостям: нестабильное множество как проп
  // заставляло бы FilePanel перерисовываться/перезапускать эффекты на каждый
  // рендер менеджера. `EMPTY_CUT_NAMES` — стабильная пустая ссылка для панелей
  // без cut (чтобы проп не менялся между рендерами).
  const leftCutNames = useMemo(
    () =>
      clipboard !== null &&
      clipboard.mode === "cut" &&
      sameSource(clipboard.source, leftSource) &&
      clipboard.dir === left.path
        ? new Set(clipboard.entries.map((e) => e.name))
        : EMPTY_CUT_NAMES,
    [clipboard, leftSource, left.path],
  );
  const rightCutNames = useMemo(
    () =>
      clipboard !== null &&
      clipboard.mode === "cut" &&
      sameSource(clipboard.source, rightSource) &&
      clipboard.dir === right.path
        ? new Set(clipboard.entries.map((e) => e.name))
        : EMPTY_CUT_NAMES,
    [clipboard, rightSource, right.path],
  );

  // Пункты контекстного меню (ПКМ) для записи панели `side`: Переименовать /
  // В корзину / Удалить / Свойства. Клик ПКМ уже выделил ровно
  // эту запись (см. `FilePanel.onRowContextMenu`), поэтому направленные
  // операции (renameIn/trashIn/deleteIn) сработают именно над ней.
  const contextMenuItemsFor = useCallback(
    (side: PanelId) =>
      (entry: FileEntry): ContextMenuEntry[] => {
        // Права родительской директории общие для всех целей меню — считаем
        // один раз на построение меню, а не на каждый пункт.
        const canModify = canModifyIn(side);
        const panel = panelOf(side);
        // Цели групповых операций совпадают с тем, что операции реально
        // обработают: выделение панели или запись под курсором (см.
        // `targetsOfPanel`). ПКМ уже выставил нужное выделение.
        // Состав пишем только для групповой цели: для одиночной записи
        // «(1 файл)» — шум, и так очевидно, что действие применится к ней.
        const groupTargets = targetsOfPanel(panel);
        const groupTargetCounts = countGroupTargets(groupTargets);
        const groupTargetParts: string[] = [];
        if (groupTargets.length > 1 && groupTargetCounts.dirs > 0) {
          groupTargetParts.push(t("contextMenu.dirCount", { count: groupTargetCounts.dirs }));
        }
        if (groupTargets.length > 1 && groupTargetCounts.files > 0) {
          groupTargetParts.push(t("contextMenu.fileCount", { count: groupTargetCounts.files }));
        }
        // Скобки/курсив — ответственность ContextMenu.itemDetail; сюда идёт
        // только содержимое, и только для групповой цели (>1 записи).
        const groupTargetDetail =
          groupTargetParts.length > 0 ? groupTargetParts.join(", ") : undefined;
        const canOpenWithDefault =
          deps.openFileWithDefault !== undefined &&
          panel.source.kind === "local" &&
          canOpenWithDefaultApp(entry);
        const canView = canViewInApp(entry);
        const canOpenWith =
          deps.listApplications !== undefined &&
          deps.openFileWithApplication !== undefined &&
          panel.source.kind === "local" &&
          canOpenWithApplication(entry);
        const openItems: ContextMenuEntry[] = [
          {
            key: "open",
            label: t("contextMenu.open"),
            icon: entry.kind === "directory" ? MENU_ICONS.open : MENU_ICONS.openFile,
            children: [
              ...(entry.kind === "directory"
                ? [
                    {
                      key: "openInNewTab",
                      label: t("contextMenu.openInNewTab"),
                      onSelect: () => openInNewTabFor(side)(entry),
                    },
                  ]
                : [
                    ...(canOpenWithDefault
                      ? [
                          {
                            key: "openDefault",
                            label: t("contextMenu.openDefault"),
                            onSelect: () => void openWithDefaultFrom(panel, entry),
                          },
                        ]
                      : []),
                  ]),
              ...(canView
                ? [
                    {
                      key: "viewInApp",
                      label: t("contextMenu.viewInApp"),
                      onSelect: () => void openViewerFrom(panel, entry),
                    },
                  ]
                : []),
              {
                key: "openWith",
                label: t("contextMenu.openWith"),
                disabled: !canOpenWith,
                onSelect: () => openApplicationPickerFrom(panel, entry),
              },
            ],
          },
        ];
        return [
          ...openItems,
          // Действие открытия отделено от операций с буфером обмена.
          ...(openItems.length > 0 ? [menuSeparator("beforeClipboard")] : []),
          {
            key: "clipCopy",
            label: t("contextMenu.copy"),
            detail: groupTargetDetail,
            icon: MENU_ICONS.copy,
            onSelect: () => clipboardCopyFrom(side, "copy"),
          },
          {
            key: "clipCut",
            label: t("contextMenu.cut"),
            detail: groupTargetDetail,
            icon: MENU_ICONS.cut,
            onSelect: () => clipboardCopyFrom(side, "cut"),
          },
          // «Вставить» доступна только при непустом буфере (в директорию панели).
          ...(clipboard !== null
            ? [
                {
                  key: "clipPaste",
                  label: t("contextMenu.paste"),
                  icon: MENU_ICONS.paste,
                  onSelect: () => void pasteInto(side),
                },
              ]
            : []),
          // Буфер обмена отделён от изменений записи.
          menuSeparator("beforeModify"),
          // rename/trash/delete требуют write на родительскую директорию —
          // дизейблятся, если прав нет хотя бы для одной цели.
          {
            key: "rename",
            label: t("contextMenu.rename"),
            icon: MENU_ICONS.rename,
            disabled: !canModify,
            onSelect: () => void renameIn(side),
          },
          // Удаление: когда доступны оба способа (корзина есть только у
          // локальной ФС), это один пункт «Удалить» с подменю выбора способа.
          // Для remote-источников (SFTP не имеет понятия trash) подменю не
          // нужно — остаётся плоский пункт безвозвратного удаления.
          ...(panelOf(side).source.kind === "remote"
            ? [
                {
                  key: "delete",
                  label: t("contextMenu.delete"),
                  detail: groupTargetDetail,
                  icon: MENU_ICONS.delete,
                  danger: true,
                  disabled: !canModify,
                  onSelect: () => void deleteIn(side),
                },
              ]
            : [
                {
                  key: "delete",
                  label: t("contextMenu.delete"),
                  detail: groupTargetDetail,
                  icon: MENU_ICONS.delete,
                  danger: true,
                  disabled: !canModify,
                  children: [
                    {
                      key: "deleteTrash",
                      label: t("contextMenu.trash"),
                      onSelect: () => void trashIn(side),
                    },
                    {
                      key: "deletePermanently",
                      label: t("contextMenu.deletePermanently"),
                      onSelect: () => void deleteIn(side),
                    },
                  ],
                },
              ]),
          // Изменения отделены от просмотра свойств/пути и локального терминала.
          menuSeparator("beforeInfo"),
          {
            key: "properties",
            label: t("contextMenu.properties"),
            icon: MENU_ICONS.properties,
            onSelect: () => void openPropertiesFor(panelOf(side), entry),
          },
          // Терминал имеет смысл только для локального пути; для директории
          // открываем её полный путь, а не текущую директорию панели.
          ...(entry.kind === "directory"
            ? [
                {
                  key: "openInTerminal",
                  label: t("contextMenu.openInTerminal"),
                  icon: MENU_ICONS.terminal,
                  disabled:
                    panelOf(side).source.kind !== "local" || deps.openTerminal === undefined,
                  onSelect: () =>
                    openTerminalForPath(joinPath(panelOf(side).path, entry.name)),
                },
              ]
            : []),
          // Доступна только если DI предоставляет доступ к системному буферу
          // обмена (см. `DualPanelDeps.copyToClipboard`).
          ...(deps.copyToClipboard !== undefined
            ? [
                {
                  key: "copyPath",
                  label: t("contextMenu.copyPath"),
                  icon: MENU_ICONS.copy,
                  onSelect: () => void copyPathFor(panelOf(side), entry),
                },
              ]
            : []),
          // Свойства/путь отделены от инструментов групповой обработки и закладок.
          menuSeparator("beforeTools"),
          // Архивация работает с local/remote и пишет в директорию панели;
          // распаковка — только для файлов с поддерживаемым расширением архива.
          ...(supportsArchive(panel.source)
            ? [
              {
                key: "archiveCreate",
                label: t("contextMenu.archiveCreate"),
                detail: groupTargetDetail,
                icon: MENU_ICONS.archiveCreate,
                disabled: !canModify,
                  onSelect: () => runArchive(panel),
                },
                ...(entry.kind !== "directory" && isSupportedArchiveName(entry.name)
                  ? [
                      {
                        key: "archiveExtract",
                        label: t("contextMenu.archiveExtract"),
                        icon: MENU_ICONS.archiveExtract,
                        disabled: !canModify,
                        onSelect: () => runExtract(panel, entry),
                      },
                    ]
                  : []),
              ]
            : []),
          {
            key: "multiRename",
            label: t("contextMenu.multiRename"),
            detail: groupTargetDetail,
            icon: MENU_ICONS.rename,
            // ПКМ уже выставил выделение (см. FilePanel.onRowContextMenu) —
            // targetsOfPanel вернёт его (или саму запись под курсором).
            // Не гейтится правами: диалог открывается всегда, ошибки
            // конкретных переименований обрабатывает он сам.
            onSelect: () => openMultiRenameFor(panelOf(side), targetsOfPanel(panelOf(side))),
          },
          // Избранное доступно и файлам: тип объекта сохраняется отдельно,
          // поэтому Hotlist может открыть файл, а не пытаться листать его.
          // Пункт переключается: «Добавить в закладки» / «Удалить из закладок»
          // в зависимости от того, есть ли уже закладка на этот путь.
          ...(() => {
            const panel = panelOf(side);
            if (panel.source.kind !== "local" && panel.source.kind !== "remote") {
              // Модель избранного пока определена только для local/remote.
              return [];
            }
            const target = targetOf(panel.source, joinPath(panel.path, entry.name));
            const existing = findBookmarkForTarget(bookmarks, target);
            const entryKind =
              existing === undefined
                ? entry.kind === "directory"
                  ? "directory"
                  : "file"
                : (existing.entryKind ?? "directory");
            return [
              {
                key: existing !== undefined ? "bookmarkRemove" : "bookmarkAdd",
                label: t(
                  existing !== undefined
                    ? "contextMenu.bookmarkRemove"
                    : "contextMenu.bookmarkAdd",
                ),
                icon: existing !== undefined ? MENU_ICONS.bookmarkRemove : MENU_ICONS.bookmarkAdd,
                onSelect: () => void toggleBookmark(target, entryKind),
              },
            ];
          })(),
        ];
      },
    [
      t,
      deps,
      openWithDefaultFrom,
      openViewerFrom,
      openApplicationPickerFrom,
      openInNewTabFor,
      clipboard,
      clipboardCopyFrom,
      pasteInto,
      renameIn,
      trashIn,
      deleteIn,
      openPropertiesFor,
      openTerminalForPath,
      copyPathFor,
      openMultiRenameFor,
      runArchive,
      runExtract,
      targetsOfPanel,
      panelOf,
      canModifyIn,
      bookmarks,
      toggleBookmark,
    ],
  );

  // Пункты контекстного меню фона панели `side` (ПКМ по пустой области, не по
  // записи): единственное действие — «Вставить» буфер в директорию панели.
  // Пусто, если буфер пуст (тогда FilePanel не открывает фоновое меню).
  const backgroundContextMenuItemsFor = useCallback(
    (side: PanelId): ContextMenuEntry[] => {
      const panel = panelOf(side);
      return [
        {
          key: "selectAll",
          label: t("contextMenu.selectAll"),
          icon: MENU_ICONS.selectAll,
          onSelect: () => panel.selectAll(),
        },
        // «Вставить» образует отдельную группу буфера обмена; если буфер пуст,
        // разделитель отделяет выделение от свойств/пути.
        ...(clipboard !== null ? [menuSeparator("beforeClipboard")] : []),
        ...(clipboard !== null
          ? [
              {
                key: "clipPaste",
                label: t("contextMenu.paste"),
                icon: MENU_ICONS.paste,
                onSelect: () => void pasteInto(side),
              },
            ]
          : []),
        menuSeparator("beforeInfo"),
        {
          key: "directoryProperties",
          label: t("contextMenu.properties"),
          icon: MENU_ICONS.properties,
          onSelect: () => void openDirectoryProperties(panel),
        },
        // Тот же системный буфер, что и «Копировать полный путь» записи,
        // но здесь копируется путь текущей директории панели.
        ...(deps.copyToClipboard !== undefined
          ? [
              {
                key: "copyPath",
                label: t("contextMenu.copyPath"),
                icon: MENU_ICONS.copy,
                onSelect: () => void copyPathToClipboard(panel.path),
              },
            ]
          : []),
        // Просмотр/копирование пути отделено от создания записей.
        menuSeparator("beforeModify"),
        {
          key: "mkdir",
          label: t("contextMenu.createFolder"),
          icon: MENU_ICONS.mkdir,
          disabled: !canCreateIn(side),
          onSelect: () => void mkdirIn(side),
        },
        // Создание директории отделено от запуска внешнего терминала.
        menuSeparator("beforeOpenExternal"),
        {
          key: "openInTerminal",
          label: t("contextMenu.openInTerminal"),
          icon: MENU_ICONS.terminal,
          disabled: panel.source.kind !== "local" || deps.openTerminal === undefined,
          onSelect: () => openTerminalForPath(panel.path),
        },
      ];
    },
    [
      t,
      clipboard,
      pasteInto,
      openDirectoryProperties,
      copyPathToClipboard,
      mkdirIn,
      canCreateIn,
      deps,
      panelOf,
      openTerminalForPath,
    ],
  );

  // Приём drop в панель `targetId`: операцию (move/copy — в панели перенос,
  // между панелями копирование; Shift переключает) вычисляет FilePanel и
  // передаёт флагом. Путь тот же `deps.copyEntries`, что F5/F6. Drop в ту же
  // директорию того же источника игнорируется. При move перечитываются и
  // панели, чей вид совпадает с источником (записи оттуда исчезли) — как при
  // вставке cut.
  const applyDropAction = useCallback(
    (action: DropAction): void => {
      const pending = dropAction;
      if (pending === null) {
        return;
      }
      setDropAction(null);
      const to = panelOf(pending.targetId);
      const entries = pending.entries;
      void (async () => {
        try {
          if (action === "copy") {
            await deps.copyEntries(
              pending.source,
              to.source,
              pending.fromDir,
              pending.targetDir,
              entries,
              false,
              transferHandlers,
            );
          } else if (action === "move") {
            await deps.copyEntries(
              pending.source,
              to.source,
              pending.fromDir,
              pending.targetDir,
              entries,
              true,
              transferHandlers,
            );
            for (const entry of entries) {
              if (entry.kind !== "directory") {
                recordRecentFile(to.source, joinPath(to.path, entry.name), "moved");
              }
            }
          } else {
            // Ссылка: на каждый объект — симлинк в целевой папке.
            for (const entry of entries) {
              await deps.createSymlink(
                joinPath(pending.fromDir, entry.name),
                joinPath(pending.targetDir, entry.name),
              );
            }
          }
          await to.reload();
          if (action === "move") {
            for (const panel of [left, right]) {
              if (
                panel !== to &&
                sameSource(panel.source, pending.source) &&
                panel.path === pending.fromDir
              ) {
                await panel.reload();
              }
            }
          }
        } catch (e) {
          reportError(e);
        }
      })();
    },
    [
      dropAction,
      panelOf,
      deps,
      transferHandlers,
      recordRecentFile,
      left,
      right,
      reportError,
    ],
  );

  const cancelDropAction = useCallback((): void => {
    setDropAction(null);
  }, []);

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
      // Действие выбирает пользователь в модале после отпускания мыши
      // (модификаторы клавиатуры в drag-событиях WebKitGTK ненадёжны).
      setDropAction({
        source: payload.source,
        fromDir: payload.dir,
        targetId,
        targetDir,
        entries,
        linkAvailable: false,
      });
      void (async () => {
        // «Ссылка» — только локальные источник и цель на одном диске.
        if (payload.source.kind !== "local" || to.source.kind !== "local") {
          return;
        }
        const disks = await (deps.listDisks ?? (() => Promise.resolve([])))();
        setDropAction((current) =>
          current === null
            ? current
            : { ...current, linkAvailable: sameDisk(payload.dir, targetDir, disks) },
        );
      })();
    },
    [panelOf, deps],
  );

  return (
    <div className={styles.manager} data-testid="dual-panel">
      {activeTransfer !== null && (
        <div className={styles.transferOverlay} role="status" data-testid="transfer-overlay">
          <div className={styles.transferCard}>
            <p className={styles.transferTitle} data-testid="transfer-title">
              {t(activeTransfer.move ? "transfer.move" : "transfer.copy")}
            </p>
            <p className={styles.transferCounter} data-testid="transfer-counter">
              {t("transfer.fileCounter", {
                current: activeTransfer.fileIndex,
                total: activeTransfer.fileCount,
              })}
            </p>
            <p className={styles.transferName} data-testid="transfer-name">
              {activeTransfer.name}
            </p>
            <div className={styles.transferTrack} aria-hidden="true">
              <div
                className={styles.transferBar}
                style={{
                  width: activeTransfer.total === null ? "25%" : `${Math.min(100, Math.max(0, activeTransfer.transferred / activeTransfer.total * 100))}%`,
                }}
                data-testid="transfer-progress-bar"
              />
            </div>
            <p className={styles.transferText} data-testid="transfer-progress-text">
              {activeTransfer.total === null
                ? t("transfer.transferred", {
                    transferred: formatSize(activeTransfer.transferred, false),
                  })
                : t("transfer.progress", {
                    transferred: formatSize(activeTransfer.transferred, false),
                    total: formatSize(activeTransfer.total, false),
                  })}
            </p>
            <Button
              size="sm"
              fullWidth
              testId="transfer-cancel"
              disabled={activeTransfer.id === null}
              onClick={() => void cancelActiveTransfer()}
            >
              {t("transfer.cancel")}
            </Button>
          </div>
        </div>
      )}
      {dropAction !== null && (
        <DropActionDialog
          filesCount={dropAction.entries.filter((e) => e.kind !== "directory").length}
          foldersCount={dropAction.entries.filter((e) => e.kind === "directory").length}
          targetDir={dropAction.targetDir}
          linkAvailable={dropAction.linkAvailable}
          onChoose={applyDropAction}
          onCancel={cancelDropAction}
        />
      )}
      <div className={styles.viewModeBar}>
        <ViewModeToolbar />
      </div>
      <div className={styles.panelColumn}>
        <div className={styles.topBar}>
          <HostSelector
            source={leftTopSource}
            disabled={connectingInProgress}
            onSelect={(source) => void changeSource("left", source)}
          />
          <UserSelector
            source={leftTopSource}
            disabled={connectingInProgress}
            onSelect={changeUserFor("left", leftTopSource)}
          />
          {(leftTopSource.kind === "local" || leftTopSource.kind === "mtp") && (
            <DiskSelector
              currentSource={left.source}
              currentPath={left.path}
              onSelect={(target) => {
                setActiveId("left");
                leftTabs.switchToDisk(target);
              }}
              onSelectDevice={(deviceId, storageId) => {
                setActiveId("left");
                void changeSource("left", { kind: "mtp", deviceId, storageId }, "/");
              }}
              deps={{
                listDisks: deps.listDisks ?? (() => Promise.resolve([])),
                ...(deps.listMtpDevices !== undefined ? { listMtpDevices: deps.listMtpDevices } : {}),
                ...(deps.disconnectMtpDevice !== undefined
                  ? { disconnectMtpDevice: deps.disconnectMtpDevice }
                  : {}),
                ...(deps.mountDisk !== undefined ? { mountDisk: deps.mountDisk } : {}),
                ...(deps.unmountDisk !== undefined ? { unmountDisk: deps.unmountDisk } : {}),
              }}
              onError={onDiskMountError}
            />
          )}
          {leftUsage !== null && (
            <span className={styles.diskUsage} data-testid="disk-usage-left">
              {t("disk.usage", {
                free: formatSize(leftUsage.freeBytes, false),
                total: formatSize(leftUsage.totalBytes, false),
              })}
            </span>
          )}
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
          onTogglePin={leftTabs.togglePin}
          onDuplicate={(id) => {
            setActiveId("left");
            leftTabs.duplicateTab(id);
          }}
          idSuffix="left"
        />
        <div className={styles.panelBody}>
          {sidebarSupported(left.source) && (
            <PanelSidebar
              open={sidebarOpen.left}
              source={left.source}
              currentPath={left.path}
              onNavigate={(path) => {
                setActiveId("left");
                void left.navigateTo(path);
              }}
              idSuffix="left"
              {...(deps.localHomeDir !== undefined ? { localHome: deps.localHomeDir } : {})}
              {...(deps.remoteHomeDir !== undefined ? { remoteHome: deps.remoteHomeDir } : {})}
              statPath={deps.statPath}
              listDir={deps.loadDir}
              onClose={() => toggleSidebar("left")}
            />
          )}
          <FilePanel
            panel={left}
            active={activeId === "left"}
            onActivate={() => setActiveId("left")}
            onOpenFile={(entry) => void openFileFrom(left, entry)}
            onOpenInNewTab={openInNewTabFor("left")}
            listDir={(dir) => deps.loadDir(left.source, dir)}
            loadChildren={(dir) => deps.loadDir(left.source, dir)}
            idSuffix="left"
            actions={leftActions}
            sidebarOpen={sidebarOpen.left}
            {...(sidebarSupported(left.source)
              ? { onToggleSidebar: () => toggleSidebar("left") }
              : {})}
            onDropEntries={(dir, payload) => dropInto("left", dir, payload)}
            contextMenuItems={contextMenuItemsFor("left")}
            backgroundContextMenuItems={backgroundContextMenuItemsFor("left")}
            cutNames={leftCutNames}
            {...(leftCountDir !== undefined ? { countDir: leftCountDir } : {})}
            favorites={bookmarks}
            onToggleFavorite={toggleFavoriteForEntry}
            onReconnect={() => retryConnection("left")}
            connectingSource={connecting.left?.source ?? null}
            {...(connecting.left !== null ? { onCancelConnecting: () => cancelConnecting("left") } : {})}
          />
        </div>
      </div>
      <div className={styles.panelColumn}>
        <div className={styles.topBar}>
          <HostSelector
            source={rightTopSource}
            disabled={connectingInProgress}
            onSelect={(source) => void changeSource("right", source)}
          />
          <UserSelector
            source={rightTopSource}
            disabled={connectingInProgress}
            onSelect={changeUserFor("right", rightTopSource)}
          />
          {(rightTopSource.kind === "local" || rightTopSource.kind === "mtp") && (
            <DiskSelector
              currentSource={right.source}
              currentPath={right.path}
              onSelect={(target) => {
                setActiveId("right");
                rightTabs.switchToDisk(target);
              }}
              onSelectDevice={(deviceId, storageId) => {
                setActiveId("right");
                void changeSource("right", { kind: "mtp", deviceId, storageId }, "/");
              }}
              deps={{
                listDisks: deps.listDisks ?? (() => Promise.resolve([])),
                ...(deps.listMtpDevices !== undefined ? { listMtpDevices: deps.listMtpDevices } : {}),
                ...(deps.disconnectMtpDevice !== undefined
                  ? { disconnectMtpDevice: deps.disconnectMtpDevice }
                  : {}),
                ...(deps.mountDisk !== undefined ? { mountDisk: deps.mountDisk } : {}),
                ...(deps.unmountDisk !== undefined ? { unmountDisk: deps.unmountDisk } : {}),
              }}
              onError={onDiskMountError}
            />
          )}
          {rightUsage !== null && (
            <span className={styles.diskUsage} data-testid="disk-usage-right">
              {t("disk.usage", {
                free: formatSize(rightUsage.freeBytes, false),
                total: formatSize(rightUsage.totalBytes, false),
              })}
            </span>
          )}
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
          onTogglePin={rightTabs.togglePin}
          onDuplicate={(id) => {
            setActiveId("right");
            rightTabs.duplicateTab(id);
          }}
          idSuffix="right"
        />
        <div className={styles.panelBody}>
          {sidebarSupported(right.source) && (
            <PanelSidebar
              open={sidebarOpen.right}
              source={right.source}
              currentPath={right.path}
              onNavigate={(path) => {
                setActiveId("right");
                void right.navigateTo(path);
              }}
              idSuffix="right"
              {...(deps.localHomeDir !== undefined ? { localHome: deps.localHomeDir } : {})}
              {...(deps.remoteHomeDir !== undefined ? { remoteHome: deps.remoteHomeDir } : {})}
              statPath={deps.statPath}
              listDir={deps.loadDir}
              onClose={() => toggleSidebar("right")}
            />
          )}
          <FilePanel
            panel={right}
            active={activeId === "right"}
            onActivate={() => setActiveId("right")}
            onOpenFile={(entry) => void openFileFrom(right, entry)}
            onOpenInNewTab={openInNewTabFor("right")}
            listDir={(dir) => deps.loadDir(right.source, dir)}
            loadChildren={(dir) => deps.loadDir(right.source, dir)}
            idSuffix="right"
            actions={rightActions}
            sidebarOpen={sidebarOpen.right}
            {...(sidebarSupported(right.source)
              ? { onToggleSidebar: () => toggleSidebar("right") }
              : {})}
            onDropEntries={(dir, payload) => dropInto("right", dir, payload)}
            contextMenuItems={contextMenuItemsFor("right")}
            backgroundContextMenuItems={backgroundContextMenuItemsFor("right")}
            cutNames={rightCutNames}
            {...(rightCountDir !== undefined ? { countDir: rightCountDir } : {})}
            favorites={bookmarks}
            onToggleFavorite={toggleFavoriteForEntry}
            onReconnect={() => retryConnection("right")}
            connectingSource={connecting.right?.source ?? null}
            {...(connecting.right !== null
              ? { onCancelConnecting: () => cancelConnecting("right") }
              : {})}
          />
        </div>
      </div>
      <div className={styles.functionKeys}>
        {showFunctionKeyBar && (
          <FunctionKeyBar
            actions={functionKeyActions}
            activeActions={functionKeyBarActions}
            hasTarget={functionKeyBarHasTarget}
            canViewTarget={functionKeyBarCanView}
            canEditTarget={functionKeyBarCanEdit}
            canModify={functionKeyBarCanModify}
          />
        )}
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
          {...(viewer.content?.kind === "text" && canEditInApp(viewer.file, viewer.source)
            ? { onEdit: editFromViewer }
            : {})}
        />
      )}
      {applicationPicker !== null && applicationPickerDeps !== undefined && (
        <ApplicationPickerDialog
          targetPath={applicationPicker.path}
          targetName={applicationPicker.name}
          onError={reportError}
          onClose={() => setApplicationPicker(null)}
          deps={applicationPickerDeps}
        />
      )}
      {editor !== null && (
        <FileEditor
          name={editor.name}
          initialText={editor.initialText}
          onSave={saveEditor}
          onClose={() => setEditor(null)}
          confirmClose={confirmEditorClose}
        />
      )}
      {pendingEditorClose !== null && (
        <ConfirmDialog
          message={t("editor.unsavedConfirm")}
          confirmLabel={t("editor.unsavedYes")}
          secondaryLabel={t("editor.unsavedNo")}
          onConfirm={() => {
            pendingEditorClose.resolve("save");
            setPendingEditorClose(null);
          }}
          onSecondary={() => {
            pendingEditorClose.resolve("discard");
            setPendingEditorClose(null);
          }}
          onCancel={() => {
            pendingEditorClose.resolve("cancel");
            setPendingEditorClose(null);
          }}
        />
      )}
      {propsState !== null && (
        <PropertiesDialog
          entry={propsState.entry}
          source={propsState.source}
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
          onShowProperties={(hit) => void openPropertiesForHit(hit)}
          onClose={() => setSearchOpen(false)}
        />
      )}
      {hotlistOpen && hotlistKind === "favorites" && (
        <FavoritesDialog
          onOpen={openBookmarkTarget}
          onOpenFile={openFileByTarget}
          onClose={closeHotlist}
          initialTab={favoritesTab}
          onTabChange={setFavoritesTab}
          deps={{
            listBookmarks: bookmarksService.listBookmarks,
            listHistory: historyService.listHistory,
            listRecentFiles: recentFilesService.listRecentFiles,
            // Тот же listDisks, что и DiskSelector панели — селект «Диск»
            // фильтра использует реальные точки монтирования, а не отдельный
            // источник (не дублирует логику).
            ...(deps.listDisks !== undefined ? { listDisks: deps.listDisks } : {}),
          }}
        />
      )}
      {hotlistOpen && hotlistKind === "history" && (
        <HistoryDialog
          onOpen={openBookmarkTarget}
          onOpenFile={openFileByTarget}
          onClose={closeHotlist}
          initialTab={historyTab}
          onTabChange={setHistoryTab}
          deps={{
            listBookmarks: bookmarksService.listBookmarks,
            listHistory: historyService.listHistory,
            listRecentFiles: recentFilesService.listRecentFiles,
            ...(deps.listDisks !== undefined ? { listDisks: deps.listDisks } : {}),
          }}
        />
      )}
      {archiveState !== null && (
        <ArchiveDialog
          source={archiveState.panel.source}
          dir={archiveState.panel.path}
          mode={archiveState.mode}
          onDone={() => void archiveState.panel.reload()}
          onClose={() => setArchiveState(null)}
        />
      )}
      {duoleafLinkOpen && onDuoleafLinkClose !== undefined && (
        <DuoleafLinkDialog
          initialTarget={duoleafLinkInitialTarget}
          initialTargetHistory={duoleafLinkInitialTargetHistory}
          onStatusChanged={onDuoleafLinkStatusChanged}
          onTargetApplied={onDuoleafLinkTargetApplied}
          onEntriesChanged={onDuoleafLinkEntriesChanged}
          onClose={onDuoleafLinkClose}
          deps={{
            // Листинг локальной ФС для автодополнения — тот же `deps.loadDir`,
            // что и у панелей (единый источник, а не отдельный сервис).
            listDir: duoleafLinkListDir,
          }}
        />
      )}
      {multiRenameState !== null && (
        <MultiRenameDialog
          entries={multiRenameState.entries}
          siblingNames={multiRenameState.siblingNames}
          onRename={runMultiRename}
          onClose={() => setMultiRenameState(null)}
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
