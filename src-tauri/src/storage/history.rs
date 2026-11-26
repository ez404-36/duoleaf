//! История посещённых директорий: быстрый доступ к недавним local- и
//! remote-путям (Directory Hotlist, `Ctrl+D`).
//!
//! Хранилище — JSON-файл (тот же паттерн, что [`crate::storage::bookmarks`]):
//! просто, без доп. зависимостей, с детерминированной сериализацией. Одна
//! глобальная лента (не per-source, не per-панель) последних
//! [`MAX_HISTORY_ENTRIES`] уникальных посещённых директорий, most-recent-first
//! (повторный визит поднимает запись наверх без дубликата, а не добавляет
//! новую).
//!
//! Remote-запись хранит `alias` + путь; local-запись — только путь (та же
//! форма цели, что [`crate::storage::bookmarks::BookmarkTarget`]).

use std::fmt;
use std::path::Path;

use serde::{Deserialize, Serialize};

/// Максимум записей истории. При превышении обрезается самый старый хвост.
pub const MAX_HISTORY_ENTRIES: usize = 20;

/// Цель записи истории: локальный путь или remote-путь (alias + путь).
/// Та же форма, что [`crate::storage::bookmarks::BookmarkTarget`], но
/// отдельный тип — история и закладки не обязаны эволюционировать вместе.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum HistoryTarget {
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

impl HistoryTarget {
    /// Путь цели (без alias).
    #[must_use]
    pub fn path(&self) -> &str {
        match self {
            HistoryTarget::Local { path } | HistoryTarget::Remote { path, .. } => path,
        }
    }
}

/// Одна запись истории: цель + момент последнего посещения (unix-секунды).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryEntry {
    /// Цель записи.
    #[serde(flatten)]
    pub target: HistoryTarget,
    /// Момент последнего посещения (unix-время, секунды).
    pub visited_at: u64,
}

/// Коллекция записей истории most-recent-first (голова списка — самая свежая).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(transparent)]
pub struct HistoryStore {
    entries: Vec<HistoryEntry>,
}

/// Ошибка работы с хранилищем истории.
#[derive(Debug)]
pub enum HistoryError {
    /// Ошибка ввода-вывода.
    Io(std::io::Error),
    /// Ошибка (де)сериализации JSON.
    Serde(serde_json::Error),
}

impl fmt::Display for HistoryError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            HistoryError::Io(e) => write!(f, "ошибка ввода-вывода: {e}"),
            HistoryError::Serde(e) => write!(f, "ошибка JSON: {e}"),
        }
    }
}

impl std::error::Error for HistoryError {}

impl From<std::io::Error> for HistoryError {
    fn from(e: std::io::Error) -> Self {
        HistoryError::Io(e)
    }
}

impl From<serde_json::Error> for HistoryError {
    fn from(e: serde_json::Error) -> Self {
        HistoryError::Serde(e)
    }
}

impl HistoryStore {
    /// Пустое хранилище.
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Возвращает все записи most-recent-first.
    #[must_use]
    pub fn list(&self) -> &[HistoryEntry] {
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

    /// Регистрирует посещение `target` в момент `visited_at` (unix-секунды).
    ///
    /// Если цель уже есть в истории — старая запись удаляется, новая
    /// добавляется в начало (запись «поднимается наверх», а не дублируется).
    /// После вставки список обрезается до [`MAX_HISTORY_ENTRIES`] (удаляется
    /// самый старый хвост).
    pub fn push(&mut self, target: HistoryTarget, visited_at: u64) {
        self.entries.retain(|e| e.target != target);
        self.entries.insert(0, HistoryEntry { target, visited_at });
        self.entries.truncate(MAX_HISTORY_ENTRIES);
    }

    /// Разбирает хранилище из JSON. Пустая строка → пустое хранилище.
    ///
    /// # Errors
    /// [`HistoryError::Serde`] при некорректном JSON.
    pub fn from_json(text: &str) -> Result<Self, HistoryError> {
        if text.trim().is_empty() {
            return Ok(Self::default());
        }
        Ok(serde_json::from_str(text)?)
    }

    /// Сериализует хранилище в читаемый JSON.
    ///
    /// # Errors
    /// [`HistoryError::Serde`] при ошибке сериализации.
    pub fn to_json(&self) -> Result<String, HistoryError> {
        Ok(serde_json::to_string_pretty(self)?)
    }

    /// Загружает хранилище из файла. Отсутствие файла → пустое хранилище.
    ///
    /// # Errors
    /// [`HistoryError::Io`] при ошибке чтения (кроме `NotFound`),
    /// [`HistoryError::Serde`] при некорректном содержимом.
    pub fn load(path: &Path) -> Result<Self, HistoryError> {
        match std::fs::read_to_string(path) {
            Ok(text) => Self::from_json(&text),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Self::default()),
            Err(e) => Err(HistoryError::Io(e)),
        }
    }

