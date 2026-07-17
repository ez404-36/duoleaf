/**
 * Обёртка над Tauri-командами SSH-инвентаря.
 * Валидирует данные на границе (см. AGENTS.md — root cause, валидация на входе).
 */
import { invoke } from "@tauri-apps/api/core";
import type { HostDraft, Reachability, SshHost } from "@/types/sshHost";
import { isSshHost } from "@/types/sshHost";
import type { HostKeyDecision } from "@/types/hostKey";
import { isHostKeyDecision } from "@/types/hostKey";

/** Возвращает список хостов из `~/.ssh/config`. */
export async function listHosts(): Promise<SshHost[]> {
  const raw = await invoke("ssh_list_hosts");
  if (!Array.isArray(raw) || !raw.every(isSshHost)) {
    throw new Error("ssh_list_hosts вернул данные неожиданного формата");
  }
  return raw;
}

/** Создаёт новый хост. */
export async function createHost(alias: string, draft: HostDraft): Promise<void> {
  await invoke("ssh_create_host", { alias, draft });
}

/** Редактирует существующий хост. */
export async function editHost(alias: string, draft: HostDraft): Promise<void> {
  await invoke("ssh_edit_host", { alias, draft });
}

/** Удаляет хост. */
export async function deleteHost(alias: string): Promise<void> {
  await invoke("ssh_delete_host", { alias });
}

/** Переименовывает хост. */
export async function renameHost(oldAlias: string, newAlias: string): Promise<void> {
  await invoke("ssh_rename_host", { oldAlias, newAlias });
}

/** Проверяет доступность хоста TCP-подключением. */
export async function checkReachability(
  host: string,
  port: number,
  timeoutMs?: number,
): Promise<Reachability> {
  const result = await invoke("ssh_check_reachability", { host, port, timeoutMs });
  if (!isReachabilityResult(result)) {
    throw new Error("ssh_check_reachability вернул данные неожиданного формата");
  }
  return result;
}

function isReachabilityResult(value: unknown): value is Reachability {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const v = value as Record<string, unknown>;
  if (v.status === "reachable") {
    return true;
  }
  return v.status === "unreachable" && typeof v.reason === "string";
}

/** Результат попытки подключения (зеркало Rust `ConnectResult`). */
export interface ConnectResult {
  readonly connected: boolean;
  readonly hostKeyDecision: HostKeyDecision | null;
}

function isConnectResult(value: unknown): value is ConnectResult {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const v = value as Record<string, unknown>;
  return (
    typeof v.connected === "boolean" &&
    (v.hostKeyDecision === undefined ||
      v.hostKeyDecision === null ||
      isHostKeyDecision(v.hostKeyDecision))
  );
}

/**
 * Подключается (или переиспользует существующую сессию) к remote-хосту.
 *
 * Двухфазный TOFU-флоу: первый вызов с `trustUnknown=false` — если host-key
 * неизвестен/изменился, возвращает `connected: false` с
 * {@link HostKeyDecision} для показа {@link HostKeyPrompt}. После подтверждения
 * пользователем — повторный вызов с `trustUnknown=true` подключается и
 * сохраняет ключ в `known_hosts` (следующие подключения уже не спросят).
 */
export async function connect(alias: string, trustUnknown: boolean): Promise<ConnectResult> {
  const result = await invoke("ssh_connect", { alias, trustUnknown });
  if (!isConnectResult(result)) {
    throw new Error("ssh_connect вернул данные неожиданного формата");
  }
  return result;
}
