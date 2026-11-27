import type { JSX } from "react";
import { useCallback, useEffect, useState } from "react";
import type { FileEntry } from "@/types/sftp";
import type { PanelSource } from "@/types/panel";
import { baseName } from "@/lib/fsPath";
import { useSettings } from "@/settings/useSettings";
import type { MessageKey } from "@/i18n";
import * as fs from "@/services/fs";
import SidebarIcon from "@/assets/icons/sidebar.svg?react";
import { Tooltip } from "@/ui/Tooltip";
import { IconButton } from "@/ui/IconButton";
import {
  ROLE_ORDER,
  matchesFromListing,
  parseUserDirs,
  userDirsConfigPath,
} from "@/lib/xdgUserDirs";
import FolderIcon from "@/assets/icons/folder.svg?react";
import styles from "./PanelSidebar.module.css";

/** Объединяет CSS-классы, отбрасывая пустые/undefined. */
function cx(...classes: Array<string | undefined | false>): string {
  return classes.filter((c): c is string => Boolean(c)).join(" ");
}

/**
 * Готовый пункт сайдбара: уже вычисленный путь существующей директории.
 * Подпись — реальное имя папки на диске (`title`); `titleKey` — только для
 * служебных пунктов с локализованным именем («Домашняя папка»).
 */
interface SidebarLocation {
  /** Стабильный id для testid/ключей React («home», «documents», …). */
  readonly id: string;
  /** Ключ i18n имени; `null` — показывается реальное имя папки (`title`). */
  readonly titleKey: MessageKey | null;
  /** Реальное имя папки (basename пути). */
  readonly title: string;
  /** Абсолютный путь источника панели (POSIX для remote, нативный для local). */
  readonly path: string;
}

export interface PanelSidebarProps {
  /** Источник панели: определяет, откуда берётся домашняя директория. */
  readonly source: PanelSource;
  /** Текущий путь панели — для подсветки активного пункта. */
  readonly currentPath: string;
  /** Клик по пункту: навигация панели на путь пункта. */
  readonly onNavigate: (path: string) => void;
  /**
   * Клик по кнопке скрытия в шапке сайдбара (своя кнопка на каждую панель).
   * Необязателен: без него кнопка скрытия не рендерится (DI-тесты).
   */
  readonly onClose?: () => void;
  /** Сторона панели — суффикс стабильных testid (`left`/`right`). */
  readonly idSuffix: string;
  /**
   * Открыт ли сайдбар (состояние в менеджере). Анимация сворачивания —
   * CSS-transition ширины (компонент остаётся смонтированным); закрытый
   * сайдбар НЕ ходит в ФС (эффект завершается сразу): лишние lstat/листинг
   * по SFTP на каждое переключение источника никому не нужны. При повторном
   * открытии эффект перезапускается (open в deps) и пересчитывает локации.
   */
  readonly open: boolean;
  /**
   * Домашняя директория локального пользователя. Необязателен: без него
   * local-сайдбар пуст (DI-тесты/среда без backend).
   */
  readonly localHome?: () => Promise<string | null>;
  /**
   * Домашняя директория remote-пользователя на хосте. Необязателен: без него
   * remote-сайдбар пуст (DI-тесты без backend). Ошибка подключения деградирует
   * в «локаций нет» — сайдбар не должен крашить панель.
   */
  readonly remoteHome?: (alias: string, user?: string) => Promise<string>;
  /**
   * Метаданные записи (lstat) для проверки существования папок из конфига
   * user-dirs (конфиг может быть устаревшим). Необязателен: по умолчанию —
   * fs-сервис (Tauri); в тестах подменяется.
   */
  readonly statPath?: (source: PanelSource, path: string) => Promise<FileEntry>;
  /**
   * Листер директории home для сопоставления известных имён (дополняет конфиг:
   * сосуществующие «Загрузки» и «Downloads» показываются обе; при отсутствии
   * конфига это единственный источник локаций). Необязателен: по умолчанию —
   * fs-сервис; в тестах подменяется.
   */
  readonly listDir?: (source: PanelSource, path: string) => Promise<FileEntry[]>;
  /**
   * Читатель текстового файла для `~/.config/user-dirs.dirs` (авторитетный
   * источник реальных имён XDG-папок, в т.ч. локализованных). Необязателен:
   * по умолчанию — сервисы просмотрщика; `null`/ошибка → только листинг.
   */
  readonly readTextFile?: (source: PanelSource, path: string) => Promise<string | null>;
}

