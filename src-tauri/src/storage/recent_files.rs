//! Недавние файлы: быстрый доступ к недавно открытым и отредактированным
//! файлам (вкладка «Недавние файлы» диалога Directory Hotlist, `Ctrl+D`).
//!
//! Хранилище — JSON-файл (тот же паттерн, что [`crate::storage::history`]):
//! просто, без доп. зависимостей, с детерминированной сериализацией. Одна
//! глобальная лента (не per-source, не per-панель) последних
//! [`MAX_RECENT_FILES`] уникальных файлов, most-recent-first (повторный
//! доступ поднимает запись наверх, обновляя действие/время, без дубликата).
//!
//! Remote-запись хранит `alias` + путь; local-запись — только путь (та же
//! форма цели, что [`crate::storage::history::HistoryTarget`]). Дополнительно
//! каждая запись хранит последнее действие ([`RecentFileAction`]):
//! одна из: «открыт» (просмотр), «изменён» (редактор), «удалён», «перемещён».

use std::fmt;

use serde::{Deserialize, Serialize};

/// Максимум записей недавних файлов. При превышении обрезается самый старый хвост.
pub const MAX_RECENT_FILES: usize = 30;

/// Действие над файлом, которое привело к появлению/обновлению записи.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RecentFileAction {
    /// Файл открыт для просмотра (F3 / двойной клик).
    Opened,
    /// Файл изменён в редакторе (F4, сохранение).
    Edited,
    /// Файл удалён (безвозвратно или в корзину).
    Deleted,
    /// Файл перемещён (F6 / вырезать-вставить).
    Moved,
}

/// Цель записи: локальный путь или remote-путь (alias + путь). Та же форма,
/// что [`crate::storage::history::HistoryTarget`], но отдельный тип —
/// недавние файлы и история директорий не обязаны эволюционировать вместе.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum RecentFileTarget {
    /// Локальный путь.
    Local {
        /// Абсолютный путь в локальной ФС.
        path: String,
    },
    /// Remote-путь по alias хоста.
    Remote {
        /// Alias хоста из инвентаря.
        alias: String,
        /// Путь на remote-хосте.
        path: String,
    },
}

impl RecentFileTarget {
    /// Путь цели (без alias).
    #[must_use]
    pub fn path(&self) -> &str {
        match self {
            RecentFileTarget::Local { path } | RecentFileTarget::Remote { path, .. } => path,
        }
    }
}

/// Одна запись: цель + последнее действие + момент последнего доступа.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentFileEntry {
    /// Цель записи.
    #[serde(flatten)]
    pub target: RecentFileTarget,
    /// Последнее действие над файлом.
    pub action: RecentFileAction,
    /// Момент последнего доступа (unix-время, секунды).
    pub accessed_at: u64,
}

/// Коллекция записей most-recent-first (голова списка — самая свежая).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(transparent)]
pub struct RecentFileStore {
    entries: Vec<RecentFileEntry>,
}

/// Ошибка работы с хранилищем недавних файлов.
#[derive(Debug)]
pub enum RecentFileError {
    /// Ошибка ввода-вывода.
    Io(std::io::Error),
    /// Ошибка (де)сериализации JSON.
    Serde(serde_json::Error),
}

impl fmt::Display for RecentFileError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            RecentFileError::Io(e) => write!(f, "ошибка ввода-вывода: {e}"),
            RecentFileError::Serde(e) => write!(f, "ошибка JSON: {e}"),
        }
    }
}

impl std::error::Error for RecentFileError {}

impl From<std::io::Error> for RecentFileError {
    fn from(e: std::io::Error) -> Self {
        RecentFileError::Io(e)
    }
}

impl From<serde_json::Error> for RecentFileError {
    fn from(e: serde_json::Error) -> Self {
        RecentFileError::Serde(e)
    }
}

impl RecentFileStore {
    /// Пустое хранилище.
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Возвращает все записи most-recent-first.
    #[must_use]
    pub fn list(&self) -> &[RecentFileEntry] {
        &self.entries
    }

    /// Количество записей.
    #[must_use]
    pub fn len(&self) -> usize {
        self.entries.len()
    }

