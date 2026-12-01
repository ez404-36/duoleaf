//! Tauri-команды канала Duoleaf Link («устройство ↔ ПК» по QR).
//!
//! Тонкий слой над `core::duoleaf_link::DuoleafLinkService` (паттерн —
//! `commands/dir_size.rs`): события канала транслируются в единое Tauri-событие
//! `duoleafLink://event` с discriminated-union payload. Сервер opt-in — стартует
//! только командой `duoleaf_link_start`, никогда автоматически.

use std::path::PathBuf;
use std::sync::Arc;

use tauri::{AppHandle, Emitter, State};

use crate::core::duoleaf_link::server::{DeviceDirSnapshot, EventSink};
use crate::core::duoleaf_link::{DuoleafLinkService, DuoleafLinkStartError, DuoleafLinkStatus};
use crate::core::fs_error::{CommandError, FsErrorCode};

/// Имя Tauri-события, в которое транслируются все события канала.
pub const DUOLEAF_LINK_EVENT: &str = "duoleafLink://event";

/// Управляемое состояние канала Duoleaf Link (одно на приложение).
pub struct DuoleafLinkState {
    service: DuoleafLinkService,
}

impl Default for DuoleafLinkState {
    fn default() -> Self {
        Self::new()
    }
}

impl DuoleafLinkState {
    /// Строит состояние с неактивным каналом.
    #[must_use]
    pub fn new() -> Self {
        Self {
            service: DuoleafLinkService::new(),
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
                format!("цель Duoleaf Link не является директорией: {root}"),
            ));
        }
        Err(e) => return Err(CommandError::from_err(e)),
    }
    std::fs::canonicalize(&path).map_err(CommandError::from_err)
}

/// Маппинг ошибки запуска канала в коды для перевода на frontend.
fn start_error(e: DuoleafLinkStartError) -> CommandError {
    match &e {
        DuoleafLinkStartError::AlreadyRunning => {
            CommandError::new(FsErrorCode::DuoleafLinkAlreadyRunning, e.to_string())
        }
        DuoleafLinkStartError::NoNetwork => {
            CommandError::new(FsErrorCode::DuoleafLinkNoNetwork, e.to_string())
        }
        // Типизированный код с параметром {port}: фронт показывает точную
        // подсказку «очистите поле порта», а не общий «не удалось запустить».
        DuoleafLinkStartError::PortInUse { port } => CommandError::with_params(
            FsErrorCode::DuoleafLinkPortInUse,
            crate::core::fs_error::one_param("port", port.to_string()),
            e.to_string(),
        ),
        DuoleafLinkStartError::InvalidPort { port } => CommandError::with_params(
            FsErrorCode::DuoleafLinkInvalidPort,
            crate::core::fs_error::one_param("port", port.to_string()),
            e.to_string(),
        ),
        DuoleafLinkStartError::StartFailed(_) => {
            CommandError::new(FsErrorCode::DuoleafLinkStartFailed, e.to_string())
        }
    }
}

/// Запускает канал Duoleaf Link: HTTP-сервер в LAN с токеном из QR.
/// События трансфера стримятся в [`DUOLEAF_LINK_EVENT`].
///
/// `port` — фиксированный порт веб-интерфейса; `None` — ОС выбирает
/// свободный сама (порт 0).
///
/// # Errors
/// `duoleafLinkAlreadyRunning` | `duoleafLinkNoNetwork` | `duoleafLinkStartFailed`
/// (в т.ч. указанный порт занят) | ошибки валидации корня
/// (`notFound`/`notADirectory`/`permissionDenied`).
#[tauri::command]
pub async fn duoleaf_link_start(
    app: AppHandle,
    state: State<'_, DuoleafLinkState>,
    root: String,
    port: Option<u16>,
) -> Result<DuoleafLinkStatus, CommandError> {
    let root_path = validated_root(&root)?;
    let events: EventSink = Arc::new(move |event| {
        // Ошибку эмита намеренно игнорируем: окно/диалог могли закрыться —
        // это не должно ронять сервер канала.
        let _ = app.emit(DUOLEAF_LINK_EVENT, event);
    });
    state
        .service
        .start(root_path, events, port)
        .await
        .map_err(start_error)
}

/// Останавливает канал вручную (идемпотентно: остановленный канал — не ошибка).
///
/// # Errors
/// Только сбой Tauri-рантайма.
#[tauri::command]
pub async fn duoleaf_link_stop(state: State<'_, DuoleafLinkState>) -> Result<(), CommandError> {
    state.service.stop().await;
    Ok(())
}

/// Текущий статус канала (запущен ли, эндпоинты с QR, корень, idle).
///
/// # Errors
/// Только сбой Tauri-рантайма.
#[tauri::command]
pub async fn duoleaf_link_status(
    state: State<'_, DuoleafLinkState>,
) -> Result<DuoleafLinkStatus, CommandError> {
    Ok(state.service.status().await)
}

/// Подменяет корневую директорию песочницы на лету (QR/токен не меняются).
///
/// # Errors
/// `notFound`/`notADirectory`/`permissionDenied` — как у [`validated_root`];
/// прочее — канал не запущен.
#[tauri::command]
pub async fn duoleaf_link_set_root(
    state: State<'_, DuoleafLinkState>,
    root: String,
) -> Result<DuoleafLinkStatus, CommandError> {
    let root_path = validated_root(&root)?;
    if !state.service.set_root(root_path).await {
        return Err(CommandError::other("канал Duoleaf Link не запущен"));
    }
    Ok(state.service.status().await)
}

/// Последний снимок листинга расшаренной папки устройства.
/// `None` — устройство ещё не расшарил папку (или канал остановлен).
///
/// # Errors
/// Только сбой Tauri-рантайма.
#[tauri::command]
pub async fn duoleaf_link_device_dir(
    state: State<'_, DuoleafLinkState>,
) -> Result<Option<DeviceDirSnapshot>, CommandError> {
    Ok(state.service.device_dir().await)
}

/// Запрашивает файл у устройства (read-only) и возвращает его байты.
///
/// # Errors
/// `other` — канал не запущен / устройство не расшарил папку / таймаут ответа;
/// `permissionDenied` — небезопасный путь.
#[tauri::command]
pub async fn duoleaf_link_fetch_device_file(
    state: State<'_, DuoleafLinkState>,
    path: String,
) -> Result<Vec<u8>, CommandError> {
    state.service.fetch_device_file(&path).await.map_err(|m| {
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
        let name = tmp
            .path()
            .file_name()
            .unwrap()
            .to_string_lossy()
            .into_owned();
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
            start_error(DuoleafLinkStartError::AlreadyRunning).code,
            FsErrorCode::DuoleafLinkAlreadyRunning
        );
        assert_eq!(
            start_error(DuoleafLinkStartError::NoNetwork).code,
            FsErrorCode::DuoleafLinkNoNetwork
        );
        assert_eq!(
            start_error(DuoleafLinkStartError::StartFailed("порт занят".into())).code,
            FsErrorCode::DuoleafLinkStartFailed
        );
        let err = start_error(DuoleafLinkStartError::PortInUse { port: 46000 });
        assert_eq!(err.code, FsErrorCode::DuoleafLinkPortInUse);
        assert_eq!(
            err.params.get("port").map(String::as_str),
            Some("46000"),
            "порт подставляется в шаблон перевода"
        );
    }

    #[test]
    fn event_name_is_stable() {
        // Контракт границы Rust↔TS: имя события фиксировано.
        assert_eq!(DUOLEAF_LINK_EVENT, "duoleafLink://event");
    }
}
