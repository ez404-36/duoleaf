//! Закладки путей: быстрый доступ к часто используемым local- и remote-путям
//! (Фаза 5, задача 11).
//!
//! Хранилище — JSON-файл (как [`crate::storage::ssh_host_meta`]): просто, без
//! доп. зависимостей и с детерминированной сериализацией. План MVP упоминал
//! SQLite, но для небольшого списка закладок отдельная СУБД избыточна — проект
//! сознательно избегает лишних зависимостей (см. AGENTS.md), поэтому применяется
//! тот же JSON-паттерн, что и для метаданных хостов.
//!
//! Remote-закладка хранит `alias` + путь; local-закладка — только путь.

use std::fmt;
use std::path::Path;

use serde::{Deserialize, Serialize};

/// Цель закладки: локальный путь или remote-путь (alias + путь).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum BookmarkTarget {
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

/// Тип файлового объекта в закладке: каталог для навигации или файл для быстрого
/// доступа. Старые JSON-записи без поля интерпретируются как каталоги.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum BookmarkEntryKind {
    /// Каталог (старая модель закладок).
    #[default]
    Directory,
    /// Файл или другой не-каталожный объект (симлинк трактуется как файл).
    File,
}

impl BookmarkTarget {
    /// Путь цели (без alias).
    #[must_use]
    pub fn path(&self) -> &str {
        match self {
            BookmarkTarget::Local { path } | BookmarkTarget::Remote { path, .. } => path,
        }
    }

    /// Является ли цель remote.
    #[must_use]
    pub fn is_remote(&self) -> bool {
        matches!(self, BookmarkTarget::Remote { .. })
    }
}

/// Одна закладка: человекочитаемое имя + цель.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Bookmark {
    /// Стабильный идентификатор (генерируется при добавлении).
    pub id: String,
    /// Отображаемое имя (по умолчанию — basename пути).
    pub name: String,
    /// Цель закладки.
    #[serde(flatten)]
    pub target: BookmarkTarget,
    /// Тип объекта: каталог или файл.
    #[serde(default)]
    pub entry_kind: BookmarkEntryKind,
}

/// Коллекция закладок в порядке добавления (стабильный порядок в UI).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(transparent)]
pub struct BookmarkStore {
    entries: Vec<Bookmark>,
}

/// Ошибка работы с хранилищем закладок.
#[derive(Debug)]
pub enum BookmarkError {
    /// Ошибка ввода-вывода.
    Io(std::io::Error),
    /// Ошибка (де)сериализации JSON.
    Serde(serde_json::Error),
}

impl fmt::Display for BookmarkError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            BookmarkError::Io(e) => write!(f, "ошибка ввода-вывода: {e}"),
            BookmarkError::Serde(e) => write!(f, "ошибка JSON: {e}"),
        }
    }
}

impl std::error::Error for BookmarkError {}

impl From<std::io::Error> for BookmarkError {
    fn from(e: std::io::Error) -> Self {
        BookmarkError::Io(e)
    }
}

impl From<serde_json::Error> for BookmarkError {
    fn from(e: serde_json::Error) -> Self {
        BookmarkError::Serde(e)
    }
}

/// Выводит имя закладки по умолчанию из пути (basename; для корня — сам путь).
#[must_use]
fn default_name(path: &str) -> String {
    let trimmed = path.trim_end_matches('/');
    if trimmed.is_empty() {
        return "/".to_string();
    }
    match trimmed.rsplit_once('/') {
        Some((_, name)) if !name.is_empty() => name.to_string(),
        _ => trimmed.to_string(),
    }
}

impl BookmarkStore {
    /// Пустое хранилище.
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Возвращает все закладки в порядке добавления.
    #[must_use]
    pub fn list(&self) -> &[Bookmark] {
        &self.entries
    }

    /// Количество закладок.
    #[must_use]
    pub fn len(&self) -> usize {
        self.entries.len()
    }

    /// Пусто ли хранилище.
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    /// Добавляет закладку. `name` — если `None` или пустое, берётся basename
    /// пути. `id` генерируется детерминированно из времени + счётчика вызовом
    /// `make_id`. Дубликаты (та же цель) не добавляются повторно — возвращается
    /// существующий id.
    ///
    /// Возвращает id добавленной (или уже существующей) закладки.
    pub fn add(
        &mut self,
        target: BookmarkTarget,
        entry_kind: BookmarkEntryKind,
        name: Option<String>,
        id: String,
    ) -> String {
        if let Some(existing) = self.entries.iter().find(|b| b.target == target) {
            return existing.id.clone();
        }
        let name = name
            .filter(|n| !n.trim().is_empty())
            .unwrap_or_else(|| default_name(target.path()));
        let bookmark = Bookmark {
            id: id.clone(),
            name,
            target,
            entry_kind,
        };
        self.entries.push(bookmark);
        id
    }

