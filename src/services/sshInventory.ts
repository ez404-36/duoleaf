/**
 * Обёртка над Tauri-командами SSH-инвентаря.
 * Валидирует данные на границе (см. AGENTS.md — root cause, валидация на входе).
 */
import { invoke } from "@tauri-apps/api/core";
import type { HostDraft, Reachability, SshHost } from "@/types/sshHost";
import { isSshHost } from "@/types/sshHost";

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
