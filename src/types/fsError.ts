/**
 * Коды ошибок команд, зеркалящие Rust `core::fs_error`.
 *
 * Tauri-команды реджектятся структурой `{ code, params, message }`, а не голой
 * строкой: `code` позволяет показать переводимое сообщение («Нет доступа»)
 * вместо дампа `io::Error` в локали ОС, `params` подставляет конкретику в
 * шаблон («Хост «web» не найден»), а `message` сохраняет технические детали
 * для диагностики и для фолбэка при коде `other`.
 *
 * Схема общая для всех доменов — файловые операции, SSH, архивы, поиск.
 * Префикс `Fs` в именах исторический (схема родилась на файловых операциях):
 * новые домены переиспользуют её, а не заводят параллельную.
 *
 * Нормализация реджекта в {@link FsError} — `invokeCommand` в
 * `@/services/command`; перевод кода в текст — `@/lib/fsErrorText`.
 */

/** Машинночитаемый код ошибки команды (зеркало Rust `FsErrorCode`). */
export type FsErrorCode =
  | "permissionDenied"
  | "notFound"
  | "notADirectory"
  | "alreadyExists"
  | "directoryNotEmpty"
  | "sshAuthFailed"
  | "sshHostKeyUnknown"
  | "sshHostKeyChanged"
  | "sshKeyLoadFailed"
  | "sshHostNotFound"
  | "sshNoHome"
  | "sshInvalidAlias"
  | "sshAliasExists"
  | "sshAliasNotFound"
  | "archiveUnknownFormat"
  | "archiveSourceMissing"
  | "archiveUnsafeEntry"
  | "searchInvalidPattern"
  | "duoleafLinkAlreadyRunning"
  | "duoleafLinkNoNetwork"
  | "duoleafLinkStartFailed"
  | "duoleafLinkPortInUse"
  | "duoleafLinkInvalidPort"
  | "mtpDeviceBusy"
  | "mtpDeviceGone"
  | "mtpExclusiveAccess"
  | "insufficientStorage"
  | "invalidPath"
  | "other";

/**
 * Все коды в порядке объявления Rust-энума — единственный источник правды о
 * составе union-а для рантайм-проверок ({@link isFsErrorCode}) и для
 * исчерпывающих таблиц перевода.
 */
export const FS_ERROR_CODES: readonly FsErrorCode[] = [
  "permissionDenied",
  "notFound",
  "notADirectory",
  "alreadyExists",
  "directoryNotEmpty",
  "sshAuthFailed",
  "sshHostKeyUnknown",
  "sshHostKeyChanged",
  "sshKeyLoadFailed",
  "sshHostNotFound",
  "sshNoHome",
  "sshInvalidAlias",
  "sshAliasExists",
  "sshAliasNotFound",
  "archiveUnknownFormat",
  "archiveSourceMissing",
  "archiveUnsafeEntry",
  "searchInvalidPattern",
  "duoleafLinkAlreadyRunning",
  "duoleafLinkNoNetwork",
  "duoleafLinkStartFailed",
  "duoleafLinkPortInUse",
  "duoleafLinkInvalidPort",
  "mtpDeviceBusy",
  "mtpDeviceGone",
  "mtpExclusiveAccess",
  "insufficientStorage",
  "invalidPath",
  "other",
];

/** Type guard: значение — известный код ошибки команды. */
export function isFsErrorCode(value: unknown): value is FsErrorCode {
  return typeof value === "string" && (FS_ERROR_CODES as readonly string[]).includes(value);
}

/**
 * Параметры подстановки в шаблон перевода (зеркало Rust `ErrorParams`).
 *
 * Только строковые значения: backend сериализует `BTreeMap<String, String>`,
 * а числа/объекты в шаблон сообщения не подставляются.
 */
export type FsErrorParams = Readonly<Record<string, string>>;

/** Пустая карта параметров — общий иммутабельный дефолт. */
export const EMPTY_FS_ERROR_PARAMS: FsErrorParams = Object.freeze({});

