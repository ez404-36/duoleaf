//! Оркестрация файловых операций между панелями (Фаза 4, задача 10).
//!
//! Поддерживает 4 направления копирования:
//! - local ↔ local (через `tokio::fs`),
//! - local → remote и remote → local (upload/download),
//! - remote ↔ remote — транзитом через локальную машину БЕЗ записи на диск
//!   (стриминг read-remote → write-remote напрямую).
//!
//! Move = copy + удаление источника. Прогресс и отмена — как в `transfer`.

use std::fmt;
use std::path::{Path, PathBuf};

use tokio::io::AsyncWriteExt;
use tokio_util::sync::CancellationToken;

use crate::core::fs_error::{FsErrorCode, FsErrorKind};
use crate::core::local_fs;
use crate::core::sftp_native::transfer::{self, Progress, TransferError};
use crate::core::sftp_native::{SftpClient, SftpError};

/// Ошибка файловой операции.
#[derive(Debug)]
pub enum FileOpError {
    /// Ошибка передачи (SFTP/локальная/отмена).
    Transfer(TransferError),
    /// Ошибка локальной ФС.
    Local(local_fs::LocalFsError),
    /// Ошибка SFTP.
    Sftp(SftpError),
    /// Ошибка ввода-вывода.
    Io(std::io::Error),
    /// Ошибка перемещения в системную корзину/trash.
    Trash(trash::Error),
    /// Операция отклонена защитой приложения (корневая/домашняя директория) —
    /// не отказ ОС в правах: сообщение объясняет причину и показывается как
    /// есть, поэтому вариант отделён от [`FileOpError::Io`].
    Guarded(String),
}

impl fmt::Display for FileOpError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            FileOpError::Transfer(e) => write!(f, "{e}"),
            FileOpError::Local(e) => write!(f, "{e}"),
            FileOpError::Sftp(e) => write!(f, "{e}"),
            FileOpError::Io(e) => write!(f, "ошибка ввода-вывода: {e}"),
            FileOpError::Trash(e) => write!(f, "ошибка корзины: {e}"),
            FileOpError::Guarded(msg) => write!(f, "{msg}"),
        }
    }
}

impl std::error::Error for FileOpError {}

impl FsErrorKind for FileOpError {
    /// Код для UI: делегирует вложенной ошибке. Корзина и защита приложения
    /// своей категории не имеют — их текст и есть сообщение (`Other`).
    fn fs_error_code(&self) -> FsErrorCode {
        match self {
            FileOpError::Transfer(e) => e.fs_error_code(),
            FileOpError::Local(e) => e.fs_error_code(),
            FileOpError::Sftp(e) => e.fs_error_code(),
            FileOpError::Io(e) => FsErrorCode::from_io(e),
            FileOpError::Trash(_) | FileOpError::Guarded(_) => FsErrorCode::Other,
        }
    }
}

impl From<TransferError> for FileOpError {
    fn from(e: TransferError) -> Self {
        FileOpError::Transfer(e)
    }
}
impl From<local_fs::LocalFsError> for FileOpError {
    fn from(e: local_fs::LocalFsError) -> Self {
        FileOpError::Local(e)
    }
}
impl From<SftpError> for FileOpError {
    fn from(e: SftpError) -> Self {
        FileOpError::Sftp(e)
    }
}
impl From<std::io::Error> for FileOpError {
    fn from(e: std::io::Error) -> Self {
        FileOpError::Io(e)
    }
}
impl From<trash::Error> for FileOpError {
    fn from(e: trash::Error) -> Self {
        FileOpError::Trash(e)
    }
}

/// Копирует локальный файл в локальный с прогрессом и отменой.
///
/// # Errors
/// [`FileOpError`] при сбое/отмене.
pub async fn copy_local_to_local(
    from: &Path,
    to: &Path,
    cancel: &CancellationToken,
    on_progress: impl FnMut(Progress),
) -> Result<u64, FileOpError> {
    let mut src = tokio::fs::File::open(from).await?;
    let total = src.metadata().await.ok().map(|m| m.len());
    let mut dst = tokio::fs::File::create(to).await?;
    let n = transfer::stream_copy(
        &mut src,
        &mut dst,
        total,
        transfer::DEFAULT_CHUNK_SIZE,
        cancel,
        on_progress,
    )
    .await?;
    Ok(n)
}