    /// Сохраняет хранилище в файл (создаёт родительские директории).
    ///
    /// # Errors
    /// [`HistoryError`] при ошибке записи/сериализации.
    pub fn save(&self, path: &Path) -> Result<(), HistoryError> {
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

    fn local(path: &str) -> HistoryTarget {
        HistoryTarget::Local { path: path.into() }
    }

    fn remote(alias: &str, path: &str) -> HistoryTarget {
        HistoryTarget::Remote {
            alias: alias.into(),
            path: path.into(),
        }
    }

    #[test]
    fn push_adds_entry_at_head() {
        let mut store = HistoryStore::new();
        store.push(local("/a"), 100);
        store.push(local("/b"), 200);
        let paths: Vec<&str> = store.list().iter().map(|e| e.target.path()).collect();
        assert_eq!(paths, ["/b", "/a"]);
    }

    #[test]
    fn push_same_target_moves_to_head_without_duplicate() {
        let mut store = HistoryStore::new();
        store.push(local("/a"), 100);
        store.push(local("/b"), 200);
        store.push(local("/a"), 300);
        assert_eq!(
            store.len(),
            2,
            "повторный визит не должен создавать дубликат"
        );
        let paths: Vec<&str> = store.list().iter().map(|e| e.target.path()).collect();
        assert_eq!(paths, ["/a", "/b"]);
        assert_eq!(store.list()[0].visited_at, 300);
    }

    #[test]
    fn push_distinguishes_local_and_remote_same_path() {
        let mut store = HistoryStore::new();
        store.push(local("/data"), 1);
        store.push(remote("web", "/data"), 2);
        assert_eq!(
            store.len(),
            2,
            "local и remote с одним путём — разные записи"
        );
    }

    #[test]
    fn push_distinguishes_remote_by_alias() {
        let mut store = HistoryStore::new();
        store.push(remote("web", "/data"), 1);
        store.push(remote("db", "/data"), 2);
        assert_eq!(store.len(), 2);
    }

    #[test]
    fn push_truncates_tail_beyond_limit() {
        let mut store = HistoryStore::new();
        for i in 0..(MAX_HISTORY_ENTRIES + 5) {
            store.push(local(&format!("/p{i}")), i as u64);
        }
        assert_eq!(store.len(), MAX_HISTORY_ENTRIES);
        // Самые старые (p0..p4) должны быть вытеснены, самая свежая (последняя) — в голове.
        let paths: Vec<&str> = store.list().iter().map(|e| e.target.path()).collect();
        assert_eq!(paths[0], format!("/p{}", MAX_HISTORY_ENTRIES + 4));
        assert!(!paths.contains(&"/p0"));
    }

    #[test]
    fn target_path() {
        assert_eq!(local("/x").path(), "/x");
        assert_eq!(remote("h", "/y").path(), "/y");
    }

    #[test]
    fn json_round_trip() {
        let mut store = HistoryStore::new();
        store.push(local("/home"), 1);
        store.push(remote("web", "/srv"), 2);
        let json = store.to_json().unwrap();
        let back = HistoryStore::from_json(&json).unwrap();
        assert_eq!(store, back);
    }

    #[test]
    fn json_uses_camel_and_tag() {
        let mut store = HistoryStore::new();
        store.push(remote("web", "/srv"), 42);
        let json = store.to_json().unwrap();
        assert!(json.contains(r#""kind": "remote""#));
        assert!(json.contains(r#""alias": "web""#));
        assert!(json.contains(r#""visitedAt": 42"#));
    }

    #[test]
    fn from_empty_string_is_empty() {
        assert!(HistoryStore::from_json("").unwrap().is_empty());
        assert!(HistoryStore::from_json("  \n").unwrap().is_empty());
    }

    #[test]
    fn from_invalid_json_errors() {
        let err = HistoryStore::from_json("{ not json").unwrap_err();
        assert!(matches!(err, HistoryError::Serde(_)));
        assert!(err.to_string().contains("JSON"));
    }

    #[test]
    fn load_missing_file_is_empty() {
        let dir = std::env::temp_dir().join(format!("duoleaf-hist-none-{}", std::process::id()));
        let path = dir.join("nope.json");
        assert!(HistoryStore::load(&path).unwrap().is_empty());
    }

    #[test]
    fn save_then_load_round_trips() {
        let dir = std::env::temp_dir().join(format!(
            "duoleaf-hist-save-{}-{:?}",
            std::process::id(),
            std::thread::current().id()
        ));
        let path = dir.join("history.json");
        let mut store = HistoryStore::new();
        store.push(local("/home"), 1);
        store.save(&path).unwrap();
        let loaded = HistoryStore::load(&path).unwrap();
        assert_eq!(loaded, store);
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn error_from_io() {
        let io = std::io::Error::other("boom");
        let err: HistoryError = io.into();
        assert!(err.to_string().contains("ввода-вывода"));
        let _: &dyn std::error::Error = &err;
    }
}
