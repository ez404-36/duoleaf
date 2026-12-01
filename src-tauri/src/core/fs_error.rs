//! Машинночитаемые коды ошибок команд и структурированная ошибка команды
//! ([`CommandError`]).
//!
//! Мотивация: `io::Error`/`SftpError` при пересечении границы Tauri
//! схлопывались в строку вида `ошибка ввода-вывода: Отказано в доступе (os
//! error 13)` — текст берётся из локали ОС, минует i18n frontend-а и не даёт
//! UI отличить «нет доступа» от «путь не найден». Команды вместо голой
//! строки возвращают [`CommandError`]: `code` — стабильный код для перевода на
//! frontend, `params` — значения подстановки в переводимый шаблон (alias, путь,
//! имя формата), `message` — технические детали (диагностика; показываются
//! пользователю только для [`FsErrorCode::Other`], когда сказать нечего иначе).
//!
//! Схема общая для всех доменов: файловые операции, SSH-инвентарь/транспорт,
//! архивы, поиск. Префикс `Fs` в именах исторический (схема родилась на
//! файловых операциях) — новые домены сознательно переиспользуют её, а не
//! заводят параллельную.
//!
//! Коды ввода-вывода выводятся из [`std::io::ErrorKind`], а не из
//! `raw_os_error()`: `ErrorKind` уже нормализует errno по платформам (в т.ч.
//! `EPERM` и `EACCES` → `PermissionDenied`, `ENOTDIR` → `NotADirectory`,
//! `ENOTEMPTY` → `DirectoryNotEmpty`), а хардкод числовых errno был бы верен
//! только для Linux. Соответствие errno → код закреплено тестами (`errno_*`).

use std::collections::BTreeMap;
use std::io;

use serde::Serialize;

/// Параметры подстановки в переводимый шаблон сообщения (`{alias}` и т.п.).
///
/// `BTreeMap`, а не `HashMap`: порядок ключей детерминирован, поэтому JSON
/// стабилен и его можно проверять точным сравнением в тестах границы Rust↔TS.
pub type ErrorParams = BTreeMap<String, String>;

/// Карта из одного параметра — самый частый случай (alias / путь / имя).
#[must_use]
pub fn one_param(key: &str, value: impl Into<String>) -> ErrorParams {
    ErrorParams::from([(key.to_string(), value.into())])
}

