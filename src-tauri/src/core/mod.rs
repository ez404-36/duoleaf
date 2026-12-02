//! Ядро: транспорт, SFTP, файловые операции, поиск, архивы.
//!
//! Наполняется по фазам:
//! - `ssh` — SSH-инвентарь, парсер `~/.ssh/config` (Фаза 1). ✅
//! - `validation` — валидаторы путей (эталон из ProcMix), для Фаз 4–5. ✅
//! - `ssh_transport` — нативный `russh`, пул сессий, TOFU (Фаза 2).
//! - `sftp_native` — SFTP-операции поверх `russh-sftp` (Фаза 2).
//! - `local_fs` — локальные файловые операции и права (Фаза 3).
//! - `fs_error` — коды ошибок ФС и структурированная ошибка команды.
//! - `archive` — zip/tar (Фаза 5).

pub mod archive;
pub mod attrs;
pub mod applications;
pub mod dir_size;
pub mod disk_usage;
pub mod duoleaf_link;
pub mod fileops;
pub mod fs_error;
pub mod local_fs;
pub mod mtp;
pub mod search;
pub mod sftp_native;
pub mod ssh;
pub mod ssh_transport;
pub mod transport_manager;
pub mod validation;
pub mod viewer;