    /// Пусто ли хранилище.
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    /// Регистрирует доступ к `target` с действием `action` в момент
    /// `accessed_at` (unix-секунды).
    ///
    /// Если цель уже есть — старая запись удаляется, новая добавляется в
    /// начало (запись «поднимается наверх» с обновлённым действием/временем,
    /// а не дублируется). После вставки список обрезается до
    /// [`MAX_RECENT_FILES`] (удаляется самый старый хвост).
    pub fn push(&mut self, target: RecentFileTarget, action: RecentFileAction, accessed_at: u64) {
        self.entries.retain(|e| e.target != target);
        self.entries.insert(
            0,
            RecentFileEntry {
                target,
                action,
                accessed_at,
            },
        );
        self.entries.truncate(MAX_RECENT_FILES);
    }

    /// Разбирает хранилище из JSON. Пустая строка → пустое хранилище.
    ///
    /// # Errors
    /// [`RecentFileError::Serde`] при некорректном JSON.
    pub fn from_json(text: &str) -> Result<Self, RecentFileError> {
        if text.trim().is_empty() {
            return Ok(Self::default());
        }
        Ok(serde_json::from_str(text)?)
    }

    /// Сериализует хранилище в читаемый JSON.
    ///
    /// # Errors
    /// [`RecentFileError::Serde`] при ошибке сериализации.
    pub fn to_json(&self) -> Result<String, RecentFileError> {
        Ok(serde_json::to_string_pretty(self)?)
    }

