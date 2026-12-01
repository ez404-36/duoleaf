/**
 * Перевод ошибки команды в текст для пользователя.
 *
 * Чистая функция без React — юнит-тестируется отдельно от компонентов.
 *
 * Правило: у ошибки с известным кодом показывается локализованное сообщение
 * («Нет доступа», «Хост «web» уже существует»), а не технический текст от
 * ОС/сервера (`ошибка ввода-вывода: Отказано в доступе (os error 13)` — он в
 * локали ОС и минует i18n; `host-key отклонён: Unknown { fingerprint: … }` —
 * это вообще Debug-дамп Rust-энума). Конкретика подставляется из `params`
 * ошибки механизмом плейсхолдеров i18n. Для кода `other` категории нет —
 * показывается технический текст самой ошибки, иначе диагностическая
 * информация была бы потеряна.
 *
 * Функция принимает `unknown`, потому что вызывается на местах, где хранится
 * уже нормализованный результат реджекта (`usePanel.error`,
 * `TreeNodeState.error` и т.п.), а не обязательно {@link FsError}.
 */
import type { MessageKey, TranslateParams } from "@/i18n";
import type { FsErrorCode, FsErrorParams, FsErrorPayload } from "@/types/fsError";
import { EMPTY_FS_ERROR_PARAMS, toFsError } from "@/types/fsError";

/** Функция перевода из настроек (`useSettings().t`). */
export type Translate = (key: MessageKey, params?: TranslateParams) => string;

/**
 * Ключи сообщений для кодов, у которых есть человекочитаемая формулировка.
 * `other` намеренно отсутствует: у него нет своей формулировки — показывается
 * технический текст ошибки.
 *
 * Таблица исчерпывающая по типу: добавление кода в `FsErrorCode` без ключа
 * здесь — ошибка компиляции, а не молчаливый фолбэк на технический текст.
 */
const CODE_KEYS: Readonly<Record<Exclude<FsErrorCode, "other">, MessageKey>> = {
  permissionDenied: "fsError.permissionDenied",
  notFound: "fsError.notFound",
  notADirectory: "fsError.notADirectory",
  alreadyExists: "fsError.alreadyExists",
  directoryNotEmpty: "fsError.directoryNotEmpty",
  sshAuthFailed: "fsError.sshAuthFailed",
  sshHostKeyUnknown: "fsError.sshHostKeyUnknown",
  sshHostKeyChanged: "fsError.sshHostKeyChanged",
  sshKeyLoadFailed: "fsError.sshKeyLoadFailed",
  sshHostNotFound: "fsError.sshHostNotFound",
  sshNoHome: "fsError.sshNoHome",
  sshInvalidAlias: "fsError.sshInvalidAlias",
  sshAliasExists: "fsError.sshAliasExists",
  sshAliasNotFound: "fsError.sshAliasNotFound",
  archiveUnknownFormat: "fsError.archiveUnknownFormat",
  archiveSourceMissing: "fsError.archiveSourceMissing",
  archiveUnsafeEntry: "fsError.archiveUnsafeEntry",
  searchInvalidPattern: "fsError.searchInvalidPattern",
  duoleafLinkAlreadyRunning: "fsError.duoleafLinkAlreadyRunning",
  duoleafLinkNoNetwork: "fsError.duoleafLinkNoNetwork",
  duoleafLinkStartFailed: "fsError.duoleafLinkStartFailed",
  duoleafLinkPortInUse: "fsError.duoleafLinkPortInUse",
  duoleafLinkInvalidPort: "fsError.duoleafLinkInvalidPort",
  mtpDeviceBusy: "fsError.mtpDeviceBusy",
  mtpDeviceGone: "fsError.mtpDeviceGone",
  mtpExclusiveAccess: "fsError.mtpExclusiveAccess",
  insufficientStorage: "fsError.insufficientStorage",
  invalidPath: "fsError.invalidPath",
};

/**
 * Локализованный текст для кода ошибки (`other` → `null`).
 *
 * `params` подставляются в шаблон (`{alias}`, `{fingerprint}`): механизм
 * подстановки — общий `interpolate` из `@/i18n`, отдельной реализации нет.
 */
export function fsErrorCodeText(
  code: FsErrorCode,
  t: Translate,
  params: FsErrorParams = EMPTY_FS_ERROR_PARAMS,
): string | null {
  return code === "other" ? null : t(CODE_KEYS[code], params);
}

/**
 * Текст ошибки для показа пользователю.
 *
 * Разбор формы значения делегируется {@link toFsError} — единственной точке
 * нормализации. Собственная проверка `instanceof FsError` здесь была бы
 * дубликатом с более узким охватом: сырой payload реджекта Tauri
 * (`{ code, params, message }`, не `Error`) она бы не распознала и молча
 * отдала бы `String(value)` → `"[object Object]"`.
 *
 * - известный код → локализованное сообщение с подстановкой `params`;
 * - код `other` → технический `message` (диагностика не теряется);
 * - обычная `Error`/строка → её текст (ошибки вне доменной схемы уже
 *   осмысленны — {@link toFsError} приводит их к коду `other`).
 */
export function fsErrorText(error: unknown, t: Translate): string {
  const normalized = toFsError(error);
  return fsErrorCodeText(normalized.code, t, normalized.params) ?? normalized.message;
}

/**
 * Текст для payload-а ошибки, пришедшего в событии, а не в реджекте команды
 * (напр. `SearchDirError.reason`): там структура доезжает как обычные данные,
 * и оборачивать её в `FsError` только ради перевода незачем.
 */
export function fsErrorPayloadText(payload: FsErrorPayload, t: Translate): string {
  // `params` опционально в контракте (поле добавлено позже) — дефолт задаётся
  // здесь, а не `?? {}` на месте использования значений.
  return (
    fsErrorCodeText(payload.code, t, payload.params ?? EMPTY_FS_ERROR_PARAMS) ?? payload.message
  );
}