/// Копирует remote-файл в remote (на той же сессии) транзитом через локальную
/// машину без записи на диск: read-remote → write-remote напрямую.
///
/// # Errors
/// [`FileOpError`] при сбое/отмене.
pub async fn copy_remote_to_remote(
    src_sftp: &SftpClient,
    src_path: &str,
    dst_sftp: &SftpClient,
    dst_path: &str,
    permissions: Option<u32>,
    cancel: &CancellationToken,
    on_progress: impl FnMut(Progress),
) -> Result<u64, FileOpError> {
    let mut src = src_sftp.open_for_read(src_path).await?;
    let total = src.metadata().await.ok().and_then(|m| m.size);
    let mut dst = dst_sftp.create_for_write(dst_path, permissions).await?;
    let n = transfer::stream_copy(
        &mut src,
        &mut dst,
        total,
        transfer::DEFAULT_CHUNK_SIZE,
        cancel,
        on_progress,
    )
    .await?;
    Ok(n)
}

/// Загружает локальный файл на remote (local → remote).
///
/// # Errors
/// [`FileOpError`] при сбое/отмене.
pub async fn copy_local_to_remote(
    sftp: &SftpClient,
    local: &Path,
    remote: &str,
    permissions: Option<u32>,
    cancel: &CancellationToken,
    on_progress: impl FnMut(Progress),
) -> Result<u64, FileOpError> {
    Ok(transfer::upload(sftp, local, remote, permissions, cancel, on_progress).await?)
}

/// Скачивает remote-файл в локальную ФС (remote → local).
///
/// # Errors
/// [`FileOpError`] при сбое/отмене.
pub async fn copy_remote_to_local(
    sftp: &SftpClient,
    remote: &str,
    local: &Path,
    cancel: &CancellationToken,
    on_progress: impl FnMut(Progress),
) -> Result<u64, FileOpError> {
    Ok(transfer::download(sftp, remote, local, cancel, on_progress).await?)
}

/// Читает remote-файл в память чанками с отменой и прогрессом.
///
/// Используется как транспортный буфер для MTP↔remote: диск не задействуется.
/// Ожидаемый компромисс — размер файла ограничен доступной памятью; полноценное
/// окно `MtpDeviceOps` подключается на следующей итерации без смены контракт
/// команд.
///
/// # Errors
/// [`FileOpError`] при сбое SFTP или отмене.
pub async fn read_remote_to_bytes(
    sftp: &SftpClient,
    remote: &str,
    cancel: &CancellationToken,
    on_progress: impl FnMut(Progress),
) -> Result<Vec<u8>, FileOpError> {
    let mut src = sftp.open_for_read(remote).await?;
    let total = src.metadata().await.ok().and_then(|metadata| metadata.size);
    let mut bytes = Vec::new();
    transfer::stream_copy(
        &mut src,
        &mut bytes,
        total,
        transfer::DEFAULT_CHUNK_SIZE,
        cancel,
        on_progress,
    )
    .await?;
    Ok(bytes)
}

/// Записывает байты в remote-файл чанками с отменой и прогрессом.
///
/// # Errors
/// [`FileOpError`] при сбое SFTP или отмене.
pub async fn write_remote_from_bytes(
    sftp: &SftpClient,
    remote: &str,
    bytes: &[u8],
    permissions: Option<u32>,
    cancel: &CancellationToken,
    on_progress: impl FnMut(Progress),
) -> Result<u64, FileOpError> {
    let mut reader = bytes;
    let mut dst = sftp.create_for_write(remote, permissions).await?;
    let n = transfer::stream_copy(
        &mut reader,
        &mut dst,
        Some(bytes.len() as u64),
        transfer::DEFAULT_CHUNK_SIZE,
        cancel,
        on_progress,
    )
    .await?;
    dst.shutdown().await?;
    Ok(n)
}

/// Перемещает локальный файл. Быстрый путь — `rename` (в пределах ФС), иначе
/// copy + удаление источника.
///
/// # Errors
/// [`FileOpError`] при сбое/отмене.
pub async fn move_local_to_local(
    from: &Path,
    to: &Path,
    cancel: &CancellationToken,
    on_progress: impl FnMut(Progress),
) -> Result<(), FileOpError> {
    // Пытаемся быстрый rename (та же файловая система).
    if tokio::fs::rename(from, to).await.is_ok() {
        return Ok(());
    }
    // Fallback: копирование + удаление.
    copy_local_to_local(from, to, cancel, on_progress).await?;
    tokio::fs::remove_file(from).await?;
    Ok(())
}

