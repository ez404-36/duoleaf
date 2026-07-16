/**
 * Типы SSH-инвентаря, зеркалящие Rust-структуры `core::ssh`.
 * См. docs/glossary.md — «alias», «Пул сессий».
 */

/** Порт SSH по умолчанию. */
export const DEFAULT_SSH_PORT = 22;

/**
 * Один хост инвентаря (зеркало `SshHost` в Rust).
 */
export interface SshHost {
  /** Alias — первый паттерн блока `Host`, ключ хоста. */
  readonly alias: string;
  /** Адрес (`HostName`); если не задан в конфиге, равен alias. */
  readonly hostname: string;
  /** Пользователь (`User`), если задан. */
  readonly user: string | null;
  /** Порт (`Port`); по умолчанию {@link DEFAULT_SSH_PORT}. */
  readonly port: number;
  /** Путь к ключу (`IdentityFile`), если задан. */
  readonly identityFile: string | null;
}

/**
 * Черновик для создания/редактирования хоста (зеркало `HostDraft`).
 * Все поля опциональны; `undefined`/пропуск означает «не задавать директиву».
 */
export interface HostDraft {
  readonly hostname?: string;
  readonly user?: string;
  readonly port?: number;
  readonly identityFile?: string;
}

/** Статус доступности хоста (зеркало `Reachability`). */
export type Reachability =
  | { readonly status: "reachable" }
  | { readonly status: "unreachable"; readonly reason: string };

/** Доступен ли хост по результату проверки. */
export function isReachable(r: Reachability): boolean {
  return r.status === "reachable";
}

/**
 * Type guard: является ли значение корректным {@link SshHost}.
 * Используется для валидации данных, приходящих с backend через `invoke`.
 */
export function isSshHost(value: unknown): value is SshHost {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const v = value as Record<string, unknown>;
  return (
    typeof v.alias === "string" &&
    typeof v.hostname === "string" &&
    (v.user === null || typeof v.user === "string") &&
    typeof v.port === "number" &&
    (v.identityFile === null || typeof v.identityFile === "string")
  );
}
