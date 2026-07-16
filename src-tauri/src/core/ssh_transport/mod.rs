//! Нативный SSH-транспорт (Фаза 2): подключение через `russh`, верификация
//! host-key (known_hosts + TOFU), пул сессий, аутентификация.
//!
//! Разделение ответственности:
//! - [`known_hosts`] — чистая логика TOFU-политики и парсинг `known_hosts`
//!   (юнит-тестируется без сети).
//! - [`auth`] — конфигурация цепочки аутентификации (чистая структура).
//! - [`connection`] — асинхронное подключение через `russh` (интеграционные тесты).
//! - [`pool`] — пул переиспользуемых сессий.

pub mod auth;
pub mod connection;
pub mod known_hosts;
pub mod pool;

pub use auth::{AuthConfig, AuthMethodKind};
pub use connection::{
    reject_unknown_policy, trust_all_policy, ConnectionError, SshConnection, TofuPolicy,
};
pub use known_hosts::{
    HostKeyDecision, HostKeyVerifier, KnownHostsEntry, KnownHostsError,
};
pub use pool::{PoolConfig, PoolError, SessionPool};