/// Машинночитаемый код ошибки команды.
///
/// Зеркалится на frontend (`src/types/fsError.ts`) и переводится по ключам
/// `fsError.*` / `sshError.*` / `archiveError.*` / `searchError.*`. Набор
/// намеренно узкий — только различия, значимые для пользователя; всё прочее —
/// [`FsErrorCode::Other`] с техническим текстом.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum FsErrorCode {
    /// Нет прав на операцию (`EACCES`/`EPERM`, SFTP status 3).
    PermissionDenied,
    /// Путь не существует (`ENOENT`, SFTP status 2).
    NotFound,
    /// Компонент пути не является директорией (`ENOTDIR`).
    NotADirectory,
    /// Целевой путь уже существует (`EEXIST`).
    AlreadyExists,
    /// Директория не пуста (`ENOTEMPTY`).
    DirectoryNotEmpty,

    // --- SSH: подключение и аутентификация ---
    /// Ни один метод аутентификации не принят сервером.
    SshAuthFailed,
    /// Host-key неизвестен — требуется TOFU-подтверждение. Параметр
    /// `fingerprint`.
    SshHostKeyUnknown,
    /// Host-key изменился (потенциальный MITM). Параметры `fingerprint`,
    /// `knownKeyType`.
    SshHostKeyChanged,
    /// Ключевой файл не удалось загрузить/распарсить.
    SshKeyLoadFailed,
    /// Хост с таким alias отсутствует в инвентаре. Параметр `alias`.
    SshHostNotFound,
    /// Не удалось определить домашнюю директорию (нет `~/.ssh/config`).
    SshNoHome,

    // --- SSH: редактирование инвентаря ---
    /// Alias пуст, содержит пробелы или wildcard. Параметр `alias`.
    SshInvalidAlias,
    /// Хост с таким alias уже существует. Параметр `alias`.
    SshAliasExists,
    /// Хост с таким alias не найден в конфигурации. Параметр `alias`.
    SshAliasNotFound,

    // --- Архивы ---
    /// Формат архива не распознан по имени файла. Параметр `name`.
    ArchiveUnknownFormat,
    /// Источник для упаковки не существует. Параметр `path`.
    ArchiveSourceMissing,
    /// Небезопасный путь записи в архиве (Zip-Slip). Параметр `path`.
    ArchiveUnsafeEntry,

    // --- Поиск ---
    /// Шаблон поиска не скомпилировался (невалидный regex).
    SearchInvalidPattern,

    // --- Duoleaf Link (канал «устройство ↔ ПК») ---
    /// Канал уже запущен — сначала остановите его.
    DuoleafLinkAlreadyRunning,
    /// Не найден пригодный LAN-адрес для QR-кода.
    DuoleafLinkNoNetwork,
    /// Не удалось запустить HTTP-сервер канала.
    DuoleafLinkStartFailed,
    /// Указанный пользователем порт занят другим приложением. Параметр `port`.
    DuoleafLinkPortInUse,
    /// Указанный фиксированный порт вне диапазона 1024–65535. Параметр `port`.
    DuoleafLinkInvalidPort,

    // --- MTP (телефон по USB) ---
    /// Устройство занято другим процессом (gvfs/Проводник).
    MtpDeviceBusy,
    /// Устройство отключено или PTP-сессия потеряна.
    MtpDeviceGone,
    /// ОС не даёт открыть USB-устройство (напр. `ptpcamerad` на macOS).
    MtpExclusiveAccess,
    /// Хранилище телефона заполнено.
    InsufficientStorage,
    /// Относительный или небезопасный MTP-путь.
    InvalidPath,

    /// Прочая ошибка — смотреть `message` [`CommandError`].
    Other,
}

impl FsErrorCode {
    /// Выводит код из [`io::ErrorKind`] локальной ошибки ввода-вывода.
    #[must_use]
    pub fn from_io(e: &io::Error) -> Self {
        match e.kind() {
            io::ErrorKind::PermissionDenied => FsErrorCode::PermissionDenied,
            io::ErrorKind::NotFound => FsErrorCode::NotFound,
            io::ErrorKind::NotADirectory => FsErrorCode::NotADirectory,
            io::ErrorKind::AlreadyExists => FsErrorCode::AlreadyExists,
            io::ErrorKind::DirectoryNotEmpty => FsErrorCode::DirectoryNotEmpty,
            _ => FsErrorCode::Other,
        }
    }
}

/// Тип ошибки, умеющий сообщить свой [`FsErrorCode`] и параметры сообщения.
///
/// Реализуется каждым error-типом, который может всплыть из Tauri-команды
/// (см. `commands::*`). Отдельный трейт, а не метод на каждом типе — чтобы
/// [`CommandError::from_err`] работал единообразно для всех доменов.
pub trait FsErrorKind {
    /// Код ошибки для UI.
    fn fs_error_code(&self) -> FsErrorCode;

    /// Параметры подстановки в переводимый шаблон (`{alias}`, `{path}`, …).
    ///
    /// По умолчанию пусто: у кодов без параметров («Нет доступа») шаблон
    /// самодостаточен, и переопределять метод не нужно.
    fn fs_error_params(&self) -> ErrorParams {
        ErrorParams::new()
    }
}

impl FsErrorKind for io::Error {
    fn fs_error_code(&self) -> FsErrorCode {
        FsErrorCode::from_io(self)
    }
}

