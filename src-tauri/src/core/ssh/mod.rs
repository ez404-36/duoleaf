//! SSH-инвентарь: парсер `~/.ssh/config`, модель хостов, редактирование,
//! reachability-check.
//!
//! Только управление инвентарём — транспорт (нативный `russh`) реализуется в Фазе 2
//! и от этого модуля не зависит.

use std::path::PathBuf;

pub mod config;
pub mod edit;
pub mod inventory;
pub mod reachability;
pub mod service;

pub use config::{SshConfigDocument, SshConfigError};
pub use edit::{HostDraft, HostEditError};
pub use inventory::{resolve_path, SshHost};
pub use reachability::{check_reachability, Reachability};
pub use service::{InventoryError, InventoryService};

/// Путь к пользовательскому `~/.ssh/config`, если удаётся определить домашнюю
/// директорию.
#[must_use]
pub fn default_config_path() -> Option<PathBuf> {
    dirs::home_dir().map(|home| home.join(".ssh").join("config"))
}
