/**
 * Типы канала Duoleaf Link, зеркалящие Rust `core::duoleaf_link::service` и
 * `core::duoleaf_link::server` (передача файлов «устройство ↔ ПК» по QR-коду).
 */

/** Один адрес подключения телефона (зеркало `DuoleafLinkEndpoint`). */
export interface DuoleafLinkEndpoint {
  readonly ip: string;
  readonly port: number;
  /** Полный URL c токеном в фрагменте `#tk=` (не уходит в HTTP-запросы). */
  readonly url: string;
  /** QR-код URL как inline-SVG (без XML-декларации). */
  readonly qrSvg: string;
}

/** Статус канала (зеркало `DuoleafLinkStatus`, команда `duoleaf_link_status`). */
export interface DuoleafLinkStatus {
  readonly running: boolean;
  readonly port: number | null;
  readonly host: string;
  readonly root: string | null;
  /** Короткий код сопряжения телевизора (при запущенном канале). */
  readonly tvPairingCode: string | null;
  readonly idleSecs: number;
  readonly endpoints: readonly DuoleafLinkEndpoint[];
  /** SHA-256 fingerprint leaf-сертификата канала (при запущенном канале). */
  readonly tlsFingerprint: string | null;
}

/** Причина остановки канала (зеркало `StopReason`). */
export type DuoleafLinkStopReason = "idle" | "manual";

/**
 * Запись листинга расшаренной папки телефона (зеркало `DeviceEntry`).
 */
export interface DeviceEntry {
  readonly name: string;
  readonly kind: "file" | "dir";
  readonly size: number;
}

/**
 * Снимок расшаренной папки телефона (зеркало `DeviceDirSnapshot`):
 * дерево «относительный путь → записи», `""` — корень.
 */
export interface DeviceDirSnapshot {
  readonly root: string;
  readonly dirs: Readonly<Record<string, readonly DeviceEntry[]>>;
  readonly ts: number;
}

/**
 * Событие канала (зеркало `DuoleafLinkEvent`, событие `duoleafLink://event`).
 * Discriminated union по `kind`.
 */
export type DuoleafLinkEvent =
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
  | { readonly kind: "stopped"; readonly reason: DuoleafLinkStopReason }
  /** Устройство прислал листинг расшаренной папки (рекурсивный снимок). */
  | {
      readonly kind: "deviceDirListed";
      readonly root: string;
      readonly dirs: Readonly<Record<string, readonly DeviceEntry[]>>;
    }
  /** ПК запросил файл у телефона (устройство должно ответить стримом). */
  | { readonly kind: "deviceFileRequested"; readonly requestId: string; readonly path: string }
  /** Метаданные завершенного HTTP-запроса для activity-log (тела не передаются). */
  | {
      readonly kind: "requestLogged";
      readonly ts: number;
      readonly method: string;
      readonly path: string;
      readonly status: number;
      readonly remoteAddr: string;
      readonly durationMs: number;
    }
  /** Устройство закрыло вкладку / потерян handle расшаренной папки. */

/** Type guard: значение — {@link DuoleafLinkEndpoint}. */
export function isDuoleafLinkEndpoint(value: unknown): value is DuoleafLinkEndpoint {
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

/** Type guard: значение — {@link DuoleafLinkStatus}. */
export function isDuoleafLinkStatus(value: unknown): value is DuoleafLinkStatus {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const v = value as Record<string, unknown>;
  return (
    typeof v.running === "boolean" &&
    (v.port === null || typeof v.port === "number") &&
    typeof v.host === "string" &&
    (v.root === null || typeof v.root === "string") &&
    (v.tvPairingCode === null || typeof v.tvPairingCode === "string") &&
    typeof v.idleSecs === "number" &&
    Array.isArray(v.endpoints) &&
    v.endpoints.every(isDuoleafLinkEndpoint) &&
    (v.tlsFingerprint === null || typeof v.tlsFingerprint === "string")
  );
}

/** Type guard: значение — {@link DeviceEntry}. */
export function isDeviceEntry(value: unknown): value is DeviceEntry {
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

/** Type guard: значение — {@link DeviceDirSnapshot}. */
export function isDeviceDirSnapshot(value: unknown): value is DeviceDirSnapshot {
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
    (entries) => Array.isArray(entries) && entries.every(isDeviceEntry),
  );
}

/**
 * Type guard: значение — {@link DuoleafLinkEvent}.
 *
 * payload события приходит через границу Tauri — форма валидируется на
 * приёме (валидация на границе, а не `as`-каст на месте потребления).
 */
export function isDuoleafLinkEvent(value: unknown): value is DuoleafLinkEvent {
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
    case "deviceDirListed": {
      if (
        typeof v.root !== "string" ||
        typeof v.dirs !== "object" ||
        v.dirs === null ||
        Array.isArray(v.dirs)
      ) {
        return false;
      }
      return Object.values(v.dirs as Record<string, unknown>).every(
        (entries) => Array.isArray(entries) && entries.every(isDeviceEntry),
      );
    }
    case "deviceFileRequested":
      return typeof v.requestId === "string" && typeof v.path === "string";
    case "requestLogged":
      return (
        typeof v.ts === "number" &&
        typeof v.method === "string" &&
        typeof v.path === "string" &&
        typeof v.status === "number" &&
        typeof v.remoteAddr === "string" &&
        typeof v.durationMs === "number"
      );
    default:
      return false;
  }
}
