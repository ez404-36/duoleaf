import type { JSX } from "react";
import { useCallback, useEffect, useState } from "react";
import type { Reachability, SshHost } from "@/types/sshHost";
import { isReachable } from "@/types/sshHost";
import * as inventory from "@/services/sshInventory";
import type { FsError } from "@/types/fsError";
import { toFsError } from "@/types/fsError";
import { fsErrorText } from "@/lib/fsErrorText";
import { useSettings } from "@/settings/useSettings";
import { Button } from "@/ui/Button";
import styles from "./HostList.module.css";

/** Состояние reachability-проверки для одного хоста. */
type ProbeState =
  | { readonly kind: "idle" }
  | { readonly kind: "checking" }
  | { readonly kind: "done"; readonly result: Reachability };

/** Инъекция зависимостей — для тестируемости без Tauri. */
export interface HostListDeps {
  readonly listHosts: () => Promise<SshHost[]>;
  readonly checkReachability: (host: string, port: number) => Promise<Reachability>;
}

const defaultDeps: HostListDeps = {
  listHosts: inventory.listHosts,
  checkReachability: (host, port) => inventory.checkReachability(host, port),
};

export interface HostListProps {
  /** Вызывается при выборе хоста (двойной клик / Enter). */
  readonly onSelect?: (host: SshHost) => void;
  /** Переопределение зависимостей (тесты). */
  readonly deps?: HostListDeps;
}

/** Объединяет CSS-классы, отбрасывая пустые/undefined (только презентация). */
function cx(...classes: Array<string | undefined | false>): string {
  return classes.filter((c): c is string => Boolean(c)).join(" ");
}

function hostDetail(host: SshHost): string {
  const userPart = host.user ? `${host.user}@` : "";
  return `${userPart}${host.hostname}:${host.port}`;
}

function statusLabel(
  probe: ProbeState,
): { text: string; className: string | undefined } | null {
  switch (probe.kind) {
    case "idle":
      return null;
    case "checking":
      return { text: "проверка…", className: styles.statusChecking };
    case "done":
      return isReachable(probe.result)
        ? { text: "доступен", className: styles.statusReachable }
        : { text: "недоступен", className: styles.statusUnreachable };
  }
}

export function HostList({ onSelect, deps = defaultDeps }: HostListProps): JSX.Element {
  const { t } = useSettings();
  const [hosts, setHosts] = useState<SshHost[] | null>(null);
  // Ошибка чтения инвентаря хранится как `FsError` (код + params), а не как
  // готовая строка: перевод следует смене локали, а не фиксируется на момент
  // сбоя (та же схема, что у `usePanel.error`).
  const [error, setError] = useState<FsError | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [probes, setProbes] = useState<Record<string, ProbeState>>({});

  const load = useCallback(async () => {
    setError(null);
    try {
      setHosts(await deps.listHosts());
    } catch (e) {
      setError(toFsError(e));
      setHosts([]);
    }
  }, [deps]);

  useEffect(() => {
    void load();
  }, [load]);

  const probe = useCallback(
    async (host: SshHost) => {
      setProbes((prev) => ({ ...prev, [host.alias]: { kind: "checking" } }));
      try {
        const result = await deps.checkReachability(host.hostname, host.port);
        setProbes((prev) => ({ ...prev, [host.alias]: { kind: "done", result } }));
      } catch (e) {
        // Сбой самой команды проверки трактуется как недоступность: причина
        // переводится по коду (`fsErrorText`), а не подставляется техническим
        // текстом ОС — `reason` попадает в UI наравне с ответом backend.
        setProbes((prev) => ({
          ...prev,
          [host.alias]: {
            kind: "done",
            result: { status: "unreachable", reason: fsErrorText(e, t) },
          },
        }));
      }
    },
    [deps, t],
  );

  if (hosts === null) {
    return <div className={styles.empty}>Загрузка…</div>;
  }

  return (
    <div className={styles.container} data-testid="host-list">
      <div className={styles.header}>
        <span className={styles.title}>SSH-хосты</span>
      </div>
      {error !== null && (
        <div className={styles.error} role="alert">
          {fsErrorText(error, t)}
        </div>
      )}
      {hosts.length === 0 && error === null ? (
        <div className={styles.empty}>Хостов нет — добавьте запись в ~/.ssh/config.</div>
      ) : (
        <ul className={styles.list}>
          {hosts.map((host) => {
            const label = statusLabel(probes[host.alias] ?? { kind: "idle" });
            const isSelected = selected === host.alias;
            return (
              <li
                key={host.alias}
                className={cx(styles.row, isSelected && styles.rowSelected)}
                data-testid={`host-row-${host.alias}`}
                aria-selected={isSelected}
                onClick={() => {
                  setSelected(host.alias);
                }}
                onDoubleClick={() => onSelect?.(host)}
              >
                <div className={styles.rowMain}>
                  <span className={styles.alias}>{host.alias}</span>
                  <span className={styles.detail}>{hostDetail(host)}</span>
                </div>
                {label !== null && (
                  <span className={cx(styles.status, label.className)}>{label.text}</span>
                )}
                <CustomButton
                  label="Проверить"
                  onClick={(e) => {
                    e.stopPropagation();
                    void probe(host);
                  }}
                />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Кастомная кнопка (нативные элементы не используются напрямую в списке). */
interface CustomButtonProps {
  readonly label: string;
  readonly onClick: (e: React.MouseEvent) => void;
}

function CustomButton({ label, onClick }: CustomButtonProps): JSX.Element {
  return (
    <Button size="sm" onClick={onClick}>
      {label}
    </Button>
  );
}
