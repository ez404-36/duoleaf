//! Хранение паролей SSH-хостов в системном keychain.
//!
//! Пароли НЕ хранятся в `~/.ssh/config` и НЕ логируются (см. AGENTS.md).
//! Ключ записи в keychain — alias хоста; service — [`SERVICE_NAME`].
//!
//! Нативный keychain недоступен в headless-окружении, поэтому доступ к нему
//! изолирован за трейтом [`PasswordStore`]: тесты используют in-memory
//! реализацию, продакшн — [`KeyringStore`] поверх крейта `keyring`.

use std::fmt;

/// Имя сервиса в keychain, под которым хранятся пароли Duoleaf.
pub const SERVICE_NAME: &str = "app.duoleaf.ssh";

/// Ошибка доступа к хранилищу паролей.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PasswordError {
    /// Запись не найдена.
    NotFound,
    /// Ошибка backend-а keychain (сообщение без секретов).
    Backend(String),
}

impl fmt::Display for PasswordError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            PasswordError::NotFound => write!(f, "пароль не найден"),
            PasswordError::Backend(msg) => write!(f, "ошибка keychain: {msg}"),
        }
    }
}

impl std::error::Error for PasswordError {}

/// Абстракция над защищённым хранилищем паролей.
pub trait PasswordStore {
    /// Сохраняет пароль для хоста `alias`.
    ///
    /// # Errors
    /// [`PasswordError::Backend`] при ошибке backend-а.
    fn set_password(&self, alias: &str, password: &str) -> Result<(), PasswordError>;

    /// Читает пароль для хоста `alias`.
    ///
    /// # Errors
    /// [`PasswordError::NotFound`] если записи нет; [`PasswordError::Backend`]
    /// при ошибке backend-а.
    fn get_password(&self, alias: &str) -> Result<String, PasswordError>;

    /// Удаляет пароль для хоста `alias`. Отсутствие записи — не ошибка.
    ///
    /// # Errors
    /// [`PasswordError::Backend`] при ошибке backend-а.
    fn delete_password(&self, alias: &str) -> Result<(), PasswordError>;
}

/// Сериализует доступ к системному keychain между тестами в этом и других
/// модулях (`commands::ssh`), которые реально бьют в один и тот же
/// headless-демон (gnome-keyring/Secret Service через D-Bus). Без этого
/// параллельные `cargo test` потоки конкурируют за общее соединение с
/// демоном и изредка ловят гонку на `Entry::new`/`set_password`, что не
/// связано с логикой самого кода — только с общим внешним ресурсом теста.
/// `#[cfg(test)]`-приватность недостаточна: `commands::ssh` — отдельный
/// модуль, поэтому лок объявлен `pub(crate)`.
#[cfg(test)]
pub(crate) static KEYCHAIN_TEST_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

/// Реализация [`PasswordStore`] поверх системного keychain (`keyring`).
///
/// Имя сервиса задаётся при создании: SSH-пароли — [`SERVICE_NAME`], ключ
/// TLS CA Duoleaf Link — `tls_ca::CA_SERVICE` (см. [`KeyringStore::with_service`]).
#[derive(Debug, Clone, Copy)]
pub struct KeyringStore {
    service: &'static str,
}

impl Default for KeyringStore {
    /// Дефолт — сервис SSH-паролей ([`SERVICE_NAME`]); derive-Default дал бы
    /// пустую строку.
    fn default() -> Self {
        Self::new()
    }
}

impl KeyringStore {
    /// Store с сервисом по умолчанию ([`SERVICE_NAME`], SSH-пароли).
    #[must_use]
    pub fn new() -> Self {
        Self {
            service: SERVICE_NAME,
        }
    }

    /// Store под другой сервис (тот же keychain, другое пространство записей).
    #[must_use]
    pub fn with_service(service: &'static str) -> Self {
        Self { service }
    }

    fn entry(&self, alias: &str) -> Result<keyring::Entry, PasswordError> {
        keyring::Entry::new(self.service, alias).map_err(|e| PasswordError::Backend(e.to_string()))
    }
}

