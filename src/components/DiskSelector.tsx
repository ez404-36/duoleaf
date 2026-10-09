import type { JSX, MouseEvent as ReactMouseEvent } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import type {
  InaccessibleMtpDeviceInfo,
  MtpDeviceInfo,
  MtpListing,
  MountPoint,
} from "@/services/fs";
import * as fs from "@/services/fs";
import { findDiskForPath } from "@/lib/diskRoot";
import { fsErrorText } from "@/lib/fsErrorText";
import { useSettings } from "@/settings/useSettings";
import type { PanelSource } from "@/types/panel";
import { ContextMenu } from "./ContextMenu";
import type { ContextMenuItem } from "./ContextMenu";
import DiskIcon from "@/assets/icons/disk.svg?react";
import styles from "./DiskSelector.module.css";

/** Инъекция зависимостей — для тестируемости без Tauri. */
export interface DiskSelectorDeps {
  readonly listDisks: () => Promise<MountPoint[]>;
  /**
   * Перечень телефонов по USB/MTP (доступные + недоступные с причиной).
   * Не задаётся только в тестах без backend.
   */
  readonly listMtpDevices?: () => Promise<MtpListing>;
  /** «Извлечь» телефон из пула приложения. */
  readonly disconnectMtpDevice?: (deviceId: string) => Promise<boolean>;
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
  listMtpDevices: fs.listMtpDevices,
  disconnectMtpDevice: fs.disconnectMtpDevice,
  mountDisk: fs.mountDisk,
  unmountDisk: fs.unmountDisk,
};

