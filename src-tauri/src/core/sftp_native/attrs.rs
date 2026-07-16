//! Изменение атрибутов remote-файлов через SFTP setstat (Фаза 3, задача 7).
//!
//! Строит частичный [`FileAttributes`] из [`AttrChange`] (только заданные поля)
//! и применяет через `set_metadata`. `chown` на remote часто требует root —
//! ошибка `Permission denied` ожидаема (см. AGENTS.md), пробрасывается как
//! [`SftpError`] и показывается на UI как предупреждение.

use russh_sftp::protocol::FileAttributes;

use crate::core::attrs::AttrChange;

use super::{SftpClient, SftpError};

/// Преобразует [`AttrChange`] в частичный [`FileAttributes`] для setstat.
///
/// Только заданные поля попадают в атрибуты; остальные остаются `None`, и SFTP
/// не выставляет соответствующие флаги (сервер их не трогает).
#[must_use]
pub fn change_to_attributes(change: &AttrChange) -> FileAttributes {
    FileAttributes {
        size: None,
        uid: change.uid,
        user: None,
        gid: change.gid,
        group: None,
        permissions: change.mode.map(|m| m & 0o7777),
        atime: change.atime,
        mtime: change.mtime,
    }
}

impl SftpClient {
    /// Применяет изменение атрибутов к remote-пути через setstat.
    ///
    /// Пустой [`AttrChange`] — no-op (успех без сетевого запроса).
    ///
    /// # Errors
    /// [`SftpError::Protocol`] при сбое (в т.ч. ожидаемый `Permission denied`
    /// для `chown` без root).
    pub async fn set_attributes(&self, path: &str, change: &AttrChange) -> Result<(), SftpError> {
        if change.is_empty() {
            return Ok(());
        }
        let attrs = change_to_attributes(change);
        self.session().set_metadata(path, attrs).await?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_mode_only() {
        let change = AttrChange {
            mode: Some(0o755),
            ..AttrChange::default()
        };
        let attrs = change_to_attributes(&change);
        assert_eq!(attrs.permissions, Some(0o755));
        assert_eq!(attrs.uid, None);
        assert_eq!(attrs.gid, None);
        assert_eq!(attrs.atime, None);
        assert_eq!(attrs.mtime, None);
    }

    #[test]
    fn masks_mode_high_bits() {
        let change = AttrChange {
            mode: Some(0o100_644),
            ..AttrChange::default()
        };
        assert_eq!(change_to_attributes(&change).permissions, Some(0o644));
    }

    #[test]
    fn maps_ownership_and_times() {
        let change = AttrChange {
            uid: Some(1000),
            gid: Some(1000),
            atime: Some(111),
            mtime: Some(222),
            mode: None,
        };
        let attrs = change_to_attributes(&change);
        assert_eq!(attrs.uid, Some(1000));
        assert_eq!(attrs.gid, Some(1000));
        assert_eq!(attrs.atime, Some(111));
        assert_eq!(attrs.mtime, Some(222));
        assert_eq!(attrs.permissions, None);
    }

    #[test]
    fn empty_change_produces_empty_attributes() {
        let attrs = change_to_attributes(&AttrChange::default());
        assert_eq!(attrs.permissions, None);
        assert_eq!(attrs.uid, None);
        assert_eq!(attrs.gid, None);
        assert_eq!(attrs.atime, None);
        assert_eq!(attrs.mtime, None);
        assert_eq!(attrs.size, None);
    }
}