impl PasswordStore for KeyringStore {
    fn set_password(&self, alias: &str, password: &str) -> Result<(), PasswordError> {
        self.entry(alias)?
            .set_password(password)
            .map_err(|e| PasswordError::Backend(e.to_string()))
    }

    fn get_password(&self, alias: &str) -> Result<String, PasswordError> {
        self.entry(alias)?.get_password().map_err(|e| match e {
            keyring::Error::NoEntry => PasswordError::NotFound,
            other => PasswordError::Backend(other.to_string()),
        })
    }

    fn delete_password(&self, alias: &str) -> Result<(), PasswordError> {
        match self.entry(alias)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(other) => Err(PasswordError::Backend(other.to_string())),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;
    use std::collections::HashMap;

    /// In-memory реализация для тестов (без нативного keychain).
    #[derive(Default)]
    struct MemoryStore {
        map: RefCell<HashMap<String, String>>,
    }

    impl PasswordStore for MemoryStore {
        fn set_password(&self, alias: &str, password: &str) -> Result<(), PasswordError> {
            self.map
                .borrow_mut()
                .insert(alias.to_string(), password.to_string());
            Ok(())
        }

        fn get_password(&self, alias: &str) -> Result<String, PasswordError> {
            self.map
                .borrow()
                .get(alias)
                .cloned()
                .ok_or(PasswordError::NotFound)
        }

        fn delete_password(&self, alias: &str) -> Result<(), PasswordError> {
            self.map.borrow_mut().remove(alias);
            Ok(())
        }
    }

    #[test]
    fn set_then_get_returns_password() {
        let store = MemoryStore::default();
        store.set_password("web", "s3cret").unwrap();
        assert_eq!(store.get_password("web").unwrap(), "s3cret");
    }

    #[test]
    fn get_missing_is_not_found() {
        let store = MemoryStore::default();
        assert_eq!(
            store.get_password("ghost").unwrap_err(),
            PasswordError::NotFound
        );
    }

    #[test]
    fn set_overwrites_existing() {
        let store = MemoryStore::default();
        store.set_password("web", "old").unwrap();
        store.set_password("web", "new").unwrap();
        assert_eq!(store.get_password("web").unwrap(), "new");
    }

    #[test]
    fn delete_removes_password() {
        let store = MemoryStore::default();
        store.set_password("web", "s3cret").unwrap();
        store.delete_password("web").unwrap();
        assert_eq!(
            store.get_password("web").unwrap_err(),
            PasswordError::NotFound
        );
    }

    #[test]
    fn delete_missing_is_ok() {
        let store = MemoryStore::default();
        assert!(store.delete_password("ghost").is_ok());
    }

    #[test]
    fn error_display_variants() {
        assert_eq!(PasswordError::NotFound.to_string(), "пароль не найден");
        assert!(PasswordError::Backend("dbus down".into())
            .to_string()
            .contains("dbus down"));
        let _: &dyn std::error::Error = &PasswordError::NotFound;
    }

    #[test]
    fn keyring_store_entry_builds_for_valid_alias() {
        // Проверяем только конструирование Entry — set/get требуют нативный
        // keychain, недоступный в headless-CI. Сериализовано через
        // KEYCHAIN_TEST_LOCK — конкурентный доступ к headless-демону из
        // разных тестовых модулей (см. commands::ssh) вызывает гонку в
        // самом D-Bus backend-е, не в тестируемом коде.
        let _guard = KEYCHAIN_TEST_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        assert!(KeyringStore::default().entry("web").is_ok());
        assert!(KeyringStore::new().entry("web").is_ok());
    }

    #[test]
    fn service_name_is_stable() {
        assert_eq!(SERVICE_NAME, "app.duoleaf.ssh");
        // Дефолт Store — SSH-сервис; with_service переключает пространство.
        assert_eq!(KeyringStore::default().service, SERVICE_NAME);
        assert_eq!(KeyringStore::new().service, SERVICE_NAME);
        assert_eq!(
            KeyringStore::with_service("app.duoleaf.tls").service,
            "app.duoleaf.tls"
        );
    }
}