    /// Загружает хранилище из файла. Отсутствие файла → пустое хранилище.
    ///
    /// # Errors
    /// [`RecentFileError::Io`] при ошибке чтения (кроме `NotFound`),
    /// [`RecentFileError::Serde`] при некорректном содержимом.
    pub fn load(path: &std::path::Path) -> Result<Self, RecentFileError> {
        match std::fs::read_to_string(path) {
            Ok(text) => Self::from_json(&text),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Self::default()),
            Err(e) => Err(RecentFileError::Io(e)),
        }
    }

    /// Сохраняет хранилище в файл (создаёт родительские директории).
    ///
    /// # Errors
    /// [`RecentFileError`] при ошибке записи/сериализации.
    pub fn save(&self, path: &std::path::Path) -> Result<(), RecentFileError> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::write(path, self.to_json()?)?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn local(path: &str) -> RecentFileTarget {
        RecentFileTarget::Local { path: path.into() }
    }

    fn remote(alias: &str, path: &str) -> RecentFileTarget {
        RecentFileTarget::Remote {
            alias: alias.into(),
            path: path.into(),
        }
    }

    #[test]
    fn push_adds_entry_at_head() {
        let mut store = RecentFileStore::new();
        store.push(local("/a.txt"), RecentFileAction::Opened, 100);
        store.push(local("/b.txt"), RecentFileAction::Edited, 200);
        let paths: Vec<&str> = store.list().iter().map(|e| e.target.path()).collect();
        assert_eq!(paths, ["/b.txt", "/a.txt"]);
    }

    #[test]
    fn push_same_target_moves_to_head_without_duplicate() {
        let mut store = RecentFileStore::new();
        store.push(local("/a.txt"), RecentFileAction::Opened, 100);
        store.push(local("/a.txt"), RecentFileAction::Edited, 200);
        assert_eq!(
            store.len(),
            1,
            "повторный доступ не должен создавать дубликат"
        );
        assert_eq!(store.list()[0].action, RecentFileAction::Edited);
        assert_eq!(store.list()[0].accessed_at, 200);
    }

    #[test]
    fn push_updates_action_on_repeat() {
        let mut store = RecentFileStore::new();
        store.push(local("/a.txt"), RecentFileAction::Edited, 100);
        store.push(local("/a.txt"), RecentFileAction::Opened, 200);
        assert_eq!(store.len(), 1);
        assert_eq!(store.list()[0].action, RecentFileAction::Opened);
    }

    #[test]
    fn accepts_deleted_and_moved_actions() {
        let mut store = RecentFileStore::new();
        store.push(local("/gone.txt"), RecentFileAction::Deleted, 100);
        store.push(local("/moved.txt"), RecentFileAction::Moved, 200);
        assert_eq!(store.list()[1].action, RecentFileAction::Deleted);
        assert_eq!(store.list()[0].action, RecentFileAction::Moved);
    }

    #[test]
    fn push_distinguishes_local_and_remote_same_path() {
        let mut store = RecentFileStore::new();
        store.push(local("/data/app.log"), RecentFileAction::Opened, 1);
        store.push(remote("web", "/data/app.log"), RecentFileAction::Opened, 2);
        assert_eq!(
            store.len(),
            2,
            "local и remote с одним путём — разные записи"
        );
    }

    #[test]
    fn push_distinguishes_remote_by_alias() {
        let mut store = RecentFileStore::new();
        store.push(remote("web", "/data/app.log"), RecentFileAction::Opened, 1);
        store.push(remote("db", "/data/app.log"), RecentFileAction::Opened, 2);
        assert_eq!(store.len(), 2);
    }

    #[test]
    fn push_truncates_tail_beyond_limit() {
        let mut store = RecentFileStore::new();
        for i in 0..(MAX_RECENT_FILES + 5) {
            store.push(
                local(&format!("/p{i}.txt")),
                RecentFileAction::Opened,
                i as u64,
            );
        }
        assert_eq!(store.len(), MAX_RECENT_FILES);
        let paths: Vec<&str> = store.list().iter().map(|e| e.target.path()).collect();
        assert_eq!(paths[0], format!("/p{}.txt", MAX_RECENT_FILES + 4));
        assert!(!paths.contains(&"/p0.txt"));
    }

    #[test]
    fn target_path() {
        assert_eq!(local("/x.txt").path(), "/x.txt");
        assert_eq!(remote("h", "/y.txt").path(), "/y.txt");
    }

    #[test]
    fn json_round_trip() {
        let mut store = RecentFileStore::new();
        store.push(local("/home/notes.md"), RecentFileAction::Opened, 1);
        store.push(remote("web", "/srv/cfg"), RecentFileAction::Edited, 2);
        let json = store.to_json().unwrap();
        let back = RecentFileStore::from_json(&json).unwrap();
        assert_eq!(store, back);
    }

    #[test]
    fn json_uses_camel_and_tag() {
        let mut store = RecentFileStore::new();
        store.push(remote("web", "/srv/cfg"), RecentFileAction::Edited, 42);
        let json = store.to_json().unwrap();
        assert!(json.contains(r#""kind": "remote""#));
        assert!(json.contains(r#""alias": "web""#));
        assert!(json.contains(r#""accessedAt": 42"#));
        assert!(json.contains(r#""action": "edited""#));
    }

    #[test]
    fn from_empty_string_is_empty() {
        assert!(RecentFileStore::from_json("").unwrap().is_empty());
        assert!(RecentFileStore::from_json("  \n").unwrap().is_empty());
    }

    #[test]
    fn from_invalid_json_errors() {
        let err = RecentFileStore::from_json("{ not json").unwrap_err();
        assert!(matches!(err, RecentFileError::Serde(_)));
        assert!(err.to_string().contains("JSON"));
    }

    #[test]
    fn load_missing_file_is_empty() {
        let dir = std::env::temp_dir().join(format!("duoleaf-recent-none-{}", std::process::id()));
        let path = dir.join("nope.json");
        assert!(RecentFileStore::load(&path).unwrap().is_empty());
    }

    #[test]
    fn save_then_load_round_trips() {
        let dir = std::env::temp_dir().join(format!(
            "duoleaf-recent-save-{}-{:?}",
            std::process::id(),
            std::thread::current().id()
        ));
        let path = dir.join("recent_files.json");
        let mut store = RecentFileStore::new();
        store.push(local("/home/notes.md"), RecentFileAction::Edited, 1);
        store.save(&path).unwrap();
        let loaded = RecentFileStore::load(&path).unwrap();
        assert_eq!(loaded, store);
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn error_from_io() {
        let io = std::io::Error::other("boom");
        let err: RecentFileError = io.into();
        assert!(err.to_string().contains("ввода-вывода"));
        let _: &dyn std::error::Error = &err;
    }
}
