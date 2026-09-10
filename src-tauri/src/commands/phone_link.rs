//! Tauri-команды канала Phone Link («телефон ↔ ПК» по QR).
//!
//! Тонкий слой над `core::phone_link::PhoneLinkService` (паттерн —
//! `commands/dir_size.rs`): события канала транслируются в единое Tauri-событие
//! `phoneLink://event` с discriminated-union payload. Сервер opt-in — стартует
//! только командой `phone_link_start`, никогда автоматически.

use std::path::PathBuf;
use std::sync::Arc;

use tauri::{AppHandle, Emitter, State};

use crate::core::fs_error::{CommandError, FsErrorCode};
use crate::core::phone_link::server::{EventSink, PhoneDirSnapshot};
use crate::core::phone_link::{PhoneLinkService, PhoneLinkStartError, PhoneLinkStatus};

/// Имя Tauri-события, в которое транслируются все события канала.
pub const PHONE_LINK_EVENT: &str = "phoneLink://event";

/// Управляемое состояние канала Phone Link (одно на приложение).
pub struct PhoneLinkState {
    service: PhoneLinkService,
}

impl Default for PhoneLinkState {
    fn default() -> Self {
        Self::new()
    }
}

impl PhoneLinkState {
    /// Строит состояние с неактивным каналом.
    #[must_use]
    pub fn new() -> Self {
        Self {
            service: PhoneLinkService::new(),
        }
    }
}

/// Проверяет корневую директорию канала и возвращает её канонический путь.
///
/// # Errors
/// `notFound`/`permissionDenied` — путь недоступен; `notADirectory` — цель
/// не директория (в песочницу можно расшарить только папку).
fn validated_root(root: &str) -> Result<PathBuf, CommandError> {
    let path = PathBuf::from(root);
    match std::fs::metadata(&path) {
        Ok(m) if m.is_dir() => {}
        Ok(_) => {
            return Err(CommandError::new(
                FsErrorCode::NotADirectory,
                format!("цель Phone Link не является директорией: {root}"),
            ));
        }
        Err(e) => return Err(CommandError::from_err(e)),
    }
    std::fs::canonicalize(&path).map_err(CommandError::from_err)
}

/// Маппинг ошибки запуска канала в коды для перевода на frontend.
fn start_error(e: PhoneLinkStartError) -> CommandError {
    let code = match &e {
        PhoneLinkStartError::AlreadyRunning => FsErrorCode::PhoneLinkAlreadyRunning,
        PhoneLinkStartError::NoNetwork => FsErrorCode::PhoneLinkNoNetwork,
        PhoneLinkStartError::StartFailed(_) => FsErrorCode::PhoneLinkStartFailed,
    };
    CommandError::new(code, e.to_string())
}

/// Запускает канал Phone Link: HTTP-сервер в LAN с токеном из QR.
/// События трансфера стримятся в [`PHONE_LINK_EVENT`].
///
/// # Errors
/// `phoneLinkAlreadyRunning` | `phoneLinkNoNetwork` | `phoneLinkStartFailed` |
/// ошибки валидации корня (`notFound`/`notADirectory`/`permissionDenied`).
#[tauri::command]
pub async fn phone_link_start(
    app: AppHandle,
    state: State<'_, PhoneLinkState>,
    root: String,
) -> Result<PhoneLinkStatus, CommandError> {
    let root_path = validated_root(&root)?;
    let events: EventSink = Arc::new(move |event| {
        // Ошибку эмита намеренно игнорируем: окно/диалог могли закрыться —
        // это не должно ронять сервер канала.
        let _ = app.emit(PHONE_LINK_EVENT, event);
    });
    state.service.start(root_path, events).await.map_err(start_error)
}

/// Останавливает канал вручную (идемпотентно: остановленный канал — не ошибка).
///
/// # Errors
/// Только сбой Tauri-рантайма.
#[tauri::command]
pub async fn phone_link_stop(state: State<'_, PhoneLinkState>) -> Result<(), CommandError> {
    state.service.stop().await;
    Ok(())
}

