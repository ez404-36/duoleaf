//! Tauri-команды фонового подсчёта размера директории (диалог свойств).
//!
//! Подсчёт стримит прогресс через Tauri-события:
//! - `dirSize://progress` — промежуточный прогресс (id операции, байты, число записей),
//! - `dirSize://done` — завершение (id, итоговые байты/записи, отменено, ошибки).
//!
//! Отмена регистрируется в [`AppState::dir_sizes`] и вызывается командой
//! [`dir_size_cancel`] — так же, как поиск использует `AppState::searches`.
//! Тонкий слой: алгоритм и его тесты — в `core::dir_size`.

use serde::Serialize;
use tauri::{Emitter, State};
use tokio_util::sync::CancellationToken;

use crate::commands::fs::{keychain_password_provider_pub, AppState};
use crate::core::dir_size::listers::{LocalDirSizeLister, SftpDirSizeLister};
use crate::core::dir_size::{dir_size as run_dir_size, DirSizeLister};
use crate::core::ssh_transport::{reject_unknown_policy, trust_all_policy};

/// Источник подсчёта (local/remote) из frontend — зеркало `SearchSource`.
#[derive(Debug, Clone, serde::Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum DirSizeSource {
    /// Локальная ФС.
    Local,
    /// Remote-хост по alias.
    Remote {
        /// Alias хоста.
        alias: String,
        /// Доверять неизвестному host-key (после подтверждения в UI).
        #[serde(default, rename = "trustUnknown")]
        trust_unknown: bool,
        /// Эффективный SSH-пользователь сессии (см. `ssh_connect`/`UserSelector`);
        /// `None` — сессия по умолчанию.
        #[serde(default)]
        user: Option<String>,
    },
}

/// Событие промежуточного прогресса подсчёта размера.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirSizeProgressEvent {
    /// Id операции.
    pub id: String,
    /// Накопленный размер в байтах.
    pub bytes: u64,
    /// Число уже обойдённых записей.
    pub entries: u64,
}

/// Событие завершения подсчёта размера.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirSizeDoneEvent {
    /// Id операции.
    pub id: String,
    /// Итоговый размер в байтах.
    pub bytes: u64,
    /// Итоговое число обойдённых записей.
    pub entries: u64,
    /// Отменён ли подсчёт пользователем.
    pub cancelled: bool,
    /// Директории, которые не удалось прочитать (путь + причина).
    pub errors: Vec<DirSizeDirError>,
}

/// Ошибка обхода отдельной директории.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirSizeDirError {
    /// Путь директории.
    pub path: String,
    /// Причина ошибки.
    pub reason: String,
}

/// Запускает фоновый рекурсивный подсчёт размера директории, стримя прогресс
/// через события до завершения или отмены. Возвращается после завершения
/// обхода (события эмитятся по ходу).
///
/// # Errors
/// Строка-ошибка при сбое подключения к remote-источнику.
#[tauri::command]
pub async fn dir_size_start(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    id: String,
    source: DirSizeSource,
    path: String,
) -> Result<(), String> {
    let cancel = CancellationToken::new();
    state
        .dir_sizes
        .lock()
        .await
        .insert(id.clone(), cancel.clone());

    let result = match source {
        DirSizeSource::Local => {
            let lister = LocalDirSizeLister;
            run_and_emit(&app, &id, &lister, &path, &cancel).await
        }
        DirSizeSource::Remote {
            alias,
            trust_unknown,
            user,
        } => {
            let policy = if trust_unknown {
                trust_all_policy()
            } else {
                reject_unknown_policy()
            };
            let provider = keychain_password_provider_pub();
            let session = state
                .manager
                .connect(&alias, user.as_deref(), policy, &provider)
                .await
                .map_err(|e| e.to_string())?;
            let lister = SftpDirSizeLister::new(session.sftp());
            run_and_emit(&app, &id, &lister, &path, &cancel).await
        }
    };

    state.dir_sizes.lock().await.remove(&id);
    result
}

