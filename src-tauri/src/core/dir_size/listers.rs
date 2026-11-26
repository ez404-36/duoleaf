//! Конкретные адаптеры [`DirSizeLister`] для local- и remote-источников —
//! обёртки поверх уже существующего листинга (`local_fs::list_dir`/
//! `SftpClient::list_dir`), который уже возвращает [`FileEntry::size`].
//!
//! Аналогичны `core::search::listers`, но возвращают полные [`FileEntry`]
//! (не облегчённый `ListedEntry`), т.к. подсчёту размера нужен именно размер
//! файла, а не только имя/тип.

use std::path::PathBuf;

use async_trait::async_trait;

use super::DirSizeLister;
use crate::core::local_fs::path::{local_join, posix_join};
use crate::core::sftp_native::entry::FileEntry;
use crate::core::sftp_native::SftpClient;

/// Листер локальной ФС для подсчёта размера директории.
#[derive(Debug, Default)]
pub struct LocalDirSizeLister;

#[async_trait]
impl DirSizeLister for LocalDirSizeLister {
    fn join(&self, base: &str, name: &str) -> String {
        local_join(&PathBuf::from(base), name)
            .to_string_lossy()
            .into_owned()
    }

    async fn list(&self, path: &str) -> Result<Vec<FileEntry>, String> {
        // Листинг локальной ФС синхронный — выполняем в блокирующем контексте
        // (как в `search::listers::LocalLister`).
        let path = path.to_string();
        tokio::task::spawn_blocking(move || {
            crate::core::local_fs::list_dir(&PathBuf::from(path)).map_err(|e| e.to_string())
        })
        .await
        .map_err(|e| format!("сбой задачи листинга: {e}"))?
    }
}

/// Листер remote-дерева по SFTP для подсчёта размера директории.
pub struct SftpDirSizeLister<'a> {
    sftp: &'a SftpClient,
}

impl<'a> SftpDirSizeLister<'a> {
    /// Строит листер поверх открытой SFTP-сессии.
    #[must_use]
    pub fn new(sftp: &'a SftpClient) -> Self {
        Self { sftp }
    }
}

#[async_trait]
impl DirSizeLister for SftpDirSizeLister<'_> {
    fn join(&self, base: &str, name: &str) -> String {
        posix_join(base, name)
    }

    async fn list(&self, path: &str) -> Result<Vec<FileEntry>, String> {
        self.sftp.list_dir(path).await.map_err(|e| e.to_string())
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
                "duoleaf-dirsize-{tag}-{}-{:?}",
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
        let lister = LocalDirSizeLister;
        let joined = lister.join("/home/user", "file.txt");
        assert!(joined.ends_with("file.txt"));
        assert!(joined.contains("user"));
    }

    #[tokio::test]
    async fn local_list_reports_files_with_size() {
        let td = TempDir::new("list");
        write_file(&td.path.join("a.txt"), b"hello");
        std::fs::create_dir(td.path.join("sub")).unwrap();

        let lister = LocalDirSizeLister;
        let mut entries = lister.list(&td.path.to_string_lossy()).await.unwrap();
        entries.sort_by(|a, b| a.name.cmp(&b.name));
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[0].name, "a.txt");
        assert_eq!(entries[0].size, Some(5));
        assert!(entries[1].is_dir());
    }

    #[tokio::test]
    async fn local_list_missing_dir_errors() {
        let lister = LocalDirSizeLister;
        let err = lister
            .list("/nonexistent/duoleaf/dirsize/xyz")
            .await
            .unwrap_err();
        assert!(!err.is_empty());
    }
}
