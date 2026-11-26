/**
 * Обёртка над Tauri-командами SSH-инвентаря.
 * Валидирует данные на границе (см. AGENTS.md — root cause, валидация на входе).
 *
 * Реджекты нормализуются в `FsError` общей обёрткой `invokeCommand`: у ошибок
 * этого домена есть переводимые коды (`sshAliasExists`, `sshHostKeyChanged`, …)
 * и параметры подстановки (`alias`, `fingerprint`) — их разбирает
 * `@/lib/fsErrorText`.
 */
import { invokeCommand } from "./command";
import type { HostDraft, Reachability, SshHost } from "@/types/sshHost";
import { isSshHost } from "@/types/sshHost";
import type { HostKeyDecision } from "@/types/hostKey";
import { isHostKeyDecision } from "@/types/hostKey";

/** Возвращает список хостов из `~/.ssh/config`. */
export async function listHosts(): Promise<SshHost[]> {
  const raw = await invokeCommand("ssh_list_hosts");
  if (!Array.isArray(raw) || !raw.every(isSshHost)) {
    throw new Error("ssh_list_hosts вернул данные неожиданного формата");
  }
  return raw;
}

/** Создаёт новый хост. */
export async function createHost(alias: string, draft: HostDraft): Promise<void> {
  await invokeCommand("ssh_create_host", { alias, draft });
}

/** Редактирует существующий хост. */
export async function editHost(alias: string, draft: HostDraft): Promise<void> {
  await invokeCommand("ssh_edit_host", { alias, draft });
}

/** Удаляет хост. */
export async function deleteHost(alias: string): Promise<void> {
  await invokeCommand("ssh_delete_host", { alias });
}

/** Переименовывает хост. */
export async function renameHost(oldAlias: string, newAlias: string): Promise<void> {
  await invokeCommand("ssh_rename_host", { oldAlias, newAlias });
}

/** Проверяет доступность хоста TCP-подключением. */
export async function checkReachability(
  host: string,
  port: number,
  timeoutMs?: number,
): Promise<Reachability> {
  const result = await invokeCommand("ssh_check_reachability", { host, port, timeoutMs });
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

/**
 * Результат попытки подключения (зеркало Rust `ConnectResult`).
 *
 * `needsPassword: true` (при `connected: false`) означает, что host-key был
 * принят (или уже доверен), но ни один метод аутентификации не сработал —
 * UI должен показать {@link PasswordPrompt}, а не просто toast с ошибкой.
 */
export interface ConnectResult {
  readonly connected: boolean;
  readonly hostKeyDecision: HostKeyDecision | null;
  readonly needsPassword: boolean;
  /** Попытка отменена пользователем (`ssh_connect_cancel`) — результат не читается. */
  readonly cancelled?: boolean;
}

function isConnectResult(value: unknown): value is ConnectResult {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const v = value as Record<string, unknown>;
  return (
    typeof v.connected === "boolean" &&
    typeof v.needsPassword === "boolean" &&
    (v.cancelled === undefined || typeof v.cancelled === "boolean") &&
    (v.hostKeyDecision === undefined ||
      v.hostKeyDecision === null ||
      isHostKeyDecision(v.hostKeyDecision))
  );
}

/** Счётчик id операций подключения (та же схема, что у transfer в `fs`). */
let connectCounter = 0;

/** Генерирует уникальный id попытки подключения для backend-реестра отмены. */
export function newConnectOperationId(): string {
  connectCounter += 1;
  return `connect-${Date.now().toString()}-${connectCounter.toString()}`;
}

/**
 * Подключается (или переиспользует существующую сессию) к remote-хосту.
 *
 * Двухфазный TOFU-флоу: первый вызов с `trustUnknown=false` — если host-key
 * неизвестен/изменился, возвращает `connected: false` с
 * {@link HostKeyDecision} для показа {@link HostKeyPrompt}. После подтверждения
 * пользователем — повторный вызов с `trustUnknown=true` подключается и
 * сохраняет ключ в `known_hosts` (следующие подключения уже не спросят).
 *
 * Если аутентификация (agent/ключ/пароль из keychain) не сработала —
 * возвращает `connected: false, needsPassword: true`: UI должен показать
 * {@link PasswordPrompt}, сохранить введённый пароль через {@link setPassword}
 * и повторить `connect`.
 *
 * `userOverride`, если задан, переопределяет SSH-пользователя для ЭТОГО
 * подключения без изменения `~/.ssh/config` (переключение из `UserSelector`,
 * напр. на `root`). Разные `userOverride` для одного `alias` открывают
 * НЕЗАВИСИМЫЕ сессии (см. backend `TransportManager` — составной ключ пула).
 */
export async function connect(
  alias: string,
  trustUnknown: boolean,
  userOverride?: string,
  connectId?: string,
): Promise<ConnectResult> {
  const result = await invokeCommand("ssh_connect", {
    alias,
    trustUnknown,
    userOverride: userOverride ?? null,
    connectId: connectId ?? null,
  });
  if (!isConnectResult(result)) {
    throw new Error("ssh_connect вернул данные неожиданного формата");
  }
  return result;
}

/**
 * Отменяет активную попытку подключения по id (см. `newConnectOperationId`).
 * Возвращает `true`, если попытка ещё была в полёте; после завершения — no-op.
 */
export async function cancelConnect(connectId: string): Promise<boolean> {
  const result = await invokeCommand("ssh_connect_cancel", { connectId });
  return result === true;
}

/**
 * Сохраняет пароль хоста `alias` в системном keychain. Вызывается после
 * ввода пароля в {@link PasswordPrompt}, перед повторным {@link connect}.
 */
export async function setPassword(alias: string, password: string): Promise<void> {
  await invokeCommand("ssh_set_password", { alias, password });
}

/** Удаляет сохранённый пароль хоста `alias` из keychain. */
export async function deletePassword(alias: string): Promise<void> {
  await invokeCommand("ssh_delete_password", { alias });
}
