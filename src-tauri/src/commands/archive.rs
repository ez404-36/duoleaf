//! Tauri-команды архивации (Фаза 5, задача 13).
//!
//! Локальная упаковка/распаковка — крейтами через `core::archive` (в блокирующем
//! контексте). Remote-источник: download во временную директорию → архив
//! локально → (опц.) upload результата. Распаковка remote-архива симметрична:
//! download архива → extract локально → upload дерева на remote.
//!
//! Прогресс на фазах передачи эмитится теми же событиями, что и обычные
//! передачи (упрощённо в MVP через строковый результат; расширенный прогресс —
//! пост-MVP). Тонкий слой: логика архивации и её тесты — в `core::archive`.

use std::path::{Path, PathBuf};

use tauri::State;
use tokio_util::sync::CancellationToken;

use crate::commands::fs::AppState;
use crate::core::archive::{self, ArchiveEntry};
use crate::core::fs_error::CommandError;
use crate::core::sftp_native::entry::FileKind;
use crate::core::sftp_native::{transfer, SftpClient};

/// Одна запись-источник архивации из frontend.
#[derive(Debug, Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveSource {
    /// Имя записи внутри архива (basename).
    pub name: String,
    /// Путь источника (local — native; remote — POSIX).
    pub path: String,
}

/// Создаёт локальный архив `dest` из локальных источников.
///
/// # Errors
/// [`CommandError`] с кодом `archiveUnknownFormat`/`archiveSourceMissing`
/// или кодом ФС при сбое I/O.
#[tauri::command]
pub async fn archive_create_local(
    dest: String,
    sources: Vec<ArchiveSource>,
) -> Result<(), CommandError> {
    let dest = PathBuf::from(dest);
    let entries: Vec<ArchiveEntry> = sources
        .into_iter()
        .map(|s| ArchiveEntry {
            name: s.name,
            path: PathBuf::from(s.path),
        })
        .collect();
    tokio::task::spawn_blocking(move || archive::create_local(&dest, &entries))
        .await
        .map_err(|e| CommandError::other(format!("сбой задачи архивации: {e}")))?
        .map_err(CommandError::from_err)
}

/// Распаковывает локальный архив `src` в директорию `dest_dir`.
///
/// # Errors
/// [`CommandError`] с кодом `archiveUnknownFormat`/`archiveUnsafeEntry`
/// или кодом ФС при сбое I/O.
#[tauri::command]
pub async fn archive_extract_local(src: String, dest_dir: String) -> Result<(), CommandError> {
    let src = PathBuf::from(src);
    let dest_dir = PathBuf::from(dest_dir);
    tokio::task::spawn_blocking(move || archive::extract_local(&src, &dest_dir))
        .await
        .map_err(|e| CommandError::other(format!("сбой задачи распаковки: {e}")))?
        .map_err(CommandError::from_err)
}

/// Уникальная временная рабочая директория для remote-архивации.
fn temp_workdir(tag: &str) -> PathBuf {
    std::env::temp_dir().join(format!(
        "duoleaf-arch-{tag}-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or_default()
    ))
}

/// Рекурсивно скачивает remote-путь `remote` в локальный `local`.
async fn download_tree(
    sftp: &SftpClient,
    remote: &str,
    local: &Path,
    cancel: &CancellationToken,
) -> Result<(), CommandError> {
    let entries = sftp
        .list_dir(remote)
        .await
        .map_err(CommandError::from_err)?;
    std::fs::create_dir_all(local).map_err(CommandError::from_err)?;
    for entry in entries {
        let remote_child = crate::core::local_fs::path::posix_join(remote, &entry.name);
        let local_child = local.join(&entry.name);
        match entry.kind {
            FileKind::Directory => {
                Box::pin(download_tree(sftp, &remote_child, &local_child, cancel)).await?;
            }
            FileKind::Symlink | FileKind::Other => {
                // Симлинки/спец-файлы пропускаем при архивации (без remote exec
                // корректно воссоздать их на приёмнике нельзя в общем случае).
            }
            FileKind::File => {
                transfer::download(sftp, &remote_child, &local_child, cancel, |_| {})
                    .await
                    .map_err(CommandError::from_err)?;
            }
        }
    }
    Ok(())
}

