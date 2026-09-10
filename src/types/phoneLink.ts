/**
 * Типы канала Phone Link, зеркалящие Rust `core::phone_link::service` и
 * `core::phone_link::server` (передача файлов «телефон ↔ ПК» по QR-коду).
 */

/** Один адрес подключения телефона (зеркало `PhoneLinkEndpoint`). */
export interface PhoneLinkEndpoint {
  readonly ip: string;
  readonly port: number;
  /** Полный URL c токеном в фрагменте `#tk=` (не уходит в HTTP-запросы). */
  readonly url: string;
  /** QR-код URL как inline-SVG (без XML-декларации). */
  readonly qrSvg: string;
}

/** Статус канала (зеркало `PhoneLinkStatus`, команда `phone_link_status`). */
export interface PhoneLinkStatus {
  readonly running: boolean;
  readonly port: number | null;
  readonly host: string;
  readonly root: string | null;
  readonly idleSecs: number;
  readonly endpoints: readonly PhoneLinkEndpoint[];
  /** SHA-256 fingerprint leaf-сертификата канала (при запущенном канале). */
  readonly tlsFingerprint: string | null;
}

/** Причина остановки канала (зеркало `StopReason`). */
export type PhoneLinkStopReason = "idle" | "manual";

/**
 * Запись листинга расшаренной папки телефона (зеркало `PhoneEntry`).
 */
export interface PhoneEntry {
  readonly name: string;
  readonly kind: "file" | "dir";
  readonly size: number;
}

/**
 * Снимок расшаренной папки телефона (зеркало `PhoneDirSnapshot`):
 * дерево «относительный путь → записи», `""` — корень.
 */
export interface PhoneDirSnapshot {
  readonly root: string;
  readonly dirs: Readonly<Record<string, readonly PhoneEntry[]>>;
  readonly ts: number;
}

/**
 * Событие канала (зеркало `PhoneLinkEvent`, событие `phoneLink://event`).
 * Discriminated union по `kind`.
 */
export type PhoneLinkEvent =
  | { readonly kind: "uploadStarted"; readonly id: string; readonly name: string; readonly size: number }
  | { readonly kind: "uploadProgress"; readonly id: string; readonly bytes: number }
  | {
      readonly kind: "uploadDone";
      readonly id: string;
      readonly name: string;
      readonly finalName: string;
      readonly bytes: number;
    }
  | { readonly kind: "uploadFailed"; readonly id: string; readonly name: string; readonly message: string }
  | { readonly kind: "downloadStarted"; readonly id: string; readonly name: string; readonly size: number }
  | { readonly kind: "downloadDone"; readonly id: string; readonly name: string; readonly bytes: number }
  | { readonly kind: "targetMissing" }
  | { readonly kind: "stopped"; readonly reason: PhoneLinkStopReason }
  /** Телефон прислал листинг расшаренной папки (снимок одного уровня). */
  | {
      readonly kind: "phoneDirListed";
      readonly root: string;
      readonly dir: string;
      readonly entries: readonly PhoneEntry[];
    }
  /** ПК запросил файл у телефона (телефон должен ответить стримом). */
  | { readonly kind: "phoneFileRequested"; readonly requestId: string; readonly path: string }
  /** Телефон закрыл вкладку / потерян handle расшаренной папки. */
  | { readonly kind: "phoneLost" };

/** Type guard: значение — {@link PhoneLinkEndpoint}. */
export function isPhoneLinkEndpoint(value: unknown): value is PhoneLinkEndpoint {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const v = value as Record<string, unknown>;
  return (
    typeof v.ip === "string" &&
    typeof v.port === "number" &&
    typeof v.url === "string" &&
    typeof v.qrSvg === "string"
  );
}

/** Type guard: значение — {@link PhoneLinkStatus}. */
export function isPhoneLinkStatus(value: unknown): value is PhoneLinkStatus {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const v = value as Record<string, unknown>;
  return (
    typeof v.running === "boolean" &&
    (v.port === null || typeof v.port === "number") &&
    typeof v.host === "string" &&
    (v.root === null || typeof v.root === "string") &&
    typeof v.idleSecs === "number" &&
    Array.isArray(v.endpoints) &&
    v.endpoints.every(isPhoneLinkEndpoint)
  );
}

/** Type guard: значение — {@link PhoneEntry}. */
export function isPhoneEntry(value: unknown): value is PhoneEntry {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const v = value as Record<string, unknown>;
  return (
    typeof v.name === "string" &&
    (v.kind === "file" || v.kind === "dir") &&
    typeof v.size === "number"
  );
}

/** Type guard: значение — {@link PhoneDirSnapshot}. */
export function isPhoneDirSnapshot(value: unknown): value is PhoneDirSnapshot {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const v = value as Record<string, unknown>;
  if (
    typeof v.root !== "string" ||
    typeof v.ts !== "number" ||
    typeof v.dirs !== "object" ||
    v.dirs === null
  ) {
    return false;
  }
  return Object.values(v.dirs as Record<string, unknown>).every(
    (entries) => Array.isArray(entries) && entries.every(isPhoneEntry),
  );
}

/**
 * Type guard: значение — {@link PhoneLinkEvent}.
 *
 * payload события приходит через границу Tauri — форма валидируется на
 * приёме (валидация на границе, а не `as`-каст на месте потребления).
 */
export function isPhoneLinkEvent(value: unknown): value is PhoneLinkEvent {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const v = value as Record<string, unknown>;
  switch (v.kind) {
    case "uploadStarted":
    case "downloadStarted":
      return typeof v.id === "string" && typeof v.name === "string" && typeof v.size === "number";
    case "uploadProgress":
      return typeof v.id === "string" && typeof v.bytes === "number";
    case "uploadDone":
      return (
        typeof v.id === "string" &&
        typeof v.name === "string" &&
        typeof v.finalName === "string" &&
        typeof v.bytes === "number"
      );
    case "uploadFailed":
      return (
        typeof v.id === "string" && typeof v.name === "string" && typeof v.message === "string"
      );
    case "downloadDone":
      return typeof v.id === "string" && typeof v.name === "string" && typeof v.bytes === "number";
    case "targetMissing":
      return true;
    case "stopped":
      return v.reason === "idle" || v.reason === "manual";
    case "phoneDirListed": {
      if (
        typeof v.root !== "string" ||
        typeof v.dirs !== "object" ||
        v.dirs === null ||
        Array.isArray(v.dirs)
      ) {
        return false;
      }
      return Object.values(v.dirs as Record<string, unknown>).every(
        (entries) => Array.isArray(entries) && entries.every(isPhoneEntry),
      );
    }
    case "phoneFileRequested":
      return typeof v.requestId === "string" && typeof v.path === "string";
    case "phoneLost":
      return true;
    default:
      return false;
  }
}
