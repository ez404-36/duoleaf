//! Tauri-команды рекурсивного поиска (Фаза 5, задача 12).
//!
//! Поиск стримит результаты батчами через Tauri-события:
//! - `search://hit` — батч [`SearchHit`] (с id операции),
//! - `search://done` — завершение (id, число совпадений, truncated, ошибки).
//!
//! Отмена регистрируется в [`AppState::searches`] и вызывается командой
//! [`search_cancel`]. Тонкий слой: алгоритм и его тесты — в `core::search`.

use serde::Serialize;
use tauri::{Emitter, State};
use tokio_util::sync::CancellationToken;

use crate::commands::fs::{keychain_password_provider_pub, AppState};
use crate::core::fs_error::CommandError;
use crate::core::search::listers::{LocalLister, SftpLister};
use crate::core::search::{search as run_search, SearchHit, SearchQuery};
use crate::core::ssh_transport::{reject_unknown_policy, trust_all_policy};

/// Размер батча результатов поиска, стримируемых в UI.
const SEARCH_BATCH_SIZE: usize = 50;

/// Источник поиска (local/remote) из frontend.
#[derive(Debug, Clone, serde::Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum SearchSource {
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

/// Событие батча результатов поиска.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHitEvent {
    /// Id операции поиска.
    pub id: String,
    /// Батч найденных совпадений.
    pub hits: Vec<SearchHit>,
}

/// Событие завершения поиска.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchDoneEvent {
    /// Id операции поиска.
    pub id: String,
    /// Сколько совпадений найдено.
    pub matched: usize,
    /// Достигнут ли лимит результатов.
    pub truncated: bool,
    /// Отменён ли поиск пользователем.
    pub cancelled: bool,
    /// Директории, которые не удалось прочитать (путь + причина).
    pub errors: Vec<SearchDirError>,
}

/// Ошибка обхода отдельной директории.
///
/// `reason` — структурная [`CommandError`], а не строка: `Permission denied`
/// при обходе системных каталогов возникает массово, и UI должен показать
/// переведённое «Нет доступа», а не дамп `os error 13` в локали ОС.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchDirError {
    /// Путь директории.
    pub path: String,
    /// Причина ошибки (код для перевода + технические детали).
    pub reason: CommandError,
}

/// Запускает рекурсивный поиск, стримя результаты через события до завершения
/// или отмены. Возвращается после завершения обхода (события эмитятся по ходу).
///
/// # Errors
/// [`CommandError`] при сбое подключения к remote-источнику или невалидном
/// шаблоне поиска.
#[tauri::command]
pub async fn search_start(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    id: String,
    source: SearchSource,
    query: SearchQuery,
) -> Result<(), CommandError> {
    let cancel = CancellationToken::new();
    state
        .searches
        .lock()
        .await
        .insert(id.clone(), cancel.clone());

    let result = match source {
        SearchSource::Local => {
            let lister = LocalLister;
            run_and_emit(&app, &id, &lister, &query, &cancel).await
        }
        SearchSource::Remote {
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
                .map_err(CommandError::from_err)?;
            let lister = SftpLister::new(session.sftp());
            run_and_emit(&app, &id, &lister, &query, &cancel).await
        }
    };

    state.searches.lock().await.remove(&id);
    result
}

/// Выполняет обход, эмитит батчи и финальное событие. Ошибка отмены не
/// считается ошибкой команды — сообщается через `cancelled: true`.
async fn run_and_emit<L>(
    app: &tauri::AppHandle,
    id: &str,
    lister: &L,
    query: &SearchQuery,
    cancel: &CancellationToken,
) -> Result<(), CommandError>
where
    L: crate::core::search::DirLister + ?Sized,
{
    let app_cl = app.clone();
    let id_cl = id.to_string();
    let outcome = run_search(lister, query, SEARCH_BATCH_SIZE, cancel, move |hits| {
        // Ошибку эмита события намеренно игнорируем: канал мог закрыться
        // (окно закрыто) — это не должно ронять поиск.
        let _ = app_cl.emit(
            "search://hit",
            SearchHitEvent {
                id: id_cl.clone(),
                hits,
            },
        );
    })
    .await;

    let done = match outcome {
        Ok(outcome) => SearchDoneEvent {
            id: id.to_string(),
            matched: outcome.matched,
            truncated: outcome.truncated,
            cancelled: false,
            errors: outcome
                .errors
                .into_iter()
                .map(|(path, reason)| SearchDirError { path, reason })
                .collect(),
        },
        Err(crate::core::search::SearchError::Cancelled) => SearchDoneEvent {
            id: id.to_string(),
            matched: 0,
            truncated: false,
            cancelled: true,
            errors: Vec::new(),
        },
        Err(e) => return Err(CommandError::from_err(e)),
    };

    // Сбой эмита события — ошибка канала Tauri (окно закрыто), а не домена:
    // своей переводимой категории у неё нет.
    app.emit("search://done", done)
        .map_err(|e| CommandError::other(e.to_string()))?;
    Ok(())
}