/// Рекурсивно загружает локальную директорию `local` в remote `remote`.
async fn upload_tree(
    sftp: &SftpClient,
    local: &Path,
    remote: &str,
    cancel: &CancellationToken,
) -> Result<(), CommandError> {
    sftp.mkdir(remote).await.ok(); // директория могла уже существовать
    for entry in std::fs::read_dir(local).map_err(CommandError::from_err)? {
        let entry = entry.map_err(CommandError::from_err)?;
        let name = entry.file_name().to_string_lossy().into_owned();
        let remote_child = crate::core::local_fs::path::posix_join(remote, &name);
        let meta = entry.metadata().map_err(CommandError::from_err)?;
        if meta.is_dir() {
            Box::pin(upload_tree(sftp, &entry.path(), &remote_child, cancel)).await?;
        } else {
            transfer::upload(sftp, &entry.path(), &remote_child, None, cancel, |_| {})
                .await
                .map_err(CommandError::from_err)?;
        }
    }
    Ok(())
}

/// Создаёт архив на remote-хосте `alias` из remote-источников: скачивает их во
/// temp, пакует локально, загружает архив обратно на remote-путь `dest`.
///
/// `user`, если задан, выбирает сессию, открытую под конкретным SSH-
/// пользователем (см. `ssh_connect`/`UserSelector` — составной ключ пула).
///
/// # Errors
/// [`CommandError`] при отсутствии сессии/сбое передачи/архивации.
#[tauri::command]
pub async fn archive_create_remote(
    state: State<'_, AppState>,
    alias: String,
    dest: String,
    sources: Vec<ArchiveSource>,
    user: Option<String>,
) -> Result<(), CommandError> {
    let session = state
        .manager
        .get(&alias, user.as_deref())
        .await
        .ok_or_else(|| CommandError::other(format!("нет активной сессии для {alias}")))?;
    let sftp = session.sftp();
    let cancel = CancellationToken::new();

    let workdir = temp_workdir("create");
    let cleanup = TempCleanup(workdir.clone());

    // 1. Скачиваем источники во temp.
    let mut entries = Vec::new();
    for src in &sources {
        let local_src = workdir.join(&src.name);
        let stat = sftp.stat(&src.path).await.map_err(CommandError::from_err)?;
        if stat.is_dir() {
            download_tree(sftp, &src.path, &local_src, &cancel).await?;
        } else {
            std::fs::create_dir_all(&workdir).map_err(CommandError::from_err)?;
            transfer::download(sftp, &src.path, &local_src, &cancel, |_| {})
                .await
                .map_err(CommandError::from_err)?;
        }
        entries.push(ArchiveEntry {
            name: src.name.clone(),
            path: local_src,
        });
    }

    // 2. Пакуем локально во временный архив.
    let dest_name = posix_basename(&dest);
    let local_archive = workdir.join(&dest_name);
    let local_archive_cl = local_archive.clone();
    tokio::task::spawn_blocking(move || archive::create_local(&local_archive_cl, &entries))
        .await
        .map_err(|e| CommandError::other(format!("сбой задачи архивации: {e}")))?
        .map_err(CommandError::from_err)?;

    // 3. Загружаем архив на remote.
    transfer::upload(sftp, &local_archive, &dest, None, &cancel, |_| {})
        .await
        .map_err(CommandError::from_err)?;

    drop(cleanup);
    Ok(())
}

/// Распаковывает remote-архив: скачивает его во temp, распаковывает локально,
/// загружает результат в remote-директорию `dest_dir`.
///
/// `user`, если задан, выбирает сессию, открытую под конкретным SSH-
/// пользователем (см. `ssh_connect`/`UserSelector` — составной ключ пула).
///
/// # Errors
/// [`CommandError`] при отсутствии сессии/сбое передачи/распаковки.
#[tauri::command]
pub async fn archive_extract_remote(
    state: State<'_, AppState>,
    alias: String,
    src: String,
    dest_dir: String,
    user: Option<String>,
) -> Result<(), CommandError> {
    let session = state
        .manager
        .get(&alias, user.as_deref())
        .await
        .ok_or_else(|| CommandError::other(format!("нет активной сессии для {alias}")))?;
    let sftp = session.sftp();
    let cancel = CancellationToken::new();

    let workdir = temp_workdir("extract");
    let cleanup = TempCleanup(workdir.clone());
    std::fs::create_dir_all(&workdir).map_err(CommandError::from_err)?;

    // 1. Скачиваем архив.
    let archive_name = posix_basename(&src);
    let local_archive = workdir.join(&archive_name);
    transfer::download(sftp, &src, &local_archive, &cancel, |_| {})
        .await
        .map_err(CommandError::from_err)?;

    // 2. Распаковываем локально.
    let extract_dir = workdir.join("extracted");
    let extract_dir_cl = extract_dir.clone();
    let local_archive_cl = local_archive.clone();
    tokio::task::spawn_blocking(move || archive::extract_local(&local_archive_cl, &extract_dir_cl))
        .await
        .map_err(|e| CommandError::other(format!("сбой задачи распаковки: {e}")))?
        .map_err(CommandError::from_err)?;

    // 3. Загружаем распакованное дерево в remote-директорию.
    upload_tree(sftp, &extract_dir, &dest_dir, &cancel).await?;

    drop(cleanup);
    Ok(())
}

