//! Нативные SFTP-операции поверх `russh-sftp` (Фаза 2, задача 5).
//!
//! Только SFTP, без remote exec. Операции возвращают точные метаданные
//! ([`FileEntry`]). Сетевые операции покрываются интеграционными тестами
//! против реального `sshd`; маппинг атрибутов — юнитами в [`entry`].

pub mod attrs;
pub mod entry;
pub mod transfer;

use std::fmt;

use russh_sftp::client::SftpSession;
use russh_sftp::protocol::{FileAttributes, OpenFlags};

use crate::core::disk_usage::DiskUsage;
use crate::core::ssh_transport::SshConnection;

pub use entry::{is_dot_entry, FileEntry, FileKind};
pub use transfer::{Progress, TransferError};

/// Ошибка SFTP-операции.
#[derive(Debug)]
pub enum SftpError {
    /// Ошибка нижележащего SFTP-протокола.
    Protocol(String),
    /// Ошибка открытия SFTP-подсистемы поверх SSH.
    Channel(String),
}

impl fmt::Display for SftpError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            SftpError::Protocol(msg) => write!(f, "ошибка SFTP: {msg}"),
            SftpError::Channel(msg) => write!(f, "ошибка SFTP-канала: {msg}"),
        }
    }
}

impl std::error::Error for SftpError {}

impl From<russh_sftp::client::error::Error> for SftpError {
    fn from(e: russh_sftp::client::error::Error) -> Self {
        SftpError::Protocol(e.to_string())
    }
}

/// SFTP-клиент поверх живой [`SshConnection`].
pub struct SftpClient {
    session: SftpSession,
}

impl fmt::Debug for SftpClient {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("SftpClient").finish_non_exhaustive()
    }
}

impl SftpClient {
    /// Открывает SFTP-подсистему поверх соединения.
    ///
    /// # Errors
    /// [`SftpError::Channel`] при сбое открытия канала/подсистемы,
    /// [`SftpError::Protocol`] при сбое инициализации SFTP.
    pub async fn open(connection: &SshConnection) -> Result<Self, SftpError> {
        let channel = connection
            .open_sftp_channel()
            .await
            .map_err(|e| SftpError::Channel(e.to_string()))?;
        let session = SftpSession::new(channel.into_stream()).await?;
        Ok(Self { session })
    }

    /// Прямой доступ к SFTP-сессии (для передачи файлов в `transfer`).
    pub(crate) fn session(&self) -> &SftpSession {
        &self.session
    }

    /// Листинг директории с точными атрибутами. Записи `.`/`..` исключаются.
    ///
    /// # Errors
    /// [`SftpError::Protocol`] при сбое чтения директории.
    pub async fn list_dir(&self, path: &str) -> Result<Vec<FileEntry>, SftpError> {
        let read_dir = self.session.read_dir(path).await?;
        let mut entries = Vec::new();
        for dir_entry in read_dir {
            let name = dir_entry.file_name();
            if is_dot_entry(&name) {
                continue;
            }
            entries.push(FileEntry::from_attrs(name, &dir_entry.metadata()));
        }
        Ok(entries)
    }

    /// Считает количество непосредственных дочерних записей директории по
    /// SFTP (`.`/`..` не считаются). Ленивая точечная операция для колонки
    /// «Размер» директории в UI — **не** вызывается при обычном листинге
    /// (иначе N+1 SFTP round-trip на каждую видимую директорию, см. AGENTS.md).
    ///
    /// # Errors
    /// [`SftpError::Protocol`] при сбое чтения директории.
    pub async fn count_entries(&self, path: &str) -> Result<u64, SftpError> {
        let read_dir = self.session.read_dir(path).await?;
        let mut count = 0u64;
        for dir_entry in read_dir {
            if is_dot_entry(&dir_entry.file_name()) {
                continue;
            }
            count += 1;
        }
        Ok(count)
    }

    /// Свободное/общее место на файловой системе сервера, содержащей `path`,
    /// через расширение `statvfs@openssh.com` (`SSH_FXP_EXTENDED`).
    ///
    /// Возвращает `Ok(None)`, если сервер **не** объявил поддержку расширения
    /// (`russh-sftp` сам проверяет `features.statvfs` в `fs_info`) — тогда
    /// показатель в UI просто деградирует, а не ошибка. `Ok(Some(..))` —
    /// когда статистика получена. `Err` — реальный сбой запроса.
    ///
    /// # Errors
    /// [`SftpError::Protocol`] при сбое SFTP-запроса статистики.
    pub async fn disk_usage(&self, path: &str) -> Result<Option<DiskUsage>, SftpError> {
        let info = self.session.fs_info(path).await?;
        Ok(info.map(|stat| {
            DiskUsage::from_statvfs_parts(stat.fragment_size, stat.blocks, stat.blocks_avail)
        }))
    }

