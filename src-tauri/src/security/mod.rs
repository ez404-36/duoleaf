//! Безопасность: keychain, пароли SSH.
//!
//! - `ssh_password` — хранение паролей SSH в системном keychain (Фаза 1). ✅

pub mod ssh_password;

pub use ssh_password::{KeyringStore, PasswordError, PasswordStore, SERVICE_NAME};
