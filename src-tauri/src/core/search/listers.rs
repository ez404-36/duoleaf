//! Конкретные адаптеры [`DirLister`] для local- и remote-источников
//! (Фаза 5, задача 12).
//!
//! - [`LocalLister`] — обход локальной ФС (`std::fs`, не следует симлинкам).
//! - [`SftpLister`] — обход remote-дерева по SFTP (без remote exec).
//!
//! Оба переводят записи источника в общий [`ListedEntry`]. Тестируются:
//! `LocalLister` — юнитом на temp-дереве; `SftpLister` — интеграционно.

use std::path::PathBuf;

use async_trait::async_trait;

use super::{DirLister, ListedEntry};
use crate::core::local_fs::path::{local_join, posix_join};
use crate::core::sftp_native::entry::FileKind;
use crate::core::sftp_native::SftpClient;

/// Листер локальной ФС.
#[derive(Debug, Default)]
pub struct LocalLister;

#[async_trait]
impl DirLister for LocalLister {
    fn join(&self, base: &str, name: &str) -> String {
        local_join(&PathBuf::from(base), name)
            .to_string_lossy()
            .into_owned()
    }

    async fn list(&self, path: &str) -> Result<Vec<ListedEntry>, String> {
        // Листинг локальной ФС синхронный — выполняем в блокирующем контексте.
        let path = path.to_string();
        let entries = tokio::task::spawn_blocking(move || list_local(&path))
            .await
            .map_err(|e| format!("сбой задачи листинга: {e}"))??;
        Ok(entries)
    }
}

fn list_local(path: &str) -> Result<Vec<ListedEntry>, String> {
    let mut out = Vec::new();
    let read_dir = std::fs::read_dir(path).map_err(|e| e.to_string())?;
    for dir_entry in read_dir {
        let dir_entry = dir_entry.map_err(|e| e.to_string())?;
        let name = match dir_entry.file_name().into_string() {
            Ok(name) => name,
            Err(_) => continue, // не-UTF-8 имя пропускаем при поиске
        };
        // symlink_metadata: тип самого симлинка, без следования.
        let meta = dir_entry.path().symlink_metadata().map_err(|e| e.to_string())?;
        let ft = meta.file_type();
        out.push(ListedEntry {
            name,
            is_dir: ft.is_dir(),
            is_symlink: ft.is_symlink(),
        });
    }
    Ok(out)
}

/// Листер remote-дерева по SFTP.
pub struct SftpLister<'a> {
    sftp: &'a SftpClient,
}

impl<'a> SftpLister<'a> {
    /// Строит листер поверх открытой SFTP-сессии.
    #[must_use]
    pub fn new(sftp: &'a SftpClient) -> Self {
        Self { sftp }
    }
}

#[async_trait]
impl DirLister for SftpLister<'_> {
    fn join(&self, base: &str, name: &str) -> String {
        posix_join(base, name)
    }

    async fn list(&self, path: &str) -> Result<Vec<ListedEntry>, String> {
        let entries = self.sftp.list_dir(path).await.map_err(|e| e.to_string())?;
        Ok(entries
            .into_iter()
            .map(|e| ListedEntry {
                name: e.name,
                is_dir: e.kind == FileKind::Directory,
                is_symlink: e.kind == FileKind::Symlink,
            })
            .collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::path::Path;

    struct TempDir {
        path: PathBuf,
    }
    impl TempDir {
        fn new(tag: &str) -> Self {
            let path = std::env::temp_dir().join(format!(
                "duoleaf-search-{tag}-{}-{:?}",
                std::process::id(),
                std::thread::current().id()
            ));
            std::fs::create_dir_all(&path).unwrap();
            Self { path }
        }
    }
    impl Drop for TempDir {
        fn drop(&mut self) {
            std::fs::remove_dir_all(&self.path).ok();
        }
    }
    fn write_file(path: &Path, data: &[u8]) {
        let mut f = std::fs::File::create(path).unwrap();
        f.write_all(data).unwrap();
    }

    #[test]
    fn local_join_uses_native_separator() {
        let lister = LocalLister;
        let joined = lister.join("/home/user", "file.txt");
        assert!(joined.ends_with("file.txt"));
        assert!(joined.contains("user"));
    }

    #[tokio::test]
    async fn local_list_reports_files_and_dirs() {
        let td = TempDir::new("list");
        write_file(&td.path.join("a.txt"), b"x");
        std::fs::create_dir(td.path.join("sub")).unwrap();

        let lister = LocalLister;
        let mut entries = lister
            .list(&td.path.to_string_lossy())
            .await
            .unwrap();
        entries.sort_by(|a, b| a.name.cmp(&b.name));
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[0].name, "a.txt");
        assert!(!entries[0].is_dir);
        assert_eq!(entries[1].name, "sub");
        assert!(entries[1].is_dir);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn local_list_marks_symlink() {
        use std::os::unix::fs::symlink;
        let td = TempDir::new("symlink");
        let target = td.path.join("target");
        std::fs::create_dir(&target).unwrap();
        symlink(&target, td.path.join("link")).unwrap();

        let lister = LocalLister;
        let entries = lister.list(&td.path.to_string_lossy()).await.unwrap();
        let link = entries.iter().find(|e| e.name == "link").unwrap();
        assert!(link.is_symlink);
    }

    #[tokio::test]
    async fn local_list_missing_dir_errors() {
        let lister = LocalLister;
        let err = lister
            .list("/nonexistent/duoleaf/search/xyz")
            .await
            .unwrap_err();
        assert!(!err.is_empty());
    }
}
