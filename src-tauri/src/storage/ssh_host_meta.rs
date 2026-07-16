//! Локальные метаданные SSH-хостов, дополняющие `~/.ssh/config`.
//!
//! Хранит данные, которых нет в конфиге OpenSSH: заметки, метод аутентификации
//! по умолчанию, последнее использование. Формат — JSON-файл (простой и без
//! доп. зависимостей). Закладки путей (Фаза 5) будут в SQLite отдельно.

use std::collections::BTreeMap;
use std::fmt;
use std::path::Path;

use serde::{Deserialize, Serialize};

/// Предпочитаемый метод аутентификации для хоста.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "kebab-case")]
pub enum AuthMethod {
    /// Порядок по умолчанию: agent → key-file → password.
    #[default]
    Auto,
    /// Только SSH-agent.
    Agent,
    /// Файл ключа (`IdentityFile`).
    Key,
    /// Пароль из keychain.
    Password,
}

/// Метаданные одного хоста.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
pub struct HostMeta {
    /// Свободная заметка пользователя.
    #[serde(default)]
    pub note: String,
    /// Предпочитаемый метод аутентификации.
    #[serde(default)]
    pub auth: AuthMethod,
    /// Момент последнего успешного использования (unix-время, секунды).
    #[serde(default)]
    pub last_used: Option<u64>,
}

/// Коллекция метаданных, ключ — alias хоста.
///
/// `BTreeMap` даёт детерминированный порядок сериализации (стабильные диффы).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(transparent)]
pub struct HostMetaStore {
    entries: BTreeMap<String, HostMeta>,
}

/// Ошибка работы с хранилищем метаданных.
#[derive(Debug)]
pub enum MetaError {
    /// Ошибка ввода-вывода.
    Io(std::io::Error),
    /// Ошибка (де)сериализации JSON.
    Serde(serde_json::Error),
}

impl fmt::Display for MetaError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            MetaError::Io(e) => write!(f, "ошибка ввода-вывода: {e}"),
            MetaError::Serde(e) => write!(f, "ошибка JSON: {e}"),
        }
    }
}

impl std::error::Error for MetaError {}

impl From<std::io::Error> for MetaError {
    fn from(e: std::io::Error) -> Self {
        MetaError::Io(e)
    }
}

impl From<serde_json::Error> for MetaError {
    fn from(e: serde_json::Error) -> Self {
        MetaError::Serde(e)
    }
}

impl HostMetaStore {
    /// Пустое хранилище.
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Возвращает метаданные хоста (или `None`).
    #[must_use]
    pub fn get(&self, alias: &str) -> Option<&HostMeta> {
        self.entries.get(alias)
    }

    /// Устанавливает метаданные хоста, перезаписывая существующие.
    pub fn set(&mut self, alias: &str, meta: HostMeta) {
        self.entries.insert(alias.to_string(), meta);
    }

    /// Удаляет метаданные хоста. Возвращает `true`, если запись была.
    pub fn remove(&mut self, alias: &str) -> bool {
        self.entries.remove(alias).is_some()
    }

    /// Переименовывает ключ, сохраняя метаданные. Возвращает `true`, если
    /// старый ключ существовал и переименование выполнено.
    pub fn rename(&mut self, old_alias: &str, new_alias: &str) -> bool {
        match self.entries.remove(old_alias) {
            Some(meta) => {
                self.entries.insert(new_alias.to_string(), meta);
                true
            }
            None => false,
        }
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

    /// Разбирает хранилище из JSON-строки. Пустая строка → пустое хранилище.
    ///
    /// # Errors
    /// [`MetaError::Serde`] при некорректном JSON.
    pub fn from_json(text: &str) -> Result<Self, MetaError> {
        if text.trim().is_empty() {
            return Ok(Self::default());
        }
        Ok(serde_json::from_str(text)?)
    }

    /// Сериализует хранилище в компактный, детерминированный JSON.
    ///
    /// # Errors
    /// [`MetaError::Serde`] при ошибке сериализации.
    pub fn to_json(&self) -> Result<String, MetaError> {
        Ok(serde_json::to_string_pretty(self)?)
    }

    /// Загружает хранилище из файла. Отсутствие файла → пустое хранилище.
    ///
    /// # Errors
    /// [`MetaError::Io`] при ошибке чтения (кроме `NotFound`),
    /// [`MetaError::Serde`] при некорректном содержимом.
    pub fn load(path: &Path) -> Result<Self, MetaError> {
        match std::fs::read_to_string(path) {
            Ok(text) => Self::from_json(&text),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Self::default()),
            Err(e) => Err(MetaError::Io(e)),
        }
    }