/**
 * Читатель текстового файла по умолчанию: переиспользует сервисы просмотрщика
 * (local — `fs_local_view`, remote — `fs_remote_view` по SFTP, без remote
 * exec). Ошибка/отсутствие файла/бинарное содержимое → `null` — для конфига
 * user-dirs это норма, а не сбой.
 */
const defaultReadTextFile = async (
  source: PanelSource,
  path: string,
): Promise<string | null> => {
  try {
    const content =
      source.kind === "local"
        ? await fs.viewLocalFile(path)
        : source.kind === "remote"
          ? await fs.viewRemoteFile(source, path)
          : null;
    if (content === null || content.kind !== "text") {
      return null;
    }
    return content.text;
  } catch {
    return null;
  }
};

/**
 * Вертикальный сайдбар одной панели с дефолтными папками (стиль проводника
 * Linux): «Домашняя папка» + XDG-директории. Реальные имена папок берутся из
 * `~/.config/user-dirs.dirs` (на русской системе это Документы/Загрузки/
 * Музыка/Изображения/Видео, а не Documents/Music/Videos — см.
 * `lib/xdgUserDirs`); конфиг читается одинаково для local и remote — по SFTP,
 * без remote exec. ДОПОЛНИТЕЛЬНО к конфигу (и как единственный fallback, если
 * конфига нет) показываются ВСЕ папки home с известными именами ролей — у
 * пользователя могут сосуществовать «Загрузки» и «Downloads», обе выводятся.
 * Папки из конфига проверяются lstat-ом (конфиг может быть устаревшим) —
 * несуществующие скрываются (клик по ним привёл бы к ошибке листинга); папки
 * из листинга не перепроверяются — они только что существуют. Подписи пунктов
 * — реальные имена папок. Для device/MTP источников home не определён —
 * сайдбар остаётся пустым (кнопка переключения для таких источников вообще
 * скрыта, см. `DualPanelManager`).
 */
