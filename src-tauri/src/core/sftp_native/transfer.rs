//! Передача файлов с прогрессом и отменой (Фаза 2, задача 6).
//!
//! Стриминг чанками между локальной ФС и remote SFTP. Прогресс сообщается
//! через колбэк; отмена — через [`tokio_util::sync::CancellationToken`].
//! Основа для remote↔remote-транзита в Фазе 4 (через локаль без записи на диск).

use std::fmt;

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio_util::sync::CancellationToken;

use crate::core::fs_error::{FsErrorCode, FsErrorKind};

use super::{SftpClient, SftpError};

/// Размер чанка передачи по умолчанию (32 КиБ — консервативно для SFTP v3).
pub const DEFAULT_CHUNK_SIZE: usize = 32 * 1024;

/// Прогресс передачи: сколько байт передано из общего размера (если известен).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Progress {
    /// Передано байт.
    pub transferred: u64,
    /// Всего байт (если размер источника известен).
    pub total: Option<u64>,
}

impl Progress {
    /// Доля выполнения в диапазоне 0.0..=1.0, если известен общий размер.
    #[must_use]
    pub fn fraction(&self) -> Option<f64> {
        self.total.map(|total| {
            if total == 0 {
                1.0
            } else {
                #[allow(clippy::cast_precision_loss)]
                let f = self.transferred as f64 / total as f64;
                f.min(1.0)
            }
        })
    }
}

/// Ошибка передачи.
#[derive(Debug)]
pub enum TransferError {
    /// Ошибка SFTP.
    Sftp(SftpError),
    /// Ошибка локального ввода-вывода.
    Io(std::io::Error),
    /// Операция отменена пользователем.
    Cancelled,
}

impl fmt::Display for TransferError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            TransferError::Sftp(e) => write!(f, "{e}"),
            TransferError::Io(e) => write!(f, "ошибка ввода-вывода: {e}"),
            TransferError::Cancelled => write!(f, "передача отменена"),
        }
    }
}

impl std::error::Error for TransferError {}

impl FsErrorKind for TransferError {
    /// Код для UI: делегирует вложенной ошибке; отмена — не файловая ошибка
    /// (`Other`, её сообщение говорит само за себя).
    fn fs_error_code(&self) -> FsErrorCode {
        match self {
            TransferError::Sftp(e) => e.fs_error_code(),
            TransferError::Io(e) => FsErrorCode::from_io(e),
            TransferError::Cancelled => FsErrorCode::Other,
        }
    }
}

impl From<SftpError> for TransferError {
    fn from(e: SftpError) -> Self {
        TransferError::Sftp(e)
    }
}

impl From<std::io::Error> for TransferError {
    fn from(e: std::io::Error) -> Self {
        TransferError::Io(e)
    }
}

/// Копирует данные из `reader` в `writer` чанками, сообщая прогресс и
/// проверяя отмену между чанками.
///
/// Выделено отдельной функцией, чтобы юнит-тестировать цикл на in-memory
/// потоках без сети.
///
/// # Errors
/// [`TransferError::Cancelled`] при отмене; [`TransferError::Io`] при сбое I/O.
pub async fn stream_copy<R, W>(
    reader: &mut R,
    writer: &mut W,
    total: Option<u64>,
    chunk_size: usize,
    cancel: &CancellationToken,
    mut on_progress: impl FnMut(Progress),
) -> Result<u64, TransferError>
where
    R: AsyncReadExt + Unpin,
    W: AsyncWriteExt + Unpin,
{
    let chunk_size = chunk_size.max(1);
    let mut buf = vec![0u8; chunk_size];
    let mut transferred: u64 = 0;

    // Сообщаем стартовый прогресс (0), чтобы UI показал шкалу сразу.
    on_progress(Progress {
        transferred,
        total,
    });

    loop {
        if cancel.is_cancelled() {
            return Err(TransferError::Cancelled);
        }

        let n = reader.read(&mut buf).await?;
        if n == 0 {
            break;
        }
        writer.write_all(&buf[..n]).await?;
        transferred += n as u64;
        on_progress(Progress {
            transferred,
            total,
        });
    }

    writer.flush().await?;
    Ok(transferred)
}

/// Загружает локальный файл на remote (upload).
///
/// # Errors
/// [`TransferError`] при сбое чтения/записи/отмене.
pub async fn upload(
    sftp: &SftpClient,
    local_path: &std::path::Path,
    remote_path: &str,
    permissions: Option<u32>,
    cancel: &CancellationToken,
    on_progress: impl FnMut(Progress),
) -> Result<u64, TransferError> {
    let mut local = tokio::fs::File::open(local_path).await?;
    let total = local.metadata().await.ok().map(|m| m.len());
    let mut remote = sftp.create_for_write(remote_path, permissions).await?;
    let result = stream_copy(
        &mut local,
        &mut remote,
        total,
        DEFAULT_CHUNK_SIZE,
        cancel,
        on_progress,
    )
    .await;
    remote.shutdown().await.ok();
    result
}