/// Последний компонент POSIX-пути (без слэша).
fn posix_basename(path: &str) -> String {
    let trimmed = path.trim_end_matches('/');
    trimmed
        .rsplit_once('/')
        .map_or_else(|| trimmed.to_string(), |(_, name)| name.to_string())
}

/// RAII-очистка временной директории.
struct TempCleanup(PathBuf);
impl Drop for TempCleanup {
    fn drop(&mut self) {
        std::fs::remove_dir_all(&self.0).ok();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::fs_error::FsErrorCode;

    #[test]
    fn posix_basename_extracts_last() {
        assert_eq!(posix_basename("/a/b/c.zip"), "c.zip");
        assert_eq!(posix_basename("/a/b/"), "b");
        assert_eq!(posix_basename("file.tar.gz"), "file.tar.gz");
    }

    #[test]
    fn temp_workdir_is_unique_and_tagged() {
        let a = temp_workdir("t");
        let b = temp_workdir("t");
        assert_ne!(a, b);
        assert!(a.to_string_lossy().contains("duoleaf-arch-t"));
    }

    #[test]
    fn temp_cleanup_removes_dir() {
        let dir = temp_workdir("cleanup");
        std::fs::create_dir_all(&dir).unwrap();
        assert!(dir.exists());
        {
            let _c = TempCleanup(dir.clone());
        }
        assert!(!dir.exists());
    }

    #[tokio::test]
    async fn create_and_extract_local_via_commands() {
        let base = temp_workdir("cmd");
        std::fs::create_dir_all(base.join("data")).unwrap();
        std::fs::write(base.join("data").join("f.txt"), b"content").unwrap();
        let _cleanup = TempCleanup(base.clone());

        let archive = base.join("out.zip");
        archive_create_local(
            archive.to_string_lossy().into_owned(),
            vec![ArchiveSource {
                name: "data".into(),
                path: base.join("data").to_string_lossy().into_owned(),
            }],
        )
        .await
        .unwrap();
        assert!(archive.exists());

        let out = base.join("unpacked");
        archive_extract_local(
            archive.to_string_lossy().into_owned(),
            out.to_string_lossy().into_owned(),
        )
        .await
        .unwrap();
        assert_eq!(
            std::fs::read(out.join("data").join("f.txt")).unwrap(),
            b"content"
        );
    }

    #[tokio::test]
    async fn create_local_unknown_format_errors() {
        let base = temp_workdir("cmderr");
        std::fs::create_dir_all(&base).unwrap();
        std::fs::write(base.join("x"), b"y").unwrap();
        let _cleanup = TempCleanup(base.clone());
        let err = archive_create_local(
            base.join("bad.rar").to_string_lossy().into_owned(),
            vec![ArchiveSource {
                name: "x".into(),
                path: base.join("x").to_string_lossy().into_owned(),
            }],
        )
        .await
        .unwrap_err();
        // Код, а не подстрока текста: UI переводит его в понятное сообщение
        // с именем файла, а не показывает техническую фразу.
        assert_eq!(err.code, FsErrorCode::ArchiveUnknownFormat);
        assert_eq!(err.params.get("name").map(String::as_str), Some("bad.rar"));
    }

    #[test]
    fn source_deserializes_camel_case() {
        let s: ArchiveSource =
            serde_json::from_str(r#"{"name":"data","path":"/srv/data"}"#).unwrap();
        assert_eq!(s.name, "data");
        assert_eq!(s.path, "/srv/data");
    }
}
