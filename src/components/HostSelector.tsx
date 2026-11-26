import type { JSX } from "react";
import { useEffect, useRef, useState } from "react";
import type { PanelSource } from "@/types/panel";
import { LOCAL_SOURCE, DEVICE_SOURCE } from "@/types/panel";
import type { HostDraft, SshHost } from "@/types/sshHost";
import * as sshInventory from "@/services/sshInventory";
import {
  SshConnectDialog,
  type SshConnectFormData,
} from "./SshConnectDialog";
import type { FsError } from "@/types/fsError";
import { toFsError } from "@/types/fsError";
import { fsErrorText } from "@/lib/fsErrorText";
import { useSettings } from "@/settings/useSettings";
import ComputerIcon from "@/assets/icons/computer.svg?react";
import PlusIcon from "@/assets/icons/plus.svg?react";
import styles from "./HostSelector.module.css";

/** Инъекция зависимостей — для тестируемости без Tauri. */
export interface HostSelectorDeps {
  readonly listHosts: () => Promise<SshHost[]>;
  readonly createHost?: (
    alias: string,
    draft: HostDraft,
  ) => Promise<void>;
  readonly setPassword?: (alias: string, password: string) => Promise<void>;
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
  /**
   * Блокирует триггер и открытый popover (напр. пока идёт SSH-handshake).
   * Опционален: селекторы без внешнего процесса остаются интерактивными.
   */
  readonly disabled?: boolean | undefined;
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
export function HostSelector({
  source,
  onSelect,
  disabled = false,
  deps = defaultDeps,
}: HostSelectorProps): JSX.Element {
  const { t } = useSettings();
  const [open, setOpen] = useState(false);
  const [hosts, setHosts] = useState<SshHost[] | null>(null);
  // Ошибка чтения инвентаря хранится как `FsError` (код + params), а не как
  // готовая строка: перевод следует смене локали, а не фиксируется на момент
  // сбоя (та же схема, что у `usePanel.error`).
  const [error, setError] = useState<FsError | null>(null);
  const [connectOpen, setConnectOpen] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [connectBusy, setConnectBusy] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  // Синхронизируем открытие с блокировкой во время рендера (рекомендация
  // React для «производного» состояния): effect с setOpen(false) дает лишний
  // каскадный рендер и запрещен конвенцией lint.
  const [prevDisabled, setPrevDisabled] = useState(disabled);
  const createHost = deps.createHost ?? sshInventory.createHost;
  const setPassword = deps.setPassword ?? sshInventory.setPassword;

  if (prevDisabled !== disabled) {
    setPrevDisabled(disabled);
    if (disabled) {
      setOpen(false);
    }
  }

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

  const selectNewHost = (host: SshHost): void => {
    setHosts((current) => {
      if (current === null || current.some((item) => item.alias === host.alias)) {
        return current;
      }
      return [...current, host];
    });
    setConnectOpen(false);
    setConnectError(null);
    select({ kind: "remote", alias: host.alias });
  };

  const submitConnect = async (data: SshConnectFormData): Promise<void> => {
    setConnectError(null);
    setConnectBusy(true);
    try {
      // Кэш инвентаря может быть пуст после ошибки загрузки, но диалог
      // быстрого подключения должен работать и в этом случае.
      const inventoryHosts = hosts ?? await deps.listHosts();
      const exactHost = inventoryHosts.find(
        (host) =>
          host.hostname === data.hostname &&
          host.user === data.user &&
          host.port === (data.port ?? 22),
      );
      if (exactHost !== undefined) {
        if (data.password !== undefined && setPassword !== undefined) {
          await setPassword(exactHost.alias, data.password);
        }
        setHosts(inventoryHosts);
        selectNewHost(exactHost);
        return;
      }

      const baseAlias = `${data.user}@${data.hostname}`;
      let alias = baseAlias;
      let attempt = 2;
      while (inventoryHosts.some((host) => host.alias === alias)) {
        alias = `${baseAlias}-${attempt}`;
        attempt += 1;
      }

      const draft: HostDraft = {
        hostname: data.hostname,
        user: data.user,
        ...(data.port !== undefined && data.port !== 22 ? { port: data.port } : {}),
      };
      await createHost(alias, draft);
      // Хост уже создан: сразу синхронизируем кэш, чтобы повторная отправка
      // после ошибки сохранения пароля переиспользовала его, а не создала
      // новый alias с суффиксом.
      const createdHost: SshHost = {
        alias,
        hostname: data.hostname,
        user: data.user,
        port: data.port ?? 22,
        identityFile: null,
      };
      setHosts([...inventoryHosts, createdHost]);
      if (data.password !== undefined && setPassword !== undefined) {
        await setPassword(alias, data.password);
      }
      selectNewHost(createdHost);
    } catch (e) {
      setConnectError(fsErrorText(toFsError(e), t));
    } finally {
      setConnectBusy(false);
    }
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
        disabled={disabled}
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
          <button
            type="button"
            role="menuitem"
            className={cx(styles.item, styles.actionItem)}
            data-testid="host-selector-connect-ssh"
            onClick={(e) => {
              e.stopPropagation();
              setConnectError(null);
              setOpen(false);
              setConnectOpen(true);
            }}
          >
            <PlusIcon className={styles.itemIcon} aria-hidden="true" data-testid="host-selector-connect-ssh-icon" />
            {t("hostSelector.connectSsh")}
          </button>
        </div>
      )}
      {connectOpen && (
        <SshConnectDialog
          onSubmit={(data) => void submitConnect(data)}
          onCancel={() => {
            setConnectOpen(false);
            setConnectError(null);
          }}
          error={connectError}
          busy={connectBusy}
        />
      )}
    </div>
  );
}
