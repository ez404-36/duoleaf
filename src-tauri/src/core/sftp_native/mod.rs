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
use russh_sftp::protocol::{FileAttributes, OpenFlags, StatusCode};
use tokio::io::AsyncReadExt;

use crate::core::disk_usage::DiskUsage;
use crate::core::fs_error::{FsErrorCode, FsErrorKind};
use crate::core::ssh_transport::SshConnection;
use crate::core::viewer::{self, ViewContent};

pub use entry::{is_dot_entry, FileEntry, FileKind};
pub use transfer::{Progress, TransferError};

/// Ошибка SFTP-операции.
#[derive(Debug)]
pub enum SftpError {
    /// Сервер вернул пакет `SSH_FXP_STATUS` с кодом ошибки протокола.
    ///
    /// Статус сохраняется структурно (а не только в тексте): по нему
    /// выводится [`FsErrorCode`] для UI — иначе «нет доступа» и «путь не
    /// найден» пришлось бы различать разбором строки от сервера (её текст
    /// произволен и зависит от реализации sshd).
    Status { code: StatusCode, message: String },
    /// Ошибка нижележащего SFTP-протокола без статус-пакета (таймаут,
    /// неожиданный пакет, локальный I/O канала).
    Protocol(String),
    /// Ошибка открытия SFTP-подсистемы поверх SSH.
    Channel(String),
}

impl fmt::Display for SftpError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            SftpError::Status { message, .. } | SftpError::Protocol(message) => {
                write!(f, "ошибка SFTP: {message}")
            }
            SftpError::Channel(msg) => write!(f, "ошибка SFTP-канала: {msg}"),
        }
    }
}

impl std::error::Error for SftpError {}

impl FsErrorKind for SftpError {
    /// Код для UI по статус-коду SFTP-протокола (RFC draft-ietf-secsh-filexfer):
    /// `SSH_FX_PERMISSION_DENIED` (3) и `SSH_FX_NO_SUCH_FILE` (2) — единственные
    /// статусы с прямым пользовательским смыслом; остальные (`Failure`,
    /// `BadMessage`, `OpUnsupported`, …) слишком общие, чтобы переводить их
    /// в отдельную категорию — уходят в `Other` с техническим текстом.
    fn fs_error_code(&self) -> FsErrorCode {
        match self {
            SftpError::Status { code, .. } => match code {
                StatusCode::PermissionDenied => FsErrorCode::PermissionDenied,
                StatusCode::NoSuchFile => FsErrorCode::NotFound,
                _ => FsErrorCode::Other,
            },
            SftpError::Protocol(_) | SftpError::Channel(_) => FsErrorCode::Other,
        }
    }
}