/**
 * Type guard: значение — карта строковых параметров.
 *
 * Проверяются и значения, а не только тип контейнера: попадание не-строки
 * (напр. вложенного объекта) означает рассинхрон контракта с backend, и его
 * нужно поймать на границе, а не молча подставить `[object Object]` в текст.
 */
export function isFsErrorParams(value: unknown): value is FsErrorParams {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  return Object.values(value).every((v) => typeof v === "string");
}

/**
 * Payload реджекта Tauri-команды (зеркало Rust `CommandError`).
 *
 * `params` опционально на уровне типа: поле добавлено позже, и payload без
 * него остаётся валидным (обратная совместимость контракта).
 */
export interface FsErrorPayload {
  readonly code: FsErrorCode;
  readonly params?: FsErrorParams;
  readonly message: string;
}

/**
 * Type guard для payload-а реджекта, приходящего через границу Tauri.
 *
 * `params` необязателен: поле добавлено позже, и payload без него — валидный
 * контракт (трактуется как пустая карта). Присутствующее, но некорректное
 * `params` отвергается — это рассинхрон, а не совместимость.
 */
export function isFsErrorPayload(value: unknown): value is FsErrorPayload {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const v = value as Record<string, unknown>;
  if (!isFsErrorCode(v.code) || typeof v.message !== "string") {
    return false;
  }
  return v.params === undefined || isFsErrorParams(v.params);
}

/**
 * Ошибка команды с машинночитаемым кодом и параметрами сообщения.
 *
 * Наследуется от `Error` намеренно: Tauri реджектит команды значением, а не
 * `Error`-объектом, и весь существующий код нормализует такие реджекты как
 * `e instanceof Error ? e.message : String(e)`. Наследование сохраняет для них
 * рабочий `.message` (мост совместимости), одновременно давая новым
 * потребителям поля {@link code} и {@link params} для перевода.
 */
export class FsError extends Error {
  /** Код для перевода в пользовательское сообщение. */
  readonly code: FsErrorCode;

  /** Значения подстановки в шаблон перевода (`{alias}`, `{path}`, …). */
  readonly params: FsErrorParams;

  constructor(code: FsErrorCode, message: string, params: FsErrorParams = EMPTY_FS_ERROR_PARAMS) {
    super(message);
    this.name = "FsError";
    this.code = code;
    this.params = params;
    // Прототип восстанавливается явно: при компиляции в ES5-цели `extends`
    // от встроенного Error ломает цепочку прототипов, и `instanceof FsError`
    // перестаёт работать. Целевой ES2022 этим не страдает, но строка делает
    // класс безопасным независимо от настроек сборки.
    Object.setPrototypeOf(this, FsError.prototype);
  }
}

/** Type guard: значение — {@link FsError} (а не произвольная `Error`). */
export function isFsError(value: unknown): value is FsError {
  return value instanceof FsError;
}

/**
 * Приводит произвольное отклонённое значение к {@link FsError}.
 *
 * Единственная точка разбора формы реджекта — используется и на границе
 * Tauri (`invokeCommand` в `@/services/command`), и в хуках, которые ловят
 * ошибки инъецированных загрузчиков (`usePanel`, `useFileTree`): их загрузчик
 * может бросить что угодно, а состояние должно единообразно нести код.
 *
 * - валидная структура `{ code, params?, message }` с backend → код и
 *   параметры сохраняются (отсутствие `params` → пустая карта);
 * - уже готовый `FsError` → возвращается как есть;
 * - `Error`/строка/прочее → код `other`, текст сохраняется (диагностика не
 *   теряется).
 */
export function toFsError(rejection: unknown): FsError {
  if (rejection instanceof FsError) {
    return rejection;
  }
  if (isFsErrorPayload(rejection)) {
    return new FsError(
      rejection.code,
      rejection.message,
      rejection.params ?? EMPTY_FS_ERROR_PARAMS,
    );
  }
  if (typeof rejection === "string") {
    return new FsError("other", rejection);
  }
  if (rejection instanceof Error) {
    return new FsError("other", rejection.message);
  }
  return new FsError("other", String(rejection));
}
