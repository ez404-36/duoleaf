import type { JSX, MouseEvent as ReactMouseEvent } from "react";
import { useEffect, useRef, useState } from "react";
import type { MountPoint } from "@/services/fs";
import * as fs from "@/services/fs";
import { findDiskForPath } from "@/lib/diskRoot";
import { fsErrorText } from "@/lib/fsErrorText";
import { useSettings } from "@/settings/useSettings";
import { ContextMenu } from "./ContextMenu";
import type { ContextMenuItem } from "./ContextMenu";
import DiskIcon from "@/assets/icons/disk.svg?react";
import styles from "./DiskSelector.module.css";

/** Инъекция зависимостей — для тестируемости без Tauri. */
export interface DiskSelectorDeps {
  readonly listDisks: () => Promise<MountPoint[]>;
  /**
   * Монтирует ещё не смонтированный диск (клик по пункту меню с `mounted:
   * false`, либо пункт «Смонтировать» контекстного меню) и возвращает путь
   * монтирования. Необязателен: если не задан, соответствующие действия не
   * выполняются (защитный no-op — сама запись не должна была бы попасть в
   * выдачу без этой зависимости, но лучше молча проигнорировать клик, чем
   * упасть).
   */
  readonly mountDisk?: (device: string) => Promise<string>;
  /**
   * Размонтирует подключённый диск (пункт «Размонтировать» контекстного
   * меню). Необязателен: если не задан, пункт «Размонтировать» не
   * отображается в меню смонтированного диска (защитный fallback — как у
   * `mountDisk`).
   */
  readonly unmountDisk?: (device: string) => Promise<void>;
}

const defaultDeps: DiskSelectorDeps = {
  listDisks: fs.localDisks,
  mountDisk: fs.mountDisk,
  unmountDisk: fs.unmountDisk,
};

export interface DiskSelectorProps {
  /** Текущий путь панели (для подсветки активного диска). */
  readonly currentPath: string;
  /** Выбор диска пользователем — вызывающий навигирует в корень диска. */
  readonly onSelect: (path: string) => void;
  /**
   * Сообщает об ошибке монтирования/размонтирования (ожидаемый сбой — напр.
   * отклонённая PolicyKit-авторизация, устройство занято/исчезло, демон
   * недоступен). Должен показать это как предупреждение (toast-warning), не
   * как крах — см. AGENTS.md. Необязателен: если не задан, ошибка молча
   * игнорируется (UI без toast-слоя, напр. одиночный рендер/тесты).
   */
  readonly onError?: (message: string) => void;
  /** Переопределение зависимостей (тесты). */
  readonly deps?: DiskSelectorDeps;
}

/** Объединяет CSS-классы, отбрасывая пустые/undefined. */
function cx(...classes: Array<string | undefined | false>): string {
  return classes.filter((c): c is string => Boolean(c)).join(" ");
}

/**
 * Определяет путь активного диска: тот, чей `path` — самый длинный префикс
 * `currentPath` ({@link findDiskForPath}, общая логика с группировкой вкладок
 * в `usePanelTabs`). `null`, если совпадений нет.
 */
function activeDiskPath(disks: readonly MountPoint[], currentPath: string): string | null {
  return findDiskForPath(disks, currentPath)?.path ?? null;
}

/** Стабильный ключ записи для React/data-testid: путь для смонтированных, устройство для нет. */
function diskKey(disk: MountPoint): string {
  return disk.mounted ? disk.path : (disk.device ?? disk.name);
}