/// Скачивает remote-файл в локальную ФС (download).
///
/// # Errors
/// [`TransferError`] при сбое чтения/записи/отмене.
pub async fn download(
    sftp: &SftpClient,
    remote_path: &str,
    local_path: &std::path::Path,
    cancel: &CancellationToken,
    on_progress: impl FnMut(Progress),
) -> Result<u64, TransferError> {
    let mut remote = sftp.open_for_read(remote_path).await?;
    let total = remote.metadata().await.ok().and_then(|m| m.size);
    let mut local = tokio::fs::File::create(local_path).await?;
    let result = stream_copy(
        &mut remote,
        &mut local,
        total,
        DEFAULT_CHUNK_SIZE,
        cancel,
        on_progress,
    )
    .await;
    local.shutdown().await.ok();
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};

    #[test]
    fn progress_fraction_computes_ratio() {
        assert_eq!(
            Progress {
                transferred: 50,
                total: Some(100)
            }
            .fraction(),
            Some(0.5)
        );
    }

    #[test]
    fn progress_fraction_none_without_total() {
        assert_eq!(
            Progress {
                transferred: 50,
                total: None
            }
            .fraction(),
            None
        );
    }

    #[test]
    fn progress_fraction_zero_total_is_complete() {
        assert_eq!(
            Progress {
                transferred: 0,
                total: Some(0)
            }
            .fraction(),
            Some(1.0)
        );
    }

    #[test]
    fn progress_fraction_capped_at_one() {
        assert_eq!(
            Progress {
                transferred: 150,
                total: Some(100)
            }
            .fraction(),
            Some(1.0)
        );
    }

    #[tokio::test]
    async fn stream_copy_transfers_all_bytes() {
        let data = vec![7u8; 100_000];
        let mut reader = std::io::Cursor::new(data.clone());
        let mut writer: Vec<u8> = Vec::new();
        let cancel = CancellationToken::new();

        let n = stream_copy(
            &mut reader,
            &mut writer,
            Some(data.len() as u64),
            1024,
            &cancel,
            |_| {},
        )
        .await
        .unwrap();

        assert_eq!(n, data.len() as u64);
        assert_eq!(writer, data);
    }

    #[tokio::test]
    async fn stream_copy_reports_progress() {
        let data = vec![1u8; 5000];
        let mut reader = std::io::Cursor::new(data);
        let mut writer: Vec<u8> = Vec::new();
        let cancel = CancellationToken::new();
        let updates = Arc::new(Mutex::new(Vec::new()));
        let updates_cl = Arc::clone(&updates);

        stream_copy(
            &mut reader,
            &mut writer,
            Some(5000),
            1000,
            &cancel,
            move |p| updates_cl.lock().unwrap().push(p.transferred),
        )
        .await
        .unwrap();

        let updates = updates.lock().unwrap();
        assert_eq!(updates.first(), Some(&0)); // стартовый прогресс
        assert_eq!(updates.last(), Some(&5000)); // финальный
        assert!(updates.len() >= 2);
    }

    #[tokio::test]
    async fn stream_copy_cancels_before_start() {
        let data = vec![1u8; 5000];
        let mut reader = std::io::Cursor::new(data);
        let mut writer: Vec<u8> = Vec::new();
        let cancel = CancellationToken::new();
        cancel.cancel();

        let result = stream_copy(&mut reader, &mut writer, Some(5000), 1000, &cancel, |_| {}).await;
        assert!(matches!(result, Err(TransferError::Cancelled)));
    }

    #[tokio::test]
    async fn stream_copy_empty_source() {
        let mut reader = std::io::Cursor::new(Vec::<u8>::new());
        let mut writer: Vec<u8> = Vec::new();
        let cancel = CancellationToken::new();
        let n = stream_copy(&mut reader, &mut writer, Some(0), 1024, &cancel, |_| {})
            .await
            .unwrap();
        assert_eq!(n, 0);
        assert!(writer.is_empty());
    }

    #[tokio::test]
    async fn stream_copy_zero_chunk_size_is_clamped() {
        let data = vec![9u8; 10];
        let mut reader = std::io::Cursor::new(data.clone());
        let mut writer: Vec<u8> = Vec::new();
        let cancel = CancellationToken::new();
        // chunk_size 0 → клампится к 1, передача всё равно завершается.
        let n = stream_copy(&mut reader, &mut writer, None, 0, &cancel, |_| {})
            .await
            .unwrap();
        assert_eq!(n, 10);
        assert_eq!(writer, data);
    }

    #[test]
    fn error_display_covers_variants() {
        assert!(TransferError::Cancelled.to_string().contains("отменена"));
        let io: TransferError = std::io::Error::other("x").into();
        assert!(io.to_string().contains("ввода-вывода"));
        let sftp: TransferError = SftpError::Protocol("p".into()).into();
        assert!(sftp.to_string().contains("SFTP"));
        let _: &dyn std::error::Error = &TransferError::Cancelled;
    }
}