impl From<russh_sftp::client::error::Error> for SftpError {
    fn from(e: russh_sftp::client::error::Error) -> Self {
        match &e {
            russh_sftp::client::error::Error::Status(status) => SftpError::Status {
                code: status.status_code,
                message: e.to_string(),
            },
            _ => SftpError::Protocol(e.to_string()),
        }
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

    /// Рекурсивно удаляет директорию: файлы и симлинки — `remove_file`,
    /// поддеревья — обходом, затем `remove_dir` снизу вверх (rmdir-семантика
    /// SSH_FXP_RMDIR требует пустого каталога).
    ///
    /// `kind` из readdir перепроверяется `lstat` перед входом в подкаталог:
    /// часть серверов (например, OpenSSH `sftp-server` в readdir) отдаёт
    /// атрибуты цели симлинка, и слепая рекурсия по такому `Directory`
    /// снесла бы содержимое объекта, на который ссылается симлинк. После
    /// перепроверки симлинк удаляется как файл — цель не затрагивается.
    ///
    /// Вызывающий обязан гарантировать безопасность цели (не `/`, не домашний
    /// каталог) — см. guard в `fs_remote_delete`.
    ///
    /// # Errors
    /// [`SftpError::Protocol`] при сбое любой операции.
    pub async fn remove_dir_all(&self, path: &str) -> Result<(), SftpError> {
        // Порядок обнаружения BFS: родитель всегда раньше своих детей, поэтому
        // обратный обход удаляет детей раньше родителей, корень — последним.
        let mut dirs: Vec<String> = vec![path.to_owned()];
        let mut queue: std::collections::VecDeque<String> = std::collections::VecDeque::new();
        queue.push_back(path.to_owned());
        while let Some(dir) = queue.pop_front() {
            for entry in self.list_dir(&dir).await? {
                let child = format!("{dir}/{}", entry.name);
                if entry.is_dir() && !self.lstat(&child).await?.is_symlink() {
                    dirs.push(child.clone());
                    queue.push_back(child);
                } else {
                    self.remove_file(&child).await?;
                }
            }
        }
        for dir in dirs.into_iter().rev() {
            self.remove_dir(&dir).await?;
        }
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

    /// Читает remote-файл для просмотрщика F3 с лимитом размера и
    /// классификацией содержимого (аналог `viewer::view_local`).
    ///
    /// Файл больше лимита не скачивается целиком: сначала `stat`, и при
    /// известном размере свыше `limit` возвращается
    /// [`ViewContent::TooLarge`] без чтения. Само чтение дополнительно
    /// ограничено `limit + 1` байтами — это ловит гонку «файл вырос между
    /// stat и open» и серверы, не отдающие размер в stat.
    ///
    /// # Errors
    /// [`SftpError::Protocol`] при сбое stat/чтения или при попытке
    /// просмотра директории.
    pub async fn view_file(&self, path: &str, limit: u64) -> Result<ViewContent, SftpError> {
        let entry = self.stat(path).await?;
        if entry.is_dir() {
            return Err(SftpError::Protocol(
                "просмотр директории не поддерживается".into(),
            ));
        }
        if let Some(size) = entry.size {
            if size > limit {
                return Ok(ViewContent::TooLarge { size, limit });
            }
        }
        let file = self.open_for_read(path).await?;
        let mut bytes = Vec::new();
        file.take(limit.saturating_add(1))
            .read_to_end(&mut bytes)
            .await
            .map_err(|e| SftpError::Protocol(format!("ошибка чтения файла: {e}")))?;
        let read = bytes.len() as u64;
        if read > limit {
            return Ok(ViewContent::TooLarge { size: read, limit });
        }
        let name = basename(path);
        Ok(viewer::classify(&name, &bytes, read, limit))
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
        assert!(SftpError::Channel("y".into()).to_string().contains("канал"));
        assert!(SftpError::Status {
            code: StatusCode::Failure,
            message: "z".into(),
        }
        .to_string()
        .contains('z'));
        let _: &dyn std::error::Error = &SftpError::Protocol("x".into());
    }

    /// Строит клиентскую ошибку `russh-sftp` из статус-пакета сервера.
    fn status_error(code: StatusCode) -> russh_sftp::client::error::Error {
        russh_sftp::protocol::Status {
            id: 1,
            status_code: code,
            error_message: "server text".into(),
            language_tag: "en".into(),
        }
        .into()
    }

    #[test]
    fn status_packet_keeps_protocol_code() {
        let err: SftpError = status_error(StatusCode::PermissionDenied).into();
        match err {
            SftpError::Status { code, ref message } => {
                assert_eq!(code, StatusCode::PermissionDenied);
                assert!(message.contains("server text"), "текст сервера сохраняется");
            }
            other => panic!("ожидался Status-вариант, получен {other:?}"),
        }
    }

    #[test]
    fn permission_denied_status_maps_to_code() {
        let err: SftpError = status_error(StatusCode::PermissionDenied).into();
        assert_eq!(err.fs_error_code(), FsErrorCode::PermissionDenied);
    }

    #[test]
    fn no_such_file_status_maps_to_not_found() {
        let err: SftpError = status_error(StatusCode::NoSuchFile).into();
        assert_eq!(err.fs_error_code(), FsErrorCode::NotFound);
    }

    #[test]
    fn generic_statuses_map_to_other() {
        for code in [
            StatusCode::Failure,
            StatusCode::BadMessage,
            StatusCode::OpUnsupported,
            StatusCode::ConnectionLost,
        ] {
            let err: SftpError = status_error(code).into();
            assert_eq!(err.fs_error_code(), FsErrorCode::Other, "{code:?}");
        }
    }

    #[test]
    fn non_status_errors_map_to_other() {
        let err: SftpError = russh_sftp::client::error::Error::Timeout.into();
        assert!(matches!(err, SftpError::Protocol(_)));
        assert_eq!(err.fs_error_code(), FsErrorCode::Other);
        assert_eq!(
            SftpError::Channel("нет канала".into()).fs_error_code(),
            FsErrorCode::Other
        );
    }
}
