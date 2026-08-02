//! Хранилища: метаданные хостов, закладки, история посещённых директорий.
//!
//! - `ssh_host_meta` — метаданные SSH-хостов, JSON-файл (Фаза 1). ✅
//! - `bookmarks` — закладки путей, JSON-файл (Фаза 5). ✅
//!   (План упоминал SQLite, но для небольшого списка это избыточно — проект
//!   избегает лишних зависимостей; используется тот же JSON-паттерн.)
//! - `history` — история посещённых директорий (Directory Hotlist), JSON-файл,
//!   тот же паттерн, что `bookmarks`.

pub mod bookmarks;
pub mod history;
pub mod recent_files;
pub mod ssh_host_meta;

pub use bookmarks::{Bookmark, BookmarkError, BookmarkStore, BookmarkTarget};
pub use history::{HistoryEntry, HistoryError, HistoryStore, HistoryTarget};
pub use recent_files::{
    RecentFileAction, RecentFileEntry, RecentFileError, RecentFileStore, RecentFileTarget,
};
pub use ssh_host_meta::{AuthMethod, HostMeta, HostMetaStore, MetaError};