    /// Удаляет закладку по id. Возвращает `true`, если запись была.
    pub fn remove(&mut self, id: &str) -> bool {
        let before = self.entries.len();
        self.entries.retain(|b| b.id != id);
        self.entries.len() != before
    }

    /// Возвращает закладку по id (или `None`).
    #[must_use]
    pub fn get(&self, id: &str) -> Option<&Bookmark> {
        self.entries.iter().find(|b| b.id == id)
    }

    /// Разбирает хранилище из JSON. Пустая строка → пустое хранилище.
    ///
    /// # Errors
    /// [`BookmarkError::Serde`] при некорректном JSON.
    pub fn from_json(text: &str) -> Result<Self, BookmarkError> {
        if text.trim().is_empty() {
            return Ok(Self::default());
        }
        Ok(serde_json::from_str(text)?)
    }

    /// Сериализует хранилище в читаемый JSON.
    ///
    /// # Errors
    /// [`BookmarkError::Serde`] при ошибке сериализации.
    pub fn to_json(&self) -> Result<String, BookmarkError> {
        Ok(serde_json::to_string_pretty(self)?)
    }

    /// Загружает хранилище из файла. Отсутствие файла → пустое хранилище.
    ///
    /// # Errors
    /// [`BookmarkError::Io`] при ошибке чтения (кроме `NotFound`),
    /// [`BookmarkError::Serde`] при некорректном содержимом.
    pub fn load(path: &Path) -> Result<Self, BookmarkError> {
        match std::fs::read_to_string(path) {
            Ok(text) => Self::from_json(&text),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Self::default()),
            Err(e) => Err(BookmarkError::Io(e)),
        }
    }

    /// Сохраняет хранилище в файл (создаёт родительские директории).
    ///
    /// # Errors
    /// [`BookmarkError`] при ошибке записи/сериализации.
    pub fn save(&self, path: &Path) -> Result<(), BookmarkError> {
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

    fn local(path: &str) -> BookmarkTarget {
        BookmarkTarget::Local { path: path.into() }
    }

    fn remote(alias: &str, path: &str) -> BookmarkTarget {
        BookmarkTarget::Remote {
            alias: alias.into(),
            path: path.into(),
        }
    }

    #[test]
    fn add_uses_basename_when_name_absent() {
        let mut store = BookmarkStore::new();
        store.add(
            local("/home/user/projects"),
            BookmarkEntryKind::Directory,
            None,
            "id1".into(),
        );
        assert_eq!(store.list()[0].name, "projects");
    }

    #[test]
    fn add_uses_explicit_name() {
        let mut store = BookmarkStore::new();
        store.add(
            local("/srv/data"),
            BookmarkEntryKind::Directory,
            Some("Данные".into()),
            "id1".into(),
        );
        assert_eq!(store.list()[0].name, "Данные");
    }

    #[test]
    fn add_blank_name_falls_back_to_basename() {
        let mut store = BookmarkStore::new();
        store.add(
            local("/var/log"),
            BookmarkEntryKind::Directory,
            Some("   ".into()),
            "id1".into(),
        );
        assert_eq!(store.list()[0].name, "log");
    }

    #[test]
    fn default_name_for_root_path() {
        assert_eq!(default_name("/"), "/");
        assert_eq!(default_name(""), "/");
        assert_eq!(default_name("/home/"), "home");
        assert_eq!(default_name("relative"), "relative");
    }

    #[test]
    fn add_dedups_same_target() {
        let mut store = BookmarkStore::new();
        let id1 = store.add(
            local("/a"),
            BookmarkEntryKind::Directory,
            None,
            "id1".into(),
        );
        let id2 = store.add(
            local("/a"),
            BookmarkEntryKind::Directory,
            Some("другое имя".into()),
            "id2".into(),
        );
        assert_eq!(id1, id2, "дубликат должен вернуть существующий id");
        assert_eq!(store.len(), 1);
    }

    #[test]
    fn add_distinguishes_local_and_remote_same_path() {
        let mut store = BookmarkStore::new();
        store.add(
            local("/data"),
            BookmarkEntryKind::Directory,
            None,
            "id1".into(),
        );
        store.add(
            remote("web", "/data"),
            BookmarkEntryKind::Directory,
            None,
            "id2".into(),
        );
        assert_eq!(
            store.len(),
            2,
            "local и remote с одним путём — разные закладки"
        );
    }

    #[test]
    fn add_distinguishes_remote_by_alias() {
        let mut store = BookmarkStore::new();
        store.add(
            remote("web", "/data"),
            BookmarkEntryKind::Directory,
            None,
            "id1".into(),
        );
        store.add(
            remote("db", "/data"),
            BookmarkEntryKind::Directory,
            None,
            "id2".into(),
        );
        assert_eq!(store.len(), 2);
    }

    #[test]
    fn remove_reports_presence() {
        let mut store = BookmarkStore::new();
        store.add(
            local("/a"),
            BookmarkEntryKind::Directory,
            None,
            "id1".into(),
        );
        assert!(store.remove("id1"));
        assert!(!store.remove("id1"));
        assert!(store.is_empty());
    }

    #[test]
    fn get_returns_bookmark() {
        let mut store = BookmarkStore::new();
        store.add(
            remote("web", "/srv"),
            BookmarkEntryKind::Directory,
            Some("prod".into()),
            "id1".into(),
        );
        let b = store.get("id1").unwrap();
        assert_eq!(b.name, "prod");
        assert!(b.target.is_remote());
        assert_eq!(b.target.path(), "/srv");
        assert!(store.get("ghost").is_none());
    }

    #[test]
    fn list_preserves_insertion_order() {
        let mut store = BookmarkStore::new();
        store.add(
            local("/c"),
            BookmarkEntryKind::Directory,
            None,
            "id1".into(),
        );
        store.add(
            local("/a"),
            BookmarkEntryKind::Directory,
            None,
            "id2".into(),
        );
        store.add(
            local("/b"),
            BookmarkEntryKind::Directory,
            None,
            "id3".into(),
        );
        let names: Vec<&str> = store.list().iter().map(|b| b.target.path()).collect();
        assert_eq!(names, ["/c", "/a", "/b"]);
    }

    #[test]
    fn target_path_and_is_remote() {
        assert_eq!(local("/x").path(), "/x");
        assert!(!local("/x").is_remote());
        assert_eq!(remote("h", "/y").path(), "/y");
        assert!(remote("h", "/y").is_remote());
    }

    #[test]
    fn json_round_trip() {
        let mut store = BookmarkStore::new();
        store.add(
            local("/home"),
            BookmarkEntryKind::Directory,
            None,
            "id1".into(),
        );
        store.add(
            remote("web", "/srv"),
            BookmarkEntryKind::Directory,
            Some("prod".into()),
            "id2".into(),
        );
        let json = store.to_json().unwrap();
        let back = BookmarkStore::from_json(&json).unwrap();
        assert_eq!(store, back);
    }

    #[test]
    fn json_uses_camel_and_tag() {
        let mut store = BookmarkStore::new();
        store.add(
            remote("web", "/srv"),
            BookmarkEntryKind::Directory,
            Some("prod".into()),
            "id1".into(),
        );
        let json = store.to_json().unwrap();
        assert!(json.contains(r#""kind": "remote""#));
        assert!(json.contains(r#""alias": "web""#));
        assert!(json.contains(r#""entryKind": "directory""#));
    }

    #[test]
    fn old_json_without_entry_kind_is_directory() {
        let json = r#"[
            {
                "id": "old",
                "name": "home",
                "kind": "local",
                "path": "/home"
            }
        ]"#;
        let store = BookmarkStore::from_json(json).unwrap();
        assert_eq!(store.list()[0].entry_kind, BookmarkEntryKind::Directory);
    }

    #[test]
    fn add_preserves_file_kind_for_hotlist() {
        let mut store = BookmarkStore::new();
        store.add(
            local("/home/notes.txt"),
            BookmarkEntryKind::File,
            None,
            "id1".into(),
        );
        assert_eq!(store.list()[0].entry_kind, BookmarkEntryKind::File);
    }

    #[test]
    fn from_empty_string_is_empty() {
        assert!(BookmarkStore::from_json("").unwrap().is_empty());
        assert!(BookmarkStore::from_json("  \n").unwrap().is_empty());
    }

    #[test]
    fn from_invalid_json_errors() {
        let err = BookmarkStore::from_json("{ not json").unwrap_err();
        assert!(matches!(err, BookmarkError::Serde(_)));
        assert!(err.to_string().contains("JSON"));
    }

    #[test]
    fn load_missing_file_is_empty() {
        let dir = std::env::temp_dir().join(format!("duoleaf-bm-none-{}", std::process::id()));
        let path = dir.join("nope.json");
        assert!(BookmarkStore::load(&path).unwrap().is_empty());
    }

    #[test]
    fn save_then_load_round_trips() {
        let dir = std::env::temp_dir().join(format!(
            "duoleaf-bm-save-{}-{:?}",
            std::process::id(),
            std::thread::current().id()
        ));
        let path = dir.join("bookmarks.json");
        let mut store = BookmarkStore::new();
        store.add(
            local("/home"),
            BookmarkEntryKind::Directory,
            None,
            "id1".into(),
        );
        store.save(&path).unwrap();
        let loaded = BookmarkStore::load(&path).unwrap();
        assert_eq!(loaded, store);
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn error_from_io() {
        let io = std::io::Error::other("boom");
        let err: BookmarkError = io.into();
        assert!(err.to_string().contains("ввода-вывода"));
        let _: &dyn std::error::Error = &err;
    }
}
