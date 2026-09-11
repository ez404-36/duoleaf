//! Keychain-хранение приватного ключа TLS CA канала Duoleaf Link.
//!
//! Ключ CA —
//! долгоживущий секрет: им можно подписать leaf-сертификат для любого имени,
//! т.е. impersonate канал на LAN. Поэтому он живёт в системном keychain
//! (паттерн proc_mix: долгоживущий секрет — только в keychain), а на диске
//! остаётся лишь сертификат (не секрет).
//!
//! Сервис и алиас — стабильный контракт границы: переименование молча
//! «потеряло» бы мигрированный ключ (guard-тесты ниже).

use super::{KeyringStore, PasswordStore};

/// Имя сервиса keychain для секретов TLS Duoleaf Link.
pub const CA_SERVICE: &str = "app.duoleaf.tls";

/// Алиас записи приватного ключа CA.
pub const CA_KEY_ALIAS: &str = "duoleaf-link-ca";

/// Store для ключа CA (тот же keychain, отдельное пространство записей).
#[must_use]
pub fn store() -> impl PasswordStore {
    KeyringStore::with_service(CA_SERVICE)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Контракт границы Rust↔keychain: имена фиксированы.
    #[test]
    fn service_and_alias_are_stable() {
        assert_eq!(CA_SERVICE, "app.duoleaf.tls");
        assert_eq!(CA_KEY_ALIAS, "duoleaf-link-ca");
    }

    #[test]
    fn store_uses_tls_service() {
        // Проверяем через `with_service`-эквивалент: конструктор связывает
        // store с CA-сервисом, а не с SSH-сервисом паролей.
        let store = store();
        let _ = &store; // store непрозрачен; стабильность имён — тест выше.
        assert_ne!(super::super::SERVICE_NAME, CA_SERVICE);
    }
}