/// Выполняет обход, эмитит прогресс и финальное событие. Отмена не считается
/// ошибкой команды — сообщается через `cancelled: true`.
async fn run_and_emit<L>(
    app: &tauri::AppHandle,
    id: &str,
    lister: &L,
    root: &str,
    cancel: &CancellationToken,
) -> Result<(), String>
where
    L: DirSizeLister + ?Sized,
{
    let app_cl = app.clone();
    let id_cl = id.to_string();
    let outcome = run_dir_size(lister, root, cancel, move |bytes, entries| {
        // Ошибку эмита события намеренно игнорируем: канал мог закрыться
        // (окно/диалог закрыт) — не должно ронять подсчёт.
        let _ = app_cl.emit(
            "dirSize://progress",
            DirSizeProgressEvent {
                id: id_cl.clone(),
                bytes,
                entries,
            },
        );
    })
    .await;

    let done = match outcome {
        Ok(outcome) => DirSizeDoneEvent {
            id: id.to_string(),
            bytes: outcome.bytes,
            entries: outcome.entries,
            cancelled: false,
            errors: outcome
                .errors
                .into_iter()
                .map(|(path, reason)| DirSizeDirError { path, reason })
                .collect(),
        },
        Err(crate::core::dir_size::DirSizeError::Cancelled) => DirSizeDoneEvent {
            id: id.to_string(),
            bytes: 0,
            entries: 0,
            cancelled: true,
            errors: Vec::new(),
        },
    };

    app.emit("dirSize://done", done)
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Отменяет активный подсчёт размера по id.
#[tauri::command]
pub async fn dir_size_cancel(state: State<'_, AppState>, id: String) -> Result<(), String> {
    if let Some(token) = state.dir_sizes.lock().await.get(&id) {
        token.cancel();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn progress_event_serializes_camel_case() {
        let ev = DirSizeProgressEvent {
            id: "d1".into(),
            bytes: 1024,
            entries: 5,
        };
        let json = serde_json::to_string(&ev).unwrap();
        assert!(json.contains(r#""id":"d1""#));
        assert!(json.contains(r#""bytes":1024"#));
        assert!(json.contains(r#""entries":5"#));
    }

    #[test]
    fn done_event_serializes_camel_case() {
        let ev = DirSizeDoneEvent {
            id: "d1".into(),
            bytes: 2048,
            entries: 10,
            cancelled: false,
            errors: vec![DirSizeDirError {
                path: "/locked".into(),
                reason: "Permission denied".into(),
            }],
        };
        let json = serde_json::to_string(&ev).unwrap();
        assert!(json.contains(r#""bytes":2048"#));
        assert!(json.contains(r#""entries":10"#));
        assert!(json.contains(r#""cancelled":false"#));
        assert!(json.contains(r#""reason":"Permission denied""#));
    }

    #[test]
    fn source_deserializes_local_and_remote() {
        let local: DirSizeSource = serde_json::from_str(r#"{"kind":"local"}"#).unwrap();
        assert!(matches!(local, DirSizeSource::Local));

        let remote: DirSizeSource =
            serde_json::from_str(r#"{"kind":"remote","alias":"web","trustUnknown":true}"#).unwrap();
        match remote {
            DirSizeSource::Remote {
                alias,
                trust_unknown,
                user,
            } => {
                assert_eq!(alias, "web");
                assert!(trust_unknown);
                assert_eq!(user, None);
            }
            DirSizeSource::Local => panic!("ожидался remote"),
        }
    }

    #[test]
    fn remote_source_defaults_trust_unknown_false() {
        let remote: DirSizeSource =
            serde_json::from_str(r#"{"kind":"remote","alias":"web"}"#).unwrap();
        match remote {
            DirSizeSource::Remote { trust_unknown, .. } => assert!(!trust_unknown),
            DirSizeSource::Local => panic!("ожидался remote"),
        }
    }

    // Регрессия: `UserSelector` подсчёт размера remote-директории должен идти
    // той же составной сессией `(alias, user)`, что и листинг панели.
    #[test]
    fn remote_source_deserializes_user_override() {
        let remote: DirSizeSource =
            serde_json::from_str(r#"{"kind":"remote","alias":"web","user":"root"}"#).unwrap();
        match remote {
            DirSizeSource::Remote { user, .. } => assert_eq!(user.as_deref(), Some("root")),
            DirSizeSource::Local => panic!("ожидался remote"),
        }
    }
}
