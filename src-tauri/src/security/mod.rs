//! Безопасность: keychain, пароли SSH, ключ TLS CA.
//!
//! - `ssh_password` — хранение паролей SSH в системном keychain (Фаза 1). ✅
//! - `tls_ca` — ключ TLS CA канала Duoleaf Link в keychain. ✅

pub mod ssh_password;
pub mod tls_ca;

pub use ssh_password::{KeyringStore, PasswordError, PasswordStore, SERVICE_NAME};
