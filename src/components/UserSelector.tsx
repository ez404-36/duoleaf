import type { JSX } from "react";
import { useEffect, useRef, useState } from "react";
import type { PanelSource } from "@/types/panel";
import type { SshHost } from "@/types/sshHost";
import * as sshInventory from "@/services/sshInventory";
import * as fs from "@/services/fs";
import { useSettings } from "@/settings/useSettings";
import UserIcon from "@/assets/icons/user.svg?react";
import styles from "./UserSelector.module.css";

/** Инъекция зависимостей — для тестируемости без Tauri. */
export interface UserSelectorDeps {
  readonly listHosts: () => Promise<SshHost[]>;
  /** Имя текущего ОС-пользователя (инфо-индикатор для local-источника). */
  readonly localUsername: () => Promise<string | null>;
}

const defaultDeps: UserSelectorDeps = {
  listHosts: sshInventory.listHosts,
  localUsername: fs.localUsername,
};

export interface UserSelectorProps {
  /** Текущий источник панели (для подсветки активного пользователя). */
  readonly source: PanelSource;
  /**
   * Выбор пользователя сессии (только для remote-источника). Вызывающий
   * (обычно `DualPanelManager`) отвечает за фактическое переподключение с
   * `userOverride` — этот компонент только сообщает о намерении.
   */
  readonly onSelect: (user: string) => void;
  /**
   * Блокирует remote-триггер и открытый popover (напр. пока идёт
   * SSH-handshake). Local-триггер остается informational-disabled как раньше.
   */
  readonly disabled?: boolean | undefined;
  /** Переопределение зависимостей (тесты). */
  readonly deps?: UserSelectorDeps;
}

/** Объединяет CSS-классы, отбрасывая пустые/undefined. */
function cx(...classes: Array<string | undefined | false>): string {
  return classes.filter((c): c is string => Boolean(c)).join(" ");
}

/**
 * Селектор пользователя сессии панели.
 *
 * **Remote:** кастомный popover с фиксированным набором — текущий `User`
 * хоста из инвентаря `~/.ssh/config` (или `root`, если он не задан) и `root`,
 * если он не совпадает с уже показанным пунктом. Список НЕ запрашивается с
 * сервера (это потребовало бы remote exec/`getent`, запрещённого
 * архитектурой) — только фиксированные кандидаты. Выбор прогоняется через
 * `DualPanelManager.changeUserFor` — тот же TOFU/PasswordPrompt-флоу, что и
 * `HostSelector` (смена пользователя того же alias открывает НЕЗАВИСИМУЮ
 * SFTP-сессию).
 *
 * **Local:** только инфо-индикатор текущего ОС-пользователя
 * (`fs.localUsername`) — триггер задизейблен, popover не открывается.
 * Duoleaf не делает remote exec и не поднимает привилегии локального
 * процесса (нет pkexec/UAC-подобного механизма) — реальная смена ОС-
 * пользователя вне архитектуры и объёма этой итерации.
 */
export function UserSelector({
  source,
  onSelect,
  disabled = false,
  deps = defaultDeps,
}: UserSelectorProps): JSX.Element {
  const { t } = useSettings();
  const [open, setOpen] = useState(false);
  const [inventoryUser, setInventoryUser] = useState<string | null>(null);
  const [localUser, setLocalUser] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  // Закрытие при внешней блокировке — «производное» состояние во время рендера
  // (см. комментарий HostSelector): это не подписка на внешнюю систему.
  const [prevDisabled, setPrevDisabled] = useState(disabled);

  // Ленивая загрузка User хоста из инвентаря при первом открытии — та же
  // схема, что у HostSelector (список не запрашивается, пока попап закрыт).
  useEffect(() => {
    if (!open || inventoryUser !== null || source.kind !== "remote") {
      return;
    }
    let cancelled = false;
    deps
      .listHosts()
      .then((hosts) => {
        if (cancelled) {
          return;
        }
        const host = hosts.find((h) => h.alias === source.alias);
        setInventoryUser(host?.user ?? "root");
      })
      .catch(() => {
        if (!cancelled) {
          setInventoryUser("root");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, inventoryUser, source, deps]);

  // Инфо-индикатор ОС-пользователя для local — загружается один раз при
  // монтировании на local-источнике (не по требованию открытия, т.к. это
  // просто текст на всегда видимом задизейбленном триггере, не popover-
  // содержимое).
  useEffect(() => {
    if (source.kind !== "local" || localUser !== null) {
      return;
    }
    let cancelled = false;
    deps
      .localUsername()
      .then((name) => {
        if (!cancelled) {
          setLocalUser(name);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLocalUser(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [source, localUser, deps]);

  if (prevDisabled !== disabled) {
    setPrevDisabled(disabled);
    if (disabled) {
      setOpen(false);
    }
  }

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

  if (source.kind !== "remote") {
    return (
      <div ref={rootRef} className={styles.root}>
        <UserIcon className={styles.icon} aria-hidden="true" data-testid="user-selector-icon" />
        <button
          type="button"
          className={styles.trigger}
          disabled
          title={t("userSelector.unavailableLocal")}
          aria-label={t("userSelector.unavailableLocal")}
          data-testid="user-selector-trigger"
        >
          {localUser ?? "\u2014"}
        </button>
      </div>
    );
  }

  const currentLabel = source.user ?? inventoryUser ?? "root";
  const candidates = [...new Set([inventoryUser ?? currentLabel, "root"])];

  const select = (user: string): void => {
    onSelect(user);
    setOpen(false);
  };

  return (
    <div ref={rootRef} className={styles.root}>
      <UserIcon className={styles.icon} aria-hidden="true" data-testid="user-selector-icon" />
      <button
        type="button"
        className={styles.trigger}
        aria-label={t("userSelector.open")}
        aria-haspopup="true"
        aria-expanded={open}
        disabled={disabled}
        data-testid="user-selector-trigger"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
      >
        {currentLabel}
      </button>
      {open && (
        <div className={styles.menu} role="menu" data-testid="user-selector-menu">
          {candidates.map((user) => (
            <button
              key={user}
              type="button"
              role="menuitem"
              className={cx(styles.item, user === currentLabel && styles.itemActive)}
              data-testid={`user-selector-${user}`}
              onClick={(e) => {
                e.stopPropagation();
                select(user);
              }}
            >
              {user}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