    /// Сохраняет хранилище в файл (создаёт родительские директории).
    ///
    /// # Errors
    /// [`MetaError::Io`]/[`MetaError::Serde`] при ошибке записи/сериализации.
    pub fn save(&self, path: &Path) -> Result<(), MetaError> {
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

    fn sample() -> HostMeta {
        HostMeta {
            note: "прод-сервер".into(),
            auth: AuthMethod::Key,
            last_used: Some(1_700_000_000),
        }
    }

    #[test]
    fn set_and_get() {
        let mut store = HostMetaStore::new();
        store.set("web", sample());
        assert_eq!(store.get("web"), Some(&sample()));
        assert_eq!(store.len(), 1);
        assert!(!store.is_empty());
    }

    #[test]
    fn get_missing_is_none() {
        let store = HostMetaStore::new();
        assert!(store.get("ghost").is_none());
        assert!(store.is_empty());
    }

    #[test]
    fn set_overwrites() {
        let mut store = HostMetaStore::new();
        store.set("web", HostMeta::default());
        store.set("web", sample());
        assert_eq!(store.get("web"), Some(&sample()));
        assert_eq!(store.len(), 1);
    }

    #[test]
    fn remove_reports_presence() {
        let mut store = HostMetaStore::new();
        store.set("web", sample());
        assert!(store.remove("web"));
        assert!(!store.remove("web"));
    }

    #[test]
    fn rename_moves_meta() {
        let mut store = HostMetaStore::new();
        store.set("web", sample());
        assert!(store.rename("web", "web2"));
        assert!(store.get("web").is_none());
        assert_eq!(store.get("web2"), Some(&sample()));
    }

    #[test]
    fn rename_missing_returns_false() {
        let mut store = HostMetaStore::new();
        assert!(!store.rename("ghost", "new"));
    }

    #[test]
    fn json_round_trip() {
        let mut store = HostMetaStore::new();
        store.set("web", sample());
        store.set("db", HostMeta::default());
        let json = store.to_json().unwrap();
        let back = HostMetaStore::from_json(&json).unwrap();
        assert_eq!(store, back);
    }

    #[test]
    fn from_empty_string_is_empty_store() {
        assert!(HostMetaStore::from_json("").unwrap().is_empty());
        assert!(HostMetaStore::from_json("   \n").unwrap().is_empty());
    }

    #[test]
    fn from_invalid_json_errors() {
        let err = HostMetaStore::from_json("{ not json").unwrap_err();
        assert!(matches!(err, MetaError::Serde(_)));
        assert!(err.to_string().contains("JSON"));
    }

    #[test]
    fn auth_method_default_is_auto() {
        assert_eq!(AuthMethod::default(), AuthMethod::Auto);
    }

    #[test]
    fn auth_method_serializes_kebab_case() {
        let json = serde_json::to_string(&AuthMethod::Password).unwrap();
        assert_eq!(json, "\"password\"");
    }

    #[test]
    fn load_missing_file_yields_empty() {
        let dir = std::env::temp_dir().join(format!("duoleaf-meta-{}", std::process::id()));
        let path = dir.join("does-not-exist.json");
        let store = HostMetaStore::load(&path).unwrap();
        assert!(store.is_empty());
    }

    #[test]
    fn save_then_load_round_trips() {
        let dir = std::env::temp_dir().join(format!("duoleaf-meta-save-{}", std::process::id()));
        let path = dir.join("meta.json");
        let mut store = HostMetaStore::new();
        store.set("web", sample());
        store.save(&path).unwrap();

        let loaded = HostMetaStore::load(&path).unwrap();
        assert_eq!(loaded, store);

        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn meta_error_from_io() {
        let io = std::io::Error::other("boom");
        let err: MetaError = io.into();
        assert!(err.to_string().contains("ввода-вывода"));
        let _: &dyn std::error::Error = &err;
    }
}