/// Удаляет локальную запись, но только если цель не является корневой/домашней
/// (защита `is_root_or_home_delete_target`).
///
/// # Errors
/// [`FileOpError::Local`] при сбое; [`FileOpError::Guarded`] при защищённой цели.
pub fn delete_local_guarded(path: &Path, home: Option<&Path>) -> Result<(), FileOpError> {
    let path_str = path.to_string_lossy();
    let home_str = home
        .map(|h| h.to_string_lossy().into_owned())
        .unwrap_or_default();
    if crate::core::validation::is_root_or_home_delete_target(&path_str, &home_str) {
        return Err(FileOpError::Guarded(
            "удаление корневой/домашней директории запрещено".into(),
        ));
    }
    local_fs::remove(path)?;
    Ok(())
}

/// Перемещает локальную запись в системную корзину (Trash/Recycle Bin), но
/// только если цель не является корневой/домашней (та же защита, что и у
/// [`delete_local_guarded`]).
///
/// Поддерживается на Windows, macOS и freedesktop-совместимых окружениях
/// Linux (GNOME/KDE/XFCE и т.п.) через крейт `trash`. На неподдерживаемых
/// Linux-окружениях (нет freedesktop trash) вызывающий получит
/// [`FileOpError::Trash`] — UI должен показать это как предупреждение и
/// предложить безвозвратное удаление, а не падать.
///
/// # Errors
/// [`FileOpError::Guarded`] при защищённой цели; [`FileOpError::Trash`] при
/// сбое перемещения в корзину.
pub fn trash_local_guarded(path: &Path, home: Option<&Path>) -> Result<(), FileOpError> {
    let path_str = path.to_string_lossy();
    let home_str = home
        .map(|h| h.to_string_lossy().into_owned())
        .unwrap_or_default();
    if crate::core::validation::is_root_or_home_delete_target(&path_str, &home_str) {
        return Err(FileOpError::Guarded(
            "перемещение в корзину корневой/домашней директории запрещено".into(),
        ));
    }
    trash::delete(path)?;
    Ok(())
}

/// Тип конечной точки операции для UI/команд (local/remote).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Endpoint {
    /// Локальный путь.
    Local(PathBuf),
    /// Remote-путь по alias.
    Remote { alias: String, path: String },
}