/// Структурированная ошибка Tauri-команды.
///
/// Сериализуется в `{ "code": "...", "params": { … }, "message": "..." }` —
/// frontend нормализует её в `FsError` (`src/services/command.ts`), сохраняя
/// совместимость с потребителями, читающими `.message`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandError {
    /// Код для перевода на frontend.
    pub code: FsErrorCode,
    /// Значения подстановки в шаблон перевода. Пусто у кодов без параметров.
    pub params: ErrorParams,
    /// Технические детали (для диагностики и фолбэка при [`FsErrorCode::Other`]).
    pub message: String,
}

impl CommandError {
    /// Строит ошибку с явным кодом и без параметров подстановки.
    #[must_use]
    pub fn new(code: FsErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            params: ErrorParams::new(),
            message: message.into(),
        }
    }

    /// Строит ошибку с кодом и параметрами подстановки шаблона.
    #[must_use]
    pub fn with_params(code: FsErrorCode, params: ErrorParams, message: impl Into<String>) -> Self {
        Self {
            code,
            params,
            message: message.into(),
        }
    }

    /// Строит ошибку без специфичного кода — сообщение показывается как есть.
    ///
    /// Для случаев, у которых нет переводимой категории (напр. «нет активной
    /// сессии»): пользователю нужен именно текст, а не категория.
    #[must_use]
    pub fn other(message: impl Into<String>) -> Self {
        Self::new(FsErrorCode::Other, message)
    }

    /// Конвертирует доменную ошибку: код и параметры — из [`FsErrorKind`],
    /// сообщение — из `Display` (технические детали не теряются).
    pub fn from_err<E: FsErrorKind + std::fmt::Display>(e: E) -> Self {
        Self::with_params(e.fs_error_code(), e.fs_error_params(), e.to_string())
    }
}

impl std::fmt::Display for CommandError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for CommandError {}

#[cfg(test)]
mod tests {
    use super::*;

    fn code_of_errno(errno: i32) -> FsErrorCode {
        FsErrorCode::from_io(&io::Error::from_raw_os_error(errno))
    }

    #[test]
    fn kind_permission_denied_maps() {
        let e = io::Error::new(io::ErrorKind::PermissionDenied, "x");
        assert_eq!(FsErrorCode::from_io(&e), FsErrorCode::PermissionDenied);
    }

    #[test]
    fn kind_not_found_maps() {
        let e = io::Error::new(io::ErrorKind::NotFound, "x");
        assert_eq!(FsErrorCode::from_io(&e), FsErrorCode::NotFound);
    }

    #[test]
    fn kind_not_a_directory_maps() {
        let e = io::Error::new(io::ErrorKind::NotADirectory, "x");
        assert_eq!(FsErrorCode::from_io(&e), FsErrorCode::NotADirectory);
    }

    #[test]
    fn kind_already_exists_maps() {
        let e = io::Error::new(io::ErrorKind::AlreadyExists, "x");
        assert_eq!(FsErrorCode::from_io(&e), FsErrorCode::AlreadyExists);
    }

    #[test]
    fn kind_directory_not_empty_maps() {
        let e = io::Error::new(io::ErrorKind::DirectoryNotEmpty, "x");
        assert_eq!(FsErrorCode::from_io(&e), FsErrorCode::DirectoryNotEmpty);
    }

    #[test]
    fn unmapped_kind_falls_back_to_other() {
        let e = io::Error::new(io::ErrorKind::UnexpectedEof, "x");
        assert_eq!(FsErrorCode::from_io(&e), FsErrorCode::Other);
    }