export function PanelSidebar({
  source,
  currentPath,
  onNavigate,
  onClose,
  idSuffix,
  open,
  localHome = fs.homeDir,
  remoteHome = fs.remoteHomeDir,
  statPath = fs.statPath,
  listDir = fs.listDir,
  readTextFile = defaultReadTextFile,
}: PanelSidebarProps): JSX.Element {
  const { t } = useSettings();
  // Локации привязаны к ключу источника, для которого они вычислены: пока
  // эффект для текущего источника не завершился (ключ ещё не совпал), список
  // считается устаревшим и не показывается — вместо синхронного сброса
  // состояния внутри эффекта (react-hooks/set-state-in-effect).
  const [probed, setProbed] = useState<{
    readonly key: string;
    readonly locations: readonly SidebarLocation[];
  }>({ key: "", locations: [] });

  /** Стабильный ключ источника для эффекта: смена хоста/пользователя — смена локаций. */
  const sourceKey =
    source.kind === "remote"
      ? `remote:${source.alias}:${source.user ?? ""}`
      : source.kind === "mtp"
        ? `mtp:${source.deviceId}:${source.storageId}`
        : source.kind;

  const getHome = useCallback(
    async (src: PanelSource): Promise<string | null> => {
      if (src.kind === "local") {
        return localHome();
      }
      if (src.kind === "remote") {
        try {
          return await remoteHome(src.alias, src.user);
        } catch {
          return null;
        }
      }
      return null;
    },
    [localHome, remoteHome],
  );

  useEffect(() => {
    // Закрытый сайдбар: без запросов к ФС; содержимое скрыто (visibility),
    // а при открытии эффект перезапустится и посчитает локации заново.
    if (!open) {
      return;
    }
    let cancelled = false;
    const probe = async (): Promise<void> => {
      const home = await getHome(source);
      if (cancelled || home === null || home === "") {
        setProbed({ key: sourceKey, locations: [] });
        return;
      }
      const found: SidebarLocation[] = [
        { id: "home", titleKey: "sidebar.home", title: baseName(home), path: home },
      ];
      // Дедуп по пути: одна директория не должна появиться дважды (конфиг и
      // листинг могут указывать на одну и ту же папку).
      const seen = new Set<string>([home]);

      // 1) Авторитетный источник: конфиг xdg-user-dirs с РЕАЛЬНЫМИ именами
      // папок. Читается одинаково для local и remote (по SFTP, без exec).
      const configText = await readTextFile(source, userDirsConfigPath(home));
      if (cancelled) {
        return;
      }
      // Пункты: путь + признак «проверить lstat-ом». Пути из конфига могут
      // быть устаревшими (папка удалена) — проверяем; пути из листинга home
      // только что существуют по определению — lstat избыточен (экономим N
      // запросов).
      const resolved: Array<{ id: string; title: string; path: string; verify: boolean }> = [];
      const roleCount = new Map<string, number>();
      const pushItem = (role: string, path: string, verify: boolean): void => {
        if (seen.has(path)) {
          return;
        }
        // Первый пункт роли — id без суффикса («downloads»), сосуществующие
        // (напр. «Загрузки» и «Downloads») — с номером («downloads-2»).
        const index = roleCount.get(role) ?? 0;
        roleCount.set(role, index + 1);
        resolved.push({
          id: index === 0 ? role : `${role}-${index + 1}`,
          title: baseName(path),
          path,
          verify,
        });
        seen.add(path);
      };
      const configPaths = parseUserDirs(configText ?? "", home);
      for (const role of ROLE_ORDER) {
        const path = configPaths[role];
        if (path !== undefined) {
          pushItem(role, path, true);
        }
      }
      // 2) Известные имена из листинга home — ДОПОЛНИТЕЛЬНО к конфигу (обе
      // «Загрузки» и «Downloads»); при отсутствии конфига — единственный
      // источник локаций (fallback).
      const entries = await listDir(source, home).catch(() => [] as FileEntry[]);
      if (cancelled) {
        return;
      }
      for (const match of matchesFromListing(home, entries)) {
        pushItem(match.role, match.path, false);
      }

      for (const item of resolved) {
        if (item.verify) {
          try {
            const entry = await statPath(source, item.path);
            if (cancelled) {
              return;
            }
            // Существование проверяем только у директорий: файл «Music» в home —
            // не локация сайдбара.
            if (entry.kind !== "directory") {
              continue;
            }
          } catch {
            // Не существует (или недоступна) — пункт скрыт, это ожидаемое
            // состояние, а не сбой.
            continue;
          }
        }
        found.push({
          id: item.id,
          titleKey: null,
          title: item.title,
          path: item.path,
        });
        if (cancelled) {
          return;
        }
      }
      setProbed({ key: sourceKey, locations: found });
    };
    void probe();
    return () => {
      cancelled = true;
    };
  }, [open, source, sourceKey, getHome, statPath, listDir, readTextFile]);

  const locations = probed.key === sourceKey ? probed.locations : [];

  return (
    <nav
      className={cx(styles.sidebar, !open && styles.sidebarClosed)}
      inert={!open}
      aria-label={t("sidebar.label")}
      data-testid={`panel-sidebar-${idSuffix}`}
    >
      <div className={styles.inner}>
        {onClose !== undefined && (
          <div className={styles.headerRow}>
            <Tooltip label={t("sidebar.hide")}>
              <IconButton
                label={t("sidebar.hide")}
                size="sm"
                testId={`sidebar-close-${idSuffix}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onClose();
                }}
              >
                <span aria-hidden="true" className={styles.icon}>
                  <SidebarIcon />
                </span>
              </IconButton>
            </Tooltip>
          </div>
        )}
        <ul className={styles.list}>
          {locations.map((loc) => {
            const active = loc.path === currentPath;
            return (
              <li key={loc.id}>
                <button
                  type="button"
                  className={cx(styles.item, active && styles.active)}
                  aria-current={active ? "page" : undefined}
                  data-testid={`sidebar-item-${idSuffix}-${loc.id}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onNavigate(loc.path);
                  }}
                >
                  <span aria-hidden="true" className={styles.icon}>
                    <FolderIcon />
                  </span>
                  <span className={styles.label}>
                    {loc.titleKey !== null ? t(loc.titleKey) : loc.title}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </nav>
  );
}