/**
 * Селектор дисков локальной панели: кастомный popover (тот же паттерн, что
 * {@link HostSelector}/{@link UserSelector}) — триггер показывает активный
 * диск (имя + цветной индикатор состояния), клик открывает список остальных
 * дисков. На Windows — логические диски (C:, D:), на Unix — точки
 * монтирования, плюс (на Linux) ещё не смонтированные разделы с файловой
 * системой (`mounted: false`) — клик по такому пункту монтирует его через
 * UDisks2 и переходит в полученный путь, как в Проводнике Ubuntu (Nautilus).
 * Список подгружается лениво при монтировании компонента. Справа от имени в
 * списке — цветной индикатор состояния: зелёный (`disk.status.mounted`) для
 * подключённых, красный (`disk.status.unmounted`) для ещё не подключённых;
 * во время монтирования/размонтирования индикатор временно заменяется
 * вращающимся спиннером-лоадером (title/aria-label — `disk.mounting`).
 *
 * ПКМ по пункту списка открывает контекстное меню с одним пунктом —
 * «Смонтировать» (несмонтированный диск) или «Размонтировать» (смонтированный,
 * кроме корня `/` — его размонтировать нельзя, панель всегда должна иметь
 * доступ к локальной ФС). Если после размонтирования текущий путь панели
 * оказался внутри размонтированного диска, панель переводится на корень `/`
 * (единственная гарантированно доступная точка) — как деградация «диск исчез
 * из-под текущей директории».
 *
 * Корень `/` не показывает индикатор состояния/спиннер: он всегда смонтирован
 * и не может быть размонтирован из UI — индикатор для него был бы избыточным
 * шумом (всегда зелёный, никогда не меняется).
 */
