//! Доменные типы записи ФС и маппинг из `russh_sftp` `FileAttributes`.
//!
//! Чистая логика (без сети) — полностью юнит-тестируется.

use russh_sftp::protocol::{FileAttributes, FileType};
use serde::{Deserialize, Serialize};

/// Тип записи файловой системы.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum FileKind {
    Directory,
    File,
    Symlink,
    Other,
}

impl From<FileType> for FileKind {
    fn from(ft: FileType) -> Self {
        match ft {
            FileType::Dir => FileKind::Directory,
            FileType::File => FileKind::File,
            FileType::Symlink => FileKind::Symlink,
            FileType::Other => FileKind::Other,
        }
    }
}

/// Точные метаданные записи ФС (нативные SFTP-атрибуты).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
    /// Имя записи (без пути).
    pub name: String,
    /// Тип записи.
    pub kind: FileKind,
    /// Размер в байтах (если известен).
    pub size: Option<u64>,
    /// uid владельца.
    pub uid: Option<u32>,
    /// gid группы.
    pub gid: Option<u32>,
    /// Права (mode-биты), напр. `0o755`.
    pub permissions: Option<u32>,
    /// Время последнего доступа (unix, секунды).
    pub atime: Option<u32>,
    /// Время последней модификации (unix, секунды).
    pub mtime: Option<u32>,
    /// Время создания (unix, секунды). SFTP-протокол (draft-02, используемый
    /// OpenSSH) не передаёт время создания — всегда `None` для remote-записей
    /// (деградация, аналогичная uid/gid на Windows-local, см. AGENTS.md).
    pub birthtime: Option<u32>,
}

impl FileEntry {
    /// Строит запись из имени и SFTP-атрибутов.
    #[must_use]
    pub fn from_attrs(name: String, attrs: &FileAttributes) -> Self {
        FileEntry {
            name,
            kind: FileKind::from(attrs.file_type()),
            size: attrs.size,
            uid: attrs.uid,
            gid: attrs.gid,
            permissions: attrs.permissions.map(|p| p & 0o7777),
            atime: attrs.atime,
            mtime: attrs.mtime,
            // Протокол SFTP не предоставляет время создания.
            birthtime: None,
        }
    }

    /// Является ли запись директорией.
    #[must_use]
    pub fn is_dir(&self) -> bool {
        self.kind == FileKind::Directory
    }

    /// Является ли запись симлинком.
    #[must_use]
    pub fn is_symlink(&self) -> bool {
        self.kind == FileKind::Symlink
    }
}

/// Служебные записи `.` и `..`, которые не должны попадать в листинг панели.
#[must_use]
pub fn is_dot_entry(name: &str) -> bool {
    name == "." || name == ".."
}

#[cfg(test)]
mod tests {
    use super::*;

    fn attrs(perm: u32, is_dir: bool) -> FileAttributes {
        let mut a = FileAttributes {
            size: Some(1024),
            uid: Some(1000),
            gid: Some(1000),
            permissions: Some(perm),
            atime: Some(100),
            mtime: Some(200),
            user: None,
            group: None,
        };
        a.set_dir(is_dir);
        a
    }

    #[test]
    fn maps_regular_file() {
        let mut a = attrs(0o644, false);
        a.set_regular(true);
        let entry = FileEntry::from_attrs("readme.txt".into(), &a);
        assert_eq!(entry.name, "readme.txt");
        assert_eq!(entry.kind, FileKind::File);
        assert_eq!(entry.size, Some(1024));
        assert_eq!(entry.uid, Some(1000));
        assert_eq!(entry.gid, Some(1000));
        assert_eq!(entry.permissions, Some(0o644));
        assert_eq!(entry.atime, Some(100));
        assert_eq!(entry.mtime, Some(200));
        assert!(!entry.is_dir());
    }

    #[test]
    fn maps_directory() {
        let entry = FileEntry::from_attrs("src".into(), &attrs(0o755, true));
        assert_eq!(entry.kind, FileKind::Directory);
        assert!(entry.is_dir());
    }

    #[test]
    fn maps_symlink() {
        let mut a = attrs(0o777, false);
        a.set_symlink(true);
        let entry = FileEntry::from_attrs("link".into(), &a);
        assert_eq!(entry.kind, FileKind::Symlink);
        assert!(entry.is_symlink());
    }

    #[test]
    fn masks_permission_bits_to_mode() {
        // Верхние биты (тип файла) не должны попадать в permissions.
        let a = attrs(0o100_644, false);
        let entry = FileEntry::from_attrs("f".into(), &a);
        assert_eq!(entry.permissions, Some(0o644));
    }

    #[test]
    fn handles_missing_attributes() {
        let a = FileAttributes::empty();
        let entry = FileEntry::from_attrs("f".into(), &a);
        assert_eq!(entry.size, None);
        assert_eq!(entry.uid, None);
        assert_eq!(entry.gid, None);
        assert_eq!(entry.permissions, None);
        assert_eq!(entry.atime, None);
        assert_eq!(entry.mtime, None);
    }

    #[test]
    fn from_attrs_always_has_no_birthtime() {
        // Протокол SFTP не передаёт время создания — деградация для всех
        // remote-записей, независимо от прочих атрибутов.
        let entry = FileEntry::from_attrs("f".into(), &attrs(0o644, false));
        assert_eq!(entry.birthtime, None);
    }

    #[test]
    fn file_kind_from_all_file_types() {
        assert_eq!(FileKind::from(FileType::Dir), FileKind::Directory);
        assert_eq!(FileKind::from(FileType::File), FileKind::File);
        assert_eq!(FileKind::from(FileType::Symlink), FileKind::Symlink);
        assert_eq!(FileKind::from(FileType::Other), FileKind::Other);
    }

    #[test]
    fn dot_entries_detected() {
        assert!(is_dot_entry("."));
        assert!(is_dot_entry(".."));
        assert!(!is_dot_entry(".config"));
        assert!(!is_dot_entry("file"));
    }

    #[test]
    fn serializes_to_camel_case_json() {
        let entry = FileEntry {
            name: "f".into(),
            kind: FileKind::File,
            size: Some(1),
            uid: None,
            gid: None,
            permissions: Some(0o644),
            atime: None,
            mtime: None,
            birthtime: None,
        };
        let json = serde_json::to_string(&entry).unwrap();
        assert!(json.contains(r#""kind":"file"#));
        assert!(json.contains(r#""birthtime":null"#));
        let back: FileEntry = serde_json::from_str(&json).unwrap();
        assert_eq!(entry, back);
    }
}