export interface DiskSelectorProps {
  /** Источник панели: определяет активный селектор и доступность устройств. */
  readonly currentSource?: PanelSource;
  /** Текущий путь панели (для подсветки активного диска). */
  readonly currentPath: string;
  /** Выбор диска пользователем — вызывающий навигирует в корень диска. */
  readonly onSelect: (path: string) => void;
  /** Выбор хранилища телефона: вызывающий меняет источник и переходит в корень. */
  readonly onSelectDevice?: (deviceId: string, storageId: number) => void;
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
  currentSource = { kind: "local" },
  currentPath,
  onSelect,
  onSelectDevice,
  onError,
  deps = defaultDeps,
}: DiskSelectorProps): JSX.Element | null {
  const { t } = useSettings();
  const [disks, setDisks] = useState<MountPoint[] | null>(null);
  const [mtpDevices, setMtpDevices] = useState<MtpDeviceInfo[] | null>(null);
  const [inaccessibleDevices, setInaccessibleDevices] = useState<
    InaccessibleMtpDeviceInfo[] | null
  >(null);
  const [open, setOpen] = useState(false);
  const [pendingDevice, setPendingDevice] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; disk: MountPoint } | null>(null);
  const [deviceMenu, setDeviceMenu] = useState<{
    x: number;
    y: number;
    device: MtpDeviceInfo;
    storageId: number;
  } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const loadMtpDevices = useCallback((): void => {
    const loader = deps.listMtpDevices;
    if (loader === undefined) {
      return;
    }
    loader()
      .then((listing) => {
        setMtpDevices([...listing.devices]);
        setInaccessibleDevices([...listing.inaccessible]);
      })
      .catch((e: unknown) => {
        setMtpDevices([]);
        setInaccessibleDevices([]);
        // Ошибка перечисления телефонов (напр. «ОС не даёт открыть
        // USB-устройство» — телефон захвачен gvfs/Nautilus) — ожидаемый сбой,
        // не крах: список деградирует в пустой, но не молча — репортим в
        // toast-слой (см. AGENTS.md). Эффект монтирования сознательно НЕ
        // репортит: он перезапускается на каждом рендере менеджера (deps —
        // инлайн-объект), и тосты заспамились бы.
        onError?.(fsErrorText(e, t));
      });
  }, [deps.listMtpDevices, onError, t]);

  const loadDisks = useCallback((): void => {
    deps
      .listDisks()
      .then(setDisks)
      .catch(() => setDisks([]));
  }, [deps]);

  // Ленивая загрузка списка дисков при монтировании — синхронизация с внешней
  // системой (ФС), допустимое использование эффекта для data fetching.
  // Ошибка — деградация: селектор скрывается (не критично для работы панели),
  // как индикатор disk usage при недоступной статистике.
  useEffect(() => {
    let cancelled = false;
    if (currentSource.kind === "local" || currentSource.kind === "mtp") {
      deps
        .listDisks()
        .then((list) => {
          if (!cancelled) setDisks(list);
        })
        .catch(() => {
          if (!cancelled) setDisks([]);
        });
    }
    if (currentSource.kind !== "device") {
      deps
        .listMtpDevices?.()
        .then((listing) => {
          if (!cancelled) {
            setMtpDevices([...listing.devices]);
            setInaccessibleDevices([...listing.inaccessible]);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setMtpDevices([]);
            setInaccessibleDevices([]);
          }
        });
    }
    return () => {
      cancelled = true;
    };
  }, [currentSource.kind, deps]);

  // Закрывает popover-список И вложенное контекстное меню разом. Контекстное
  // меню открывается ТОЛЬКО на пункте списка, поэтому при закрытии списка
  // ЛЮБЫМ путём (клик вне, Escape, повторный клик по триггеру, выбор другого
  // пункта через `handleClick`) контекстное меню должно закрываться вместе с
  // ним — иначе оно остаётся «сиротой» без якоря в DOM.
  const closeAll = (): void => {
    setOpen(false);
    setMenu(null);
    setDeviceMenu(null);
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
  const shouldHide =
    currentSource.kind === "local"
      ? disks === null || (disks.length === 0 && mtpDevices?.length !== 0 && menu === null && deviceMenu === null)
      : currentSource.kind === "mtp"
        ? mtpDevices === null && disks === null
        : true;
  if (shouldHide) {
    return null;
  }
  const visibleDisks = disks ?? [];
  const visibleDevices = mtpDevices ?? [];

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
  const activeMtp =
    currentSource.kind === "mtp"
      ? visibleDevices
          .flatMap((device) => device.storages.map((storage) => ({ device, storage })))
          .find(
            (entry) =>
              entry.device.id === currentSource.deviceId &&
              entry.storage.id === currentSource.storageId,
          ) ?? null
      : null;
  const trigger =
    activeMtp === null
      ? { label: triggerLabel, icon: "disk" as const }
      // На триггере — модель телефона («OnePlus 15»), а не хранилище: выбор
      // пользователя «на что смотрю» относится к устройству; конкретное
      // хранилище и так видно в раскрытом списке («Модель — Метка»).
      : { label: activeMtp.device.model ?? "MTP", icon: "mtp" as const };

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
            loadDisks();
            loadMtpDevices();
            setOpen(true);
          }
        }}
      >
        {trigger.label}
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
          {(visibleDevices.length > 0 || (inaccessibleDevices?.length ?? 0) > 0) && (
            <div className={styles.sectionTitle} data-testid="disk-selector-devices-title">
              {t("mtp.devices")}
            </div>
          )}
          {visibleDevices.length === 0 &&
            (inaccessibleDevices?.length ?? 0) === 0 &&
            mtpDevices !== null &&
            currentSource.kind === "mtp" && (
            <div className={styles.item} data-testid="disk-selector-no-devices">
              {t("mtp.noDevices")}
            </div>
          )}
          {visibleDevices.flatMap((device) =>
            device.storages.map((storage) => {
              const key = `${device.id}:${storage.id}`;
              const isActive =
                currentSource.kind === "mtp" &&
                currentSource.deviceId === device.id &&
                currentSource.storageId === storage.id;
              return (
                <button
                  key={key}
                  type="button"
                  role="menuitem"
                  className={cx(styles.item, isActive && styles.itemActive)}
                  title={`${device.model ?? "MTP"} (${device.manufacturer ?? "USB"}) — ${storage.label}`}
                  data-testid={`disk-selector-mtp-${key}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    closeAll();
                    onSelectDevice?.(device.id, storage.id);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setDeviceMenu({ x: e.clientX, y: e.clientY, device, storageId: storage.id });
                  }}
                >
                  {`${device.model ?? "MTP"} — ${storage.label}`}
                </button>
              );
            }),
          )}
          {(inaccessibleDevices ?? []).map((device) => {
            const reason = fsErrorText({ code: device.code, message: device.message }, t);
            return (
              <button
                key={device.id}
                type="button"
                role="menuitem"
                className={styles.item}
                disabled
                aria-disabled="true"
                title={`${device.model ?? "MTP"} (${device.manufacturer ?? "USB"}) — ${reason}`}
                data-testid={`disk-selector-mtp-inaccessible-${device.id}`}
              >
                {`${device.model ?? "MTP"} — ${reason}`}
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
      {deviceMenu !== null && (
        <ContextMenu
          x={deviceMenu.x}
          y={deviceMenu.y}
          items={[
            {
              key: "eject",
              label: t("mtp.extract"),
              onSelect: () => {
                const deviceId = deviceMenu.device.id;
                deps
                  .disconnectMtpDevice?.(deviceId)
                  .then(() => loadMtpDevices())
                  .catch((e: unknown) => onError?.(fsErrorText(e, t)));
              },
            },
          ]}
          onClose={() => setDeviceMenu(null)}
        />
      )}
    </div>
  );
}