export function DiskSelector({
  currentPath,
  onSelect,
  onError,
  deps = defaultDeps,
}: DiskSelectorProps): JSX.Element | null {
  const { t } = useSettings();
  const [disks, setDisks] = useState<MountPoint[] | null>(null);
  const [open, setOpen] = useState(false);
  const [pendingDevice, setPendingDevice] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; disk: MountPoint } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const loadDisks = (): void => {
    deps
      .listDisks()
      .then((list) => setDisks(list))
      .catch(() => setDisks([]));
  };

  // Ленивая загрузка списка дисков при монтировании — синхронизация с внешней
  // системой (ФС), допустимое использование эффекта для data fetching.
  // Ошибка — деградация: селектор скрывается (не критично для работы панели),
  // как индикатор disk usage при недоступной статистике.
  useEffect(() => {
    let cancelled = false;
    deps
      .listDisks()
      .then((list) => {
        if (!cancelled) {
          setDisks(list);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDisks([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [deps]);

  // Закрывает popover-список И вложенное контекстное меню разом. Контекстное
  // меню открывается ТОЛЬКО на пункте списка, поэтому при закрытии списка
  // ЛЮБЫМ путём (клик вне, Escape, повторный клик по триггеру, выбор другого
  // пункта через `handleClick`) контекстное меню должно закрываться вместе с
  // ним — иначе оно остаётся «сиротой» без якоря в DOM.
  const closeAll = (): void => {
    setOpen(false);
    setMenu(null);
  };

  useEffect(() => {
    if (!open) {
      return;
    }
    const onDocPointer = (e: PointerEvent): void => {
      if (rootRef.current !== null && !rootRef.current.contains(e.target as Node)) {
        closeAll();
      }
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") {
        closeAll();
      }
    };
    document.addEventListener("pointerdown", onDocPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDocPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // Пока список не загружен — ничего не рендерим (не занимаем место). Пустой
  // список (после первой загрузки) — тоже, кроме случая, когда открыто
  // контекстное меню (напр. если список временно опустел из-за гонки
  // перезагрузки — меню не должно резко исчезнуть под курсором).
  if (disks === null || (disks.length === 0 && menu === null)) {
    return null;
  }
  const visibleDisks = disks ?? [];

  const active = activeDiskPath(visibleDisks, currentPath);
  const activeDisk = visibleDisks.find((d) => d.mounted && d.path === active) ?? null;

  const doMount = (disk: MountPoint): void => {
    const { mountDisk } = deps;
    if (mountDisk === undefined || disk.device === null) {
      return;
    }
    const device = disk.device;
    setPendingDevice(device);
    mountDisk(device)
      .then((mountPath) => {
        onSelect(mountPath);
        loadDisks();
      })
      .catch((e: unknown) => {
        onError?.(fsErrorText(e, t));
      })
      .finally(() => {
        setPendingDevice((current) => (current === device ? null : current));
      });
  };

  const doUnmount = (disk: MountPoint): void => {
    const { unmountDisk } = deps;
    if (unmountDisk === undefined || disk.device === null) {
      return;
    }
    const device = disk.device;
    setPendingDevice(device);
    unmountDisk(device)
      .then(() => {
        // Текущий путь панели был внутри размонтированного диска — переводим
        // на корень (единственная гарантированно доступная точка), иначе
        // панель осталась бы указывать на путь, которого больше нет.
        if (disk.path !== "/" && (currentPath === disk.path || currentPath.startsWith(`${disk.path}/`))) {
          onSelect("/");
        }
        loadDisks();
      })
      .catch((e: unknown) => {
        onError?.(fsErrorText(e, t));
      })
      .finally(() => {
        setPendingDevice((current) => (current === device ? null : current));
      });
  };

  const handleClick = (disk: MountPoint): void => {
    closeAll();
    if (disk.mounted) {
      onSelect(disk.path);
      return;
    }
    // Несмонтированный диск: монтируем через UDisks2, затем переходим в
    // полученный путь (см. документацию DiskSelectorDeps.mountDisk).
    doMount(disk);
  };

  const handleContextMenu = (disk: MountPoint, e: ReactMouseEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    setMenu({ x: e.clientX, y: e.clientY, disk });
  };

  const contextMenuItems = (disk: MountPoint): ContextMenuItem[] => {
    if (disk.mounted) {
      // Корень "/" — единственная гарантированно доступная точка входа,
      // размонтировать её нельзя (панель должна всегда иметь доступ к
      // локальной ФС).
      if (disk.path === "/" || deps.unmountDisk === undefined) {
        return [];
      }
      return [
        {
          key: "unmount",
          label: t("disk.contextMenu.unmount"),
          onSelect: () => doUnmount(disk),
        },
      ];
    }
    if (deps.mountDisk === undefined) {
      return [];
    }
    return [
      {
        key: "mount",
        label: t("disk.contextMenu.mount"),
        onSelect: () => doMount(disk),
      },
    ];
  };

  const statusIndicator = (disk: MountPoint, key: string): JSX.Element | null => {
    if (disk.path === "/") {
      return null;
    }
    const isPending = pendingDevice !== null && disk.device === pendingDevice;
    if (isPending) {
      return (
        <span
          className={styles.spinner}
          role="img"
          aria-label={t("disk.mounting")}
          title={t("disk.mounting")}
          data-testid={`disk-selector-spinner-${key}`}
        />
      );
    }
    return (
      <span
        className={cx(styles.statusDot, disk.mounted ? styles.statusDotMounted : styles.statusDotUnmounted)}
        role="img"
        aria-label={t(disk.mounted ? "disk.status.mounted" : "disk.status.unmounted")}
        data-testid={`disk-selector-status-${key}`}
      />
    );
  };

  const triggerLabel = activeDisk?.name ?? t("disk.select");

  return (
    <div ref={rootRef} className={styles.root} data-testid="disk-selector">
      <DiskIcon className={styles.icon} aria-hidden="true" data-testid="disk-selector-icon" />
      <button
        type="button"
        className={styles.trigger}
        aria-label={t("disk.select")}
        aria-haspopup="true"
        aria-expanded={open}
        data-testid="disk-selector-trigger"
        onClick={(e) => {
          e.stopPropagation();
          if (open) {
            closeAll();
          } else {
            setOpen(true);
          }
        }}
      >
        {triggerLabel}
        {activeDisk !== null && statusIndicator(activeDisk, "trigger")}
      </button>
      {open && (
        <div className={styles.menu} role="menu" data-testid="disk-selector-menu">
          {visibleDisks.map((disk) => {
            const key = diskKey(disk);
            const isPending = pendingDevice !== null && disk.device === pendingDevice;
            return (
              <button
                key={key}
                type="button"
                role="menuitem"
                className={cx(styles.item, disk.mounted && disk.path === active && styles.itemActive)}
                title={
                  disk.mounted
                    ? t("disk.selectDrive", { path: disk.path })
                    : t("disk.mountDrive", { name: disk.name })
                }
                data-testid={`disk-selector-${key}`}
                disabled={isPending}
                onClick={(e) => {
                  e.stopPropagation();
                  handleClick(disk);
                }}
                onContextMenu={(e) => handleContextMenu(disk, e)}
              >
                {disk.name}
                {statusIndicator(disk, key)}
              </button>
            );
          })}
        </div>
      )}
      {menu !== null && contextMenuItems(menu.disk).length > 0 && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={contextMenuItems(menu.disk)}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}