    /// Метаданные файла/директории (follow symlinks).
    ///
    /// # Errors
    /// [`SftpError::Protocol`] при сбое.
    pub async fn stat(&self, path: &str) -> Result<FileEntry, SftpError> {
        let attrs = self.session.metadata(path).await?;
        Ok(FileEntry::from_attrs(basename(path), &attrs))
    }

    /// Метаданные симлинка без следования по нему (`lstat`).
    ///
    /// # Errors
    /// [`SftpError::Protocol`] при сбое.
    pub async fn lstat(&self, path: &str) -> Result<FileEntry, SftpError> {
        let attrs = self.session.symlink_metadata(path).await?;
        Ok(FileEntry::from_attrs(basename(path), &attrs))
    }

    /// Создаёт директорию.
    ///
    /// # Errors
    /// [`SftpError::Protocol`] при сбое.
    pub async fn mkdir(&self, path: &str) -> Result<(), SftpError> {
        self.session.create_dir(path).await?;
        Ok(())
    }

    /// Переименовывает/перемещает запись.
    ///
    /// # Errors
    /// [`SftpError::Protocol`] при сбое.
    pub async fn rename(&self, from: &str, to: &str) -> Result<(), SftpError> {
        self.session.rename(from, to).await?;
        Ok(())
    }

    /// Удаляет файл.
    ///
    /// # Errors
    /// [`SftpError::Protocol`] при сбое.
    pub async fn remove_file(&self, path: &str) -> Result<(), SftpError> {
        self.session.remove_file(path).await?;
        Ok(())
    }

    /// Удаляет (пустую) директорию.
    ///
    /// # Errors
    /// [`SftpError::Protocol`] при сбое.
    pub async fn remove_dir(&self, path: &str) -> Result<(), SftpError> {
        self.session.remove_dir(path).await?;
        Ok(())
    }

    /// Читает цель симлинка.
    ///
    /// # Errors
    /// [`SftpError::Protocol`] при сбое.
    pub async fn read_link(&self, path: &str) -> Result<String, SftpError> {
        Ok(self.session.read_link(path).await?)
    }

    /// Создаёт симлинк `link_path` → `target`.
    ///
    /// # Errors
    /// [`SftpError::Protocol`] при сбое.
    pub async fn symlink(&self, target: &str, link_path: &str) -> Result<(), SftpError> {
        // OpenSSH-серверы исторически меняют местами аргументы SSH_FXP_SYMLINK
        // (linkpath/targetpath) относительно черновика протокола. Чтобы создать
        // `link_path -> target` на OpenSSH, аргументы передаются «наоборот».
        // См. OpenSSH PROTOCOL, раздел про symlink.
        self.session.symlink(target, link_path).await?;
        Ok(())
    }

    /// Приводит путь к каноническому виду (раскрытие `.`/`..`/симлинков).
    ///
    /// # Errors
    /// [`SftpError::Protocol`] при сбое.
    pub async fn canonicalize(&self, path: &str) -> Result<String, SftpError> {
        Ok(self.session.canonicalize(path).await?)
    }

    /// Открывает файл на запись с усечением, задавая права (для upload).
    ///
    /// # Errors
    /// [`SftpError::Protocol`] при сбое.
    pub(crate) async fn create_for_write(
        &self,
        path: &str,
        permissions: Option<u32>,
    ) -> Result<russh_sftp::client::fs::File, SftpError> {
        let attrs = FileAttributes {
            permissions,
            ..FileAttributes::default()
        };
        let file = self
            .session
            .open_with_flags_and_attributes(
                path,
                OpenFlags::CREATE | OpenFlags::WRITE | OpenFlags::TRUNCATE,
                attrs,
            )
            .await?;
        Ok(file)
    }

    /// Открывает файл на чтение (для download).
    ///
    /// # Errors
    /// [`SftpError::Protocol`] при сбое.
    pub(crate) async fn open_for_read(
        &self,
        path: &str,
    ) -> Result<russh_sftp::client::fs::File, SftpError> {
        Ok(self.session().open(path).await?)
    }
}

/// Возвращает последний компонент SFTP-пути (basename). Разделитель — всегда `/`.
fn basename(path: &str) -> String {
    let trimmed = path.trim_end_matches('/');
    match trimmed.rsplit_once('/') {
        Some((_, name)) if !name.is_empty() => name.to_string(),
        _ => trimmed.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn basename_extracts_last_component() {
        assert_eq!(basename("/home/user/file.txt"), "file.txt");
        assert_eq!(basename("/home/user/"), "user");
        assert_eq!(basename("/"), "");
        assert_eq!(basename("file"), "file");
        assert_eq!(basename("/single"), "single");
    }

    #[test]
    fn error_display_covers_variants() {
        assert!(SftpError::Protocol("x".into()).to_string().contains("SFTP"));
        assert!(SftpError::Channel("y".into())
            .to_string()
            .contains("канал"));
        let _: &dyn std::error::Error = &SftpError::Protocol("x".into());
    }
}