impl Endpoint {
    /// Является ли конечная точка remote.
    #[must_use]
    pub fn is_remote(&self) -> bool {
        matches!(self, Endpoint::Remote { .. })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    struct TempDir {
        path: PathBuf,
    }
    impl TempDir {
        fn new(tag: &str) -> Self {
            let path = std::env::temp_dir().join(format!(
                "duoleaf-fileops-{tag}-{}-{:?}",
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

    #[tokio::test]
    async fn local_to_local_copy_duplicates_bytes() {
        let td = TempDir::new("l2l");
        let from = td.path.join("src");
        let to = td.path.join("dst");
        let payload = vec![3u8; 50_000];
        write_file(&from, &payload);

        let cancel = CancellationToken::new();
        let n = copy_local_to_local(&from, &to, &cancel, |_| {})
            .await
            .unwrap();
        assert_eq!(n, payload.len() as u64);
        assert_eq!(std::fs::read(&to).unwrap(), payload);
        assert!(from.exists()); // копирование не удаляет источник
    }

    #[tokio::test]
    async fn local_to_local_copy_cancellable() {
        let td = TempDir::new("l2l-cancel");
        let from = td.path.join("src");
        write_file(&from, &vec![1u8; 10_000]);
        let to = td.path.join("dst");
        let cancel = CancellationToken::new();
        cancel.cancel();
        let result = copy_local_to_local(&from, &to, &cancel, |_| {}).await;
        assert!(matches!(
            result,
            Err(FileOpError::Transfer(TransferError::Cancelled))
        ));
    }

    #[tokio::test]
    async fn move_local_removes_source() {
        let td = TempDir::new("move");
        let from = td.path.join("src");
        let to = td.path.join("dst");
        write_file(&from, b"payload");
        let cancel = CancellationToken::new();
        move_local_to_local(&from, &to, &cancel, |_| {})
            .await
            .unwrap();
        assert!(!from.exists());
        assert_eq!(std::fs::read(&to).unwrap(), b"payload");
    }

    #[test]
    fn delete_guarded_rejects_root() {
        let err = delete_local_guarded(Path::new("/"), None).unwrap_err();
        assert!(matches!(err, FileOpError::Guarded(_)));
        // Причина отказа — наша защита, а не отказ ОС в правах: сообщение
        // должно дойти до пользователя как есть (код `Other`).
        assert_eq!(err.fs_error_code(), FsErrorCode::Other);
        assert!(err.to_string().contains("удаление корневой"));
    }

    #[test]
    fn delete_guarded_rejects_home() {
        let home = Path::new("/home/user");
        let err = delete_local_guarded(home, Some(home)).unwrap_err();
        assert!(matches!(err, FileOpError::Guarded(_)));
    }

    #[test]
    fn delete_guarded_removes_normal_file() {
        let td = TempDir::new("del");
        let file = td.path.join("f");
        write_file(&file, b"x");
        delete_local_guarded(&file, Some(Path::new("/home/user"))).unwrap();
        assert!(!file.exists());
    }

    #[test]
    fn trash_guarded_rejects_root() {
        let err = trash_local_guarded(Path::new("/"), None).unwrap_err();
        assert!(matches!(err, FileOpError::Guarded(_)));
        assert_eq!(err.fs_error_code(), FsErrorCode::Other);
        assert!(err.to_string().contains("корзину корневой"));
    }

    #[test]
    fn trash_guarded_rejects_home() {
        let home = Path::new("/home/user");
        let err = trash_local_guarded(home, Some(home)).unwrap_err();
        assert!(matches!(err, FileOpError::Guarded(_)));
    }

    #[test]
    fn trash_guarded_moves_normal_file() {
        let td = TempDir::new("trash-file");
        let file = td.path.join("f");
        write_file(&file, b"x");
        trash_local_guarded(&file, Some(Path::new("/home/user"))).unwrap();
        assert!(!file.exists());
    }

    #[test]
    fn trash_guarded_moves_normal_dir() {
        let td = TempDir::new("trash-dir");
        let dir = td.path.join("d");
        std::fs::create_dir(&dir).unwrap();
        write_file(&dir.join("inner"), b"x");
        trash_local_guarded(&dir, Some(Path::new("/home/user"))).unwrap();
        assert!(!dir.exists());
    }

    #[test]
    fn trash_guarded_missing_target_errors() {
        let td = TempDir::new("trash-missing");
        let err =
            trash_local_guarded(&td.path.join("nope"), Some(Path::new("/home/user"))).unwrap_err();
        assert!(matches!(err, FileOpError::Trash(_)));
    }

    #[test]
    fn endpoint_is_remote() {
        assert!(Endpoint::Remote {
            alias: "web".into(),
            path: "/srv".into()
        }
        .is_remote());
        assert!(!Endpoint::Local(PathBuf::from("/home")).is_remote());
    }

    #[test]
    fn error_display_covers_variants() {
        let t: FileOpError = TransferError::Cancelled.into();
        assert!(t.to_string().contains("отменена"));
        let l: FileOpError = local_fs::LocalFsError::NonUtf8Name.into();
        assert!(l.to_string().contains("UTF-8"));
        let s: FileOpError = SftpError::Protocol("p".into()).into();
        assert!(s.to_string().contains("SFTP"));
        let io: FileOpError = std::io::Error::other("x").into();
        assert!(io.to_string().contains("ввода-вывода"));
        let trash_err: FileOpError = trash::Error::TargetedRoot.into();
        assert!(trash_err.to_string().contains("корзины"));
        assert_eq!(
            FileOpError::Guarded("нельзя".into()).to_string(),
            "нельзя",
            "Guarded показывает своё сообщение без технического префикса"
        );
        let _: &dyn std::error::Error = &FileOpError::Transfer(TransferError::Cancelled);
    }

    #[test]
    fn error_code_delegates_to_inner_error() {
        let local: FileOpError =
            local_fs::LocalFsError::Io(std::io::Error::from(std::io::ErrorKind::PermissionDenied))
                .into();
        assert_eq!(local.fs_error_code(), FsErrorCode::PermissionDenied);

        let io: FileOpError = std::io::Error::from(std::io::ErrorKind::NotFound).into();
        assert_eq!(io.fs_error_code(), FsErrorCode::NotFound);

        let transfer: FileOpError =
            TransferError::Io(std::io::Error::from(std::io::ErrorKind::AlreadyExists)).into();
        assert_eq!(transfer.fs_error_code(), FsErrorCode::AlreadyExists);

        let sftp: FileOpError = SftpError::Protocol("p".into()).into();
        assert_eq!(sftp.fs_error_code(), FsErrorCode::Other);

        let trash_err: FileOpError = trash::Error::TargetedRoot.into();
        assert_eq!(trash_err.fs_error_code(), FsErrorCode::Other);

        assert_eq!(
            FileOpError::Transfer(TransferError::Cancelled).fs_error_code(),
            FsErrorCode::Other
        );
    }
}
