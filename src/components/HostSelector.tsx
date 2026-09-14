import type { JSX } from "react";
import { useEffect, useRef, useState } from "react";
import type { PanelSource } from "@/types/panel";
import { LOCAL_SOURCE, DEVICE_SOURCE } from "@/types/panel";
import type { SshHost } from "@/types/sshHost";
import * as sshInventory from "@/services/sshInventory";
import type { FsError } from "@/types/fsError";
import { toFsError } from "@/types/fsError";
import { fsErrorText } from "@/lib/fsErrorText";
import { useSettings } from "@/settings/useSettings";
import ComputerIcon from "@/assets/icons/computer.svg?react";
import styles from "./HostSelector.module.css";

/** Инъекция зависимостей — для тестируемости без Tauri. */
export interface HostSelectorDeps {
  readonly listHosts: () => Promise<SshHost[]>;
}

const defaultDeps: HostSelectorDeps = {
  listHosts: sshInventory.listHosts,
};

export interface HostSelectorProps {
  /** Текущий источник панели (для подсветки выбранного пункта). */
  readonly source: PanelSource;
  /**
   * Выбор источника пользователем. Для remote-хостов вызывающий (обычно
   * `DualPanelManager`) отвечает за фактическое подключение и TOFU-флоу
   * (см. `HostKeyPrompt`) — этот компонент только сообщает о намерении.
   */
  readonly onSelect: (source: PanelSource) => void;
  /** Переопределение зависимостей (тесты). */
  readonly deps?: HostSelectorDeps;
}

/** Объединяет CSS-классы, отбрасывая пустые/undefined. */
function cx(...classes: Array<string | undefined | false>): string {
  return classes.filter((c): c is string => Boolean(c)).join(" ");
}

/**
 * Хост-селектор панели: кастомный popover-выбор источника (локальная ФС или
 * один из SSH-хостов инвентаря `~/.ssh/config`). Рендерится над тулбаром
 * панели. Список хостов подгружается лениво при первом открытии.
 */
export function HostSelector({ source, onSelect, deps = defaultDeps }: HostSelectorProps): JSX.Element {
  const { t } = useSettings();
  const [open, setOpen] = useState(false);
  const [hosts, setHosts] = useState<SshHost[] | null>(null);
  // Ошибка чтения инвентаря хранится как `FsError` (код + params), а не как
  // готовая строка: перевод следует смене локали, а не фиксируется на момент
  // сбоя (та же схема, что у `usePanel.error`).
  const [error, setError] = useState<FsError | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  // Ленивая загрузка списка хостов при первом открытии — синхронизация с
  // внешним хранилищем (~/.ssh/config), допустимое использование эффекта.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!open || hosts !== null) {
      return;
    }
    let cancelled = false;
    setError(null);
    deps
      .listHosts()
      .then((list) => {
        if (!cancelled) {
          setHosts(list);
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setError(toFsError(e));
          setHosts([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, hosts, deps]);
  /* eslint-enable react-hooks/set-state-in-effect */

  useEffect(() => {
    if (!open) {
      return;
    }
    const onDocPointer = (e: PointerEvent): void => {
      if (rootRef.current !== null && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onDocPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDocPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const currentLabel =
    source.kind === "local"
      ? t("hostSelector.local")
      : source.kind === "device"
        ? t("hostSelector.device")
        : source.kind === "mtp"
          ? "MTP"
        : source.alias;

  const select = (target: PanelSource): void => {
    onSelect(target);
    setOpen(false);
  };

  return (
    <div ref={rootRef} className={styles.root}>
      <ComputerIcon className={styles.icon} aria-hidden="true" data-testid="host-selector-icon" />
      <button
        type="button"
        className={styles.trigger}
        aria-label={t("hostSelector.open")}
        aria-haspopup="true"
        aria-expanded={open}
        data-testid="host-selector-trigger"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
      >
        {currentLabel}
      </button>
      {open && (
        <div className={styles.menu} role="menu" data-testid="host-selector-menu">
          {error !== null && (
            <div className={styles.error} role="alert">
              {fsErrorText(error, t)}
            </div>
          )}
          <button
            type="button"
            role="menuitem"
            className={cx(styles.item, source.kind === "local" && styles.itemActive)}
            data-testid="host-selector-local"
            onClick={(e) => {
              e.stopPropagation();
              select(LOCAL_SOURCE);
            }}
          >
            {t("hostSelector.local")}
          </button>
          <button
            type="button"
            role="menuitem"
            className={cx(styles.item, source.kind === "device" && styles.itemActive)}
            data-testid="host-selector-device"
            onClick={(e) => {
              e.stopPropagation();
              select(DEVICE_SOURCE);
            }}
          >
            {t("hostSelector.device")}
          </button>
          {hosts !== null &&
            (hosts.length === 0 ? (
              <div className={styles.empty}>{t("hostSelector.empty")}</div>
            ) : (
              hosts.map((host) => (
                <button
                  key={host.alias}
                  type="button"
                  role="menuitem"
                  className={cx(
                    styles.item,
                    source.kind === "remote" && source.alias === host.alias && styles.itemActive,
                  )}
                  data-testid={`host-selector-${host.alias}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    select({ kind: "remote", alias: host.alias });
                  }}
                >
                  {host.alias}
                </button>
              ))
            ))}
        </div>
      )}
    </div>
  );
}