/// Текущий статус канала (запущен ли, эндпоинты с QR, корень, idle).
///
/// # Errors
/// Только сбой Tauri-рантайма.
#[tauri::command]
pub async fn phone_link_status(state: State<'_, PhoneLinkState>) -> Result<PhoneLinkStatus, CommandError> {
    Ok(state.service.status().await)
}

/// Подменяет корневую директорию песочницы на лету (QR/токен не меняются).
///
/// # Errors
/// `notFound`/`notADirectory`/`permissionDenied` — как у [`validated_root`];
/// прочее — канал не запущен.
#[tauri::command]
pub async fn phone_link_set_root(
    state: State<'_, PhoneLinkState>,
    root: String,
) -> Result<PhoneLinkStatus, CommandError> {
    let root_path = validated_root(&root)?;
    if !state.service.set_root(root_path).await {
        return Err(CommandError::other("канал Phone Link не запущен"));
    }
    Ok(state.service.status().await)
}

/// Последний снимок листинга расшаренной папки телефона.
/// `None` — телефон ещё не расшарил папку (или канал остановлен).
///
/// # Errors
/// Только сбой Tauri-рантайма.
#[tauri::command]
pub async fn phone_link_phone_dir(
    state: State<'_, PhoneLinkState>,
) -> Result<Option<PhoneDirSnapshot>, CommandError> {
    Ok(state.service.phone_dir().await)
}

/// Запрашивает файл у телефона (read-only) и возвращает его байты.
///
/// # Errors
/// `other` — канал не запущен / телефон не расшарил папку / таймаут ответа;
/// `permissionDenied` — небезопасный путь.
#[tauri::command]
pub async fn phone_link_fetch_phone_file(
    state: State<'_, PhoneLinkState>,
    path: String,
) -> Result<Vec<u8>, CommandError> {
    state.service.fetch_phone_file(&path).await.map_err(|m| {
        if m.starts_with("недопустимый путь") {
            CommandError::new(FsErrorCode::PermissionDenied, m)
        } else {
            CommandError::other(m)
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validated_root_accepts_dir_and_canonicalizes() {
        let tmp = tempfile::tempdir().unwrap();
        let root = validated_root(tmp.path().to_str().expect("utf-8 путь")).expect("директория");
        assert!(root.is_absolute(), "путь каноникализирован: {root:?}");
        // Канонический путь содержит имя временной директории.
        let name = tmp.path().file_name().unwrap().to_string_lossy().into_owned();
        assert!(root.to_string_lossy().contains(&name));
    }

    #[test]
    fn validated_root_rejects_file_as_not_a_directory() {
        let tmp = tempfile::tempdir().unwrap();
        let file = tmp.path().join("f.txt");
        std::fs::write(&file, b"x").unwrap();
        let err = validated_root(file.to_str().expect("utf-8 путь")).expect_err("файл — не цель");
        assert_eq!(err.code, FsErrorCode::NotADirectory);
    }

    #[test]
    fn validated_root_rejects_missing_as_not_found() {
        let err = validated_root("/nonexistent/duoleaf-phone-link-root").expect_err("нет пути");
        assert_eq!(err.code, FsErrorCode::NotFound);
    }

    #[test]
    fn start_error_maps_codes() {
        assert_eq!(
            start_error(PhoneLinkStartError::AlreadyRunning).code,
            FsErrorCode::PhoneLinkAlreadyRunning
        );
        assert_eq!(
            start_error(PhoneLinkStartError::NoNetwork).code,
            FsErrorCode::PhoneLinkNoNetwork
        );
        assert_eq!(
            start_error(PhoneLinkStartError::StartFailed("порт занят".into())).code,
            FsErrorCode::PhoneLinkStartFailed
        );
    }

    #[test]
    fn event_name_is_stable() {
        // Контракт границы Rust↔TS: имя события фиксировано.
        assert_eq!(PHONE_LINK_EVENT, "phoneLink://event");
    }
}