/// Отменяет активный поиск по id.
#[tauri::command]
pub async fn search_cancel(state: State<'_, AppState>, id: String) -> Result<(), CommandError> {
    if let Some(token) = state.searches.lock().await.get(&id) {
        token.cancel();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hit_event_serializes_camel_case() {
        let ev = SearchHitEvent {
            id: "s1".into(),
            hits: vec![SearchHit {
                path: "/a/b.txt".into(),
                name: "b.txt".into(),
                is_dir: false,
            }],
        };
        let json = serde_json::to_string(&ev).unwrap();
        assert!(json.contains(r#""id":"s1""#));
        assert!(json.contains(r#""isDir":false"#));
    }

    #[test]
    fn done_event_serializes_camel_case() {
        let ev = SearchDoneEvent {
            id: "s1".into(),
            matched: 3,
            truncated: true,
            cancelled: false,
            errors: vec![SearchDirError {
                path: "/locked".into(),
                reason: CommandError::new(
                    crate::core::fs_error::FsErrorCode::PermissionDenied,
                    "ошибка ввода-вывода: Отказано в доступе (os error 13)",
                ),
            }],
        };
        let json = serde_json::to_string(&ev).unwrap();
        assert!(json.contains(r#""matched":3"#));
        assert!(json.contains(r#""truncated":true"#));
        assert!(json.contains(r#""cancelled":false"#));
        // Причина приходит структурой с кодом — frontend переводит его сам,
        // а не показывает строку в локали ОС.
        assert!(json.contains(r#""code":"permissionDenied""#));
        assert!(json.contains(r#""params":{}"#));
        assert!(json.contains("os error 13"), "диагностика сохранена");
    }

    #[test]
    fn dir_error_reason_keeps_params_for_translation() {
        let ev = SearchDirError {
            path: "/srv".into(),
            reason: CommandError::with_params(
                crate::core::fs_error::FsErrorCode::SshHostNotFound,
                crate::core::fs_error::one_param("alias", "web"),
                "хост не найден в инвентаре: web",
            ),
        };
        let json = serde_json::to_string(&ev).unwrap();
        assert!(json.contains(r#""params":{"alias":"web"}"#));
    }

    #[test]
    fn source_deserializes_local_and_remote() {
        let local: SearchSource = serde_json::from_str(r#"{"kind":"local"}"#).unwrap();
        assert!(matches!(local, SearchSource::Local));

        let remote: SearchSource =
            serde_json::from_str(r#"{"kind":"remote","alias":"web","trustUnknown":true}"#).unwrap();
        match remote {
            SearchSource::Remote {
                alias,
                trust_unknown,
                user,
            } => {
                assert_eq!(alias, "web");
                assert!(trust_unknown);
                assert_eq!(user, None);
            }
            SearchSource::Local => panic!("ожидался remote"),
        }
    }

    #[test]
    fn remote_source_defaults_trust_unknown_false() {
        let remote: SearchSource =
            serde_json::from_str(r#"{"kind":"remote","alias":"web"}"#).unwrap();
        match remote {
            SearchSource::Remote { trust_unknown, .. } => assert!(!trust_unknown),
            SearchSource::Local => panic!("ожидался remote"),
        }
    }

    // Регрессия: `UserSelector` поиск должен идти той же составной сессией
    // `(alias, user)`, что и листинг панели.
    #[test]
    fn remote_source_deserializes_user_override() {
        let remote: SearchSource =
            serde_json::from_str(r#"{"kind":"remote","alias":"web","user":"root"}"#).unwrap();
        match remote {
            SearchSource::Remote { user, .. } => assert_eq!(user.as_deref(), Some("root")),
            SearchSource::Local => panic!("ожидался remote"),
        }
    }

    #[test]
    fn search_query_deserializes_regex_mode_from_frontend_payload() {
        let json = r#"{"root":"/","pattern":"^lib.*\\.rs$","caseSensitive":true,"mode":"regex"}"#;
        let query: crate::core::search::SearchQuery = serde_json::from_str(json).unwrap();
        assert_eq!(query.mode, crate::core::search::MatchMode::Regex);
    }
}