    // Соответствие errno → код: подтверждает, что опора на `ErrorKind` (а не
    // на числовые errno) даёт ожидаемую категоризацию на этой платформе.
    #[cfg(target_os = "linux")]
    #[test]
    fn errno_eacces_and_eperm_both_permission_denied() {
        assert_eq!(code_of_errno(13), FsErrorCode::PermissionDenied, "EACCES");
        assert_eq!(code_of_errno(1), FsErrorCode::PermissionDenied, "EPERM");
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn errno_enoent_is_not_found() {
        assert_eq!(code_of_errno(2), FsErrorCode::NotFound);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn errno_enotdir_is_not_a_directory() {
        assert_eq!(code_of_errno(20), FsErrorCode::NotADirectory);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn errno_eexist_is_already_exists() {
        assert_eq!(code_of_errno(17), FsErrorCode::AlreadyExists);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn errno_enotempty_is_directory_not_empty() {
        assert_eq!(code_of_errno(39), FsErrorCode::DirectoryNotEmpty);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn errno_enospc_falls_back_to_other() {
        // ENOSPC — реальная ошибка без своей категории в нашем наборе.
        assert_eq!(code_of_errno(28), FsErrorCode::Other);
    }

    #[cfg(not(target_os = "linux"))]
    #[test]
    fn errno_permission_denied_on_non_linux() {
        // Номера errno платформозависимы: проверяем только то, что ошибка,
        // построенная из `ErrorKind`, категоризуется — сам errno-маппинг
        // остаётся на совести std.
        let e = io::Error::new(io::ErrorKind::PermissionDenied, "x");
        assert_eq!(FsErrorCode::from_io(&e), FsErrorCode::PermissionDenied);
        let _ = code_of_errno;
    }

    #[test]
    fn io_error_implements_fs_error_kind() {
        let e = io::Error::new(io::ErrorKind::NotFound, "x");
        assert_eq!(e.fs_error_code(), FsErrorCode::NotFound);
    }

    // Точный контракт границы Rust↔TS: имена полей и значения кодов
    // зафиксированы — их случайное переименование ломает `isCommandErrorPayload`
    // на frontend молча (все обработчики свалились бы в фолбэк `other`).
    #[test]
    fn serializes_with_camel_case_code_params_and_message() {
        let err = CommandError::new(FsErrorCode::PermissionDenied, "детали");
        assert_eq!(
            serde_json::to_string(&err).unwrap(),
            r#"{"code":"permissionDenied","params":{},"message":"детали"}"#
        );
    }

    // Ошибка с параметрами: карта сериализуется объектом с исходными ключами
    // (без rename_all — ключи задаёт домен, а не serde), порядок стабилен
    // благодаря BTreeMap.
    #[test]
    fn serializes_params_as_object_with_stable_key_order() {
        let err = CommandError::with_params(
            FsErrorCode::SshHostKeyChanged,
            ErrorParams::from([
                ("knownKeyType".to_string(), "ssh-ed25519".to_string()),
                ("fingerprint".to_string(), "SHA256:abc".to_string()),
            ]),
            "host-key изменился",
        );
        assert_eq!(
            serde_json::to_string(&err).unwrap(),
            r#"{"code":"sshHostKeyChanged","params":{"fingerprint":"SHA256:abc","knownKeyType":"ssh-ed25519"},"message":"host-key изменился"}"#
        );
    }

    #[test]
    fn all_codes_serialize_to_expected_strings() {
        let pairs = [
            (FsErrorCode::PermissionDenied, "\"permissionDenied\""),
            (FsErrorCode::NotFound, "\"notFound\""),
            (FsErrorCode::NotADirectory, "\"notADirectory\""),
            (FsErrorCode::AlreadyExists, "\"alreadyExists\""),
            (FsErrorCode::DirectoryNotEmpty, "\"directoryNotEmpty\""),
            (FsErrorCode::SshAuthFailed, "\"sshAuthFailed\""),
            (FsErrorCode::SshHostKeyUnknown, "\"sshHostKeyUnknown\""),
            (FsErrorCode::SshHostKeyChanged, "\"sshHostKeyChanged\""),
            (FsErrorCode::SshKeyLoadFailed, "\"sshKeyLoadFailed\""),
            (FsErrorCode::SshHostNotFound, "\"sshHostNotFound\""),
            (FsErrorCode::SshNoHome, "\"sshNoHome\""),
            (FsErrorCode::SshInvalidAlias, "\"sshInvalidAlias\""),
            (FsErrorCode::SshAliasExists, "\"sshAliasExists\""),
            (FsErrorCode::SshAliasNotFound, "\"sshAliasNotFound\""),
            (
                FsErrorCode::ArchiveUnknownFormat,
                "\"archiveUnknownFormat\"",
            ),
            (
                FsErrorCode::ArchiveSourceMissing,
                "\"archiveSourceMissing\"",
            ),
            (FsErrorCode::ArchiveUnsafeEntry, "\"archiveUnsafeEntry\""),
            (
                FsErrorCode::SearchInvalidPattern,
                "\"searchInvalidPattern\"",
            ),
            (
                FsErrorCode::DuoleafLinkAlreadyRunning,
                "\"duoleafLinkAlreadyRunning\"",
            ),
            (
                FsErrorCode::DuoleafLinkNoNetwork,
                "\"duoleafLinkNoNetwork\"",
            ),
            (
                FsErrorCode::DuoleafLinkStartFailed,
                "\"duoleafLinkStartFailed\"",
            ),
            (
                FsErrorCode::DuoleafLinkPortInUse,
                "\"duoleafLinkPortInUse\"",
            ),
            (
                FsErrorCode::DuoleafLinkInvalidPort,
                "\"duoleafLinkInvalidPort\"",
            ),
            (FsErrorCode::MtpDeviceBusy, "\"mtpDeviceBusy\""),
            (FsErrorCode::MtpDeviceGone, "\"mtpDeviceGone\""),
            (FsErrorCode::MtpExclusiveAccess, "\"mtpExclusiveAccess\""),
            (FsErrorCode::InsufficientStorage, "\"insufficientStorage\""),
            (FsErrorCode::InvalidPath, "\"invalidPath\""),
            (FsErrorCode::Other, "\"other\""),
        ];
        for (code, expected) in pairs {
            assert_eq!(serde_json::to_string(&code).unwrap(), expected);
        }
    }

    #[test]
    fn other_keeps_message() {
        let err = CommandError::other("нет активной сессии для web");
        assert_eq!(err.code, FsErrorCode::Other);
        assert!(err.params.is_empty());
        assert_eq!(err.message, "нет активной сессии для web");
        assert_eq!(err.to_string(), "нет активной сессии для web");
    }

    #[test]
    fn from_err_takes_code_and_display_message() {
        let io_err = io::Error::new(io::ErrorKind::PermissionDenied, "Permission denied");
        let err = CommandError::from_err(io_err);
        assert_eq!(err.code, FsErrorCode::PermissionDenied);
        assert!(err.message.contains("Permission denied"));
    }

    // Обратная совместимость: у ошибок без параметров (весь домен `fs_*`)
    // карта пуста — добавление поля не изменило их смысл.
    #[test]
    fn io_error_has_no_params() {
        let io_err = io::Error::new(io::ErrorKind::NotFound, "x");
        assert!(io_err.fs_error_params().is_empty());
        assert!(CommandError::from_err(io_err).params.is_empty());
    }

    #[test]
    fn one_param_builds_single_entry_map() {
        let params = one_param("alias", "web");
        assert_eq!(params.len(), 1);
        assert_eq!(params.get("alias").map(String::as_str), Some("web"));
    }

    // `from_err` обязан переносить параметры домена, а не только код: иначе
    // переведённое сообщение потеряло бы конкретику («Хост «{alias}» не найден»
    // с неподставленным плейсхолдером).
    #[test]
    fn from_err_carries_domain_params() {
        struct Parametrized;
        impl std::fmt::Display for Parametrized {
            fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
                f.write_str("хост не найден в инвентаре: web")
            }
        }
        impl FsErrorKind for Parametrized {
            fn fs_error_code(&self) -> FsErrorCode {
                FsErrorCode::SshHostNotFound
            }
            fn fs_error_params(&self) -> ErrorParams {
                one_param("alias", "web")
            }
        }

        let err = CommandError::from_err(Parametrized);
        assert_eq!(err.code, FsErrorCode::SshHostNotFound);
        assert_eq!(err.params.get("alias").map(String::as_str), Some("web"));
        assert!(err.message.contains("web"), "техническая деталь сохранена");
    }
}
