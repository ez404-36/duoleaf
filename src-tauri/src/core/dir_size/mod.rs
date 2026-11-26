//! Рекурсивный подсчёт размера директории по SFTP/локальной ФС без remote exec
//! (диалог свойств — фоновый подсчёт размера папки).
//!
//! Аналогично `core::search`: обход дерева через абстрактный [`DirSizeLister`],
//! прогресс стримится периодически через колбэк; поддерживается hard-отмена
//! ([`CancellationToken`]). Алгоритм не зависит от источника (local/remote) —
//! конкретные адаптеры (`listers`) реализуют [`DirSizeLister`] поверх уже
//! существующего листинга (`local_fs::list_dir`/`SftpClient::list_dir`),
//! который уже возвращает размер файла в [`FileEntry::size`].
//!
//! Директории сами по себе не вносят вклад в байтовый размер (суммируются
//! только файлы) — так же считают «размер папки» типичные файловые менеджеры
//! (Nautilus, Проводник). Симлинки не следуются (защита от циклов, как в
//! поиске).

pub mod listers;

use std::collections::VecDeque;
use std::fmt;

use async_trait::async_trait;

use crate::core::sftp_native::entry::FileEntry;
use tokio_util::sync::CancellationToken;

/// Абстрактный листер директорий для подсчёта размера (local/remote).
#[async_trait]
pub trait DirSizeLister: Send + Sync {
    /// Соединяет путь директории с именем дочерней записи (POSIX или native).
    fn join(&self, base: &str, name: &str) -> String;

    /// Возвращает записи директории (с размером, если известен). Ошибки
    /// листинга отдельных поддиректорий не должны прерывать весь подсчёт
    /// (обрабатываются вызывающим).
    ///
    /// # Errors
    /// Строка-ошибка при сбое листинга.
    async fn list(&self, path: &str) -> Result<Vec<FileEntry>, String>;
}

/// Ошибка подсчёта размера.
#[derive(Debug)]
pub enum DirSizeError {
    /// Подсчёт отменён пользователем.
    Cancelled,
}

impl fmt::Display for DirSizeError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            DirSizeError::Cancelled => write!(f, "подсчёт размера отменён"),
        }
    }
}

impl std::error::Error for DirSizeError {}

/// Результат завершённого подсчёта.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DirSizeOutcome {
    /// Суммарный размер всех файлов в байтах (директории не учитываются).
    pub bytes: u64,
    /// Общее число обойдённых записей (файлы + директории).
    pub entries: u64,
    /// Директории, которые не удалось прочитать (путь + причина).
    pub errors: Vec<(String, String)>,
}

/// Раз в сколько обойдённых записей эмитить промежуточный прогресс.
const PROGRESS_STEP: u64 = 200;

/// Выполняет рекурсивный подсчёт размера директории (BFS) с периодическим
/// стримингом прогресса.
///
/// `on_progress(bytes, entries)` вызывается по мере обхода (не чаще, чем раз в
/// [`PROGRESS_STEP`] записей) и один раз в конце с финальными значениями.
/// Отмена проверяется перед листингом каждой директории и перед каждой
/// выдачей прогресса.
///
/// Ошибки листинга отдельных директорий не прерывают обход — накапливаются в
/// [`DirSizeOutcome::errors`] (напр. `Permission denied` на поддиректории).
///
/// # Errors
/// [`DirSizeError::Cancelled`], если подсчёт отменён до завершения.
pub async fn dir_size<L>(
    lister: &L,
    root: &str,
    cancel: &CancellationToken,
    mut on_progress: impl FnMut(u64, u64),
) -> Result<DirSizeOutcome, DirSizeError>
where
    L: DirSizeLister + ?Sized,
{
    let mut queue: VecDeque<String> = VecDeque::new();
    queue.push_back(root.to_string());

    let mut bytes = 0u64;
    let mut entries = 0u64;
    let mut errors: Vec<(String, String)> = Vec::new();
    let mut since_last_progress = 0u64;

    while let Some(dir) = queue.pop_front() {
        if cancel.is_cancelled() {
            return Err(DirSizeError::Cancelled);
        }

        let listed = match lister.list(&dir).await {
            Ok(listed) => listed,
            Err(e) => {
                errors.push((dir.clone(), e));
                continue;
            }
        };

        for entry in listed {
            entries += 1;
            since_last_progress += 1;

            // `FileEntry.kind` берётся из lstat-подобного листинга (тип самого
            // симлинка, не цели) — запись-симлинк на директорию имеет
            // `kind == Symlink`, не `Directory`, поэтому `is_dir()` уже сам по
            // себе не рекурсирует в симлинки (защита от циклов, как в поиске).
            if entry.is_dir() {
                queue.push_back(lister.join(&dir, &entry.name));
            } else {
                bytes += entry.size.unwrap_or(0);
            }

            if since_last_progress >= PROGRESS_STEP {
                if cancel.is_cancelled() {
                    return Err(DirSizeError::Cancelled);
                }
                on_progress(bytes, entries);
                since_last_progress = 0;
            }
        }
    }

    if cancel.is_cancelled() {
        return Err(DirSizeError::Cancelled);
    }
    on_progress(bytes, entries);

    Ok(DirSizeOutcome {
        bytes,
        entries,
        errors,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::sftp_native::entry::FileKind;
    use std::collections::HashMap;
    use std::sync::{Arc, Mutex};

    /// In-memory листер: карта путь → записи. Для отдельных путей можно задать
    /// ошибку листинга.
    struct MemLister {
        dirs: HashMap<String, Vec<FileEntry>>,
        errors: HashMap<String, String>,
    }

    impl MemLister {
        fn new() -> Self {
            Self {
                dirs: HashMap::new(),
                errors: HashMap::new(),
            }
        }

        fn file(name: &str, size: u64) -> FileEntry {
            FileEntry {
                name: name.to_string(),
                kind: FileKind::File,
                size: Some(size),
                uid: None,
                gid: None,
                permissions: None,
                atime: None,
                mtime: None,
                birthtime: None,
            }
        }

        fn dir_entry(name: &str) -> FileEntry {
            FileEntry {
                name: name.to_string(),
                kind: FileKind::Directory,
                size: None,
                uid: None,
                gid: None,
                permissions: None,
                atime: None,
                mtime: None,
                birthtime: None,
            }
        }

        fn symlink_dir_entry(name: &str) -> FileEntry {
            FileEntry {
                name: name.to_string(),
                kind: FileKind::Symlink,
                size: None,
                uid: None,
                gid: None,
                permissions: None,
                atime: None,
                mtime: None,
                birthtime: None,
            }
        }

        fn dir(mut self, path: &str, entries: Vec<FileEntry>) -> Self {
            self.dirs.insert(path.to_string(), entries);
            self
        }

        fn fail(mut self, path: &str, msg: &str) -> Self {
            self.errors.insert(path.to_string(), msg.to_string());
            self
        }
    }

    #[async_trait]
    impl DirSizeLister for MemLister {
        fn join(&self, base: &str, name: &str) -> String {
            if base == "/" {
                format!("/{name}")
            } else {
                format!("{base}/{name}")
            }
        }

        async fn list(&self, path: &str) -> Result<Vec<FileEntry>, String> {
            if let Some(msg) = self.errors.get(path) {
                return Err(msg.clone());
            }
            Ok(self.dirs.get(path).cloned().unwrap_or_default())
        }
    }

    type ProgressSink = Arc<Mutex<Vec<(u64, u64)>>>;

    fn collect_progress() -> (ProgressSink, impl FnMut(u64, u64)) {
        let calls: ProgressSink = Arc::new(Mutex::new(Vec::new()));
        let cl = Arc::clone(&calls);
        (calls, move |bytes, entries| {
            cl.lock().unwrap().push((bytes, entries))
        })
    }

    #[tokio::test]
    async fn sums_file_sizes_recursively() {
        let lister = MemLister::new()
            .dir(
                "/",
                vec![MemLister::file("a.txt", 10), MemLister::dir_entry("sub")],
            )
            .dir(
                "/sub",
                vec![MemLister::file("b.txt", 20), MemLister::file("c.txt", 5)],
            );
        let cancel = CancellationToken::new();
        let (_p, on_progress) = collect_progress();

        let outcome = dir_size(&lister, "/", &cancel, on_progress).await.unwrap();

        assert_eq!(outcome.bytes, 35);
        assert_eq!(outcome.entries, 4); // a.txt + sub + b.txt + c.txt
        assert!(outcome.errors.is_empty());
    }

    #[tokio::test]
    async fn directories_do_not_add_to_bytes() {
        let lister = MemLister::new()
            .dir("/", vec![MemLister::dir_entry("empty")])
            .dir("/empty", vec![]);
        let cancel = CancellationToken::new();
        let (_p, on_progress) = collect_progress();

        let outcome = dir_size(&lister, "/", &cancel, on_progress).await.unwrap();

        assert_eq!(outcome.bytes, 0);
        assert_eq!(outcome.entries, 1);
    }

    #[tokio::test]
    async fn files_without_size_count_as_zero() {
        let mut entry = MemLister::file("noattrs", 0);
        entry.size = None;
        let lister = MemLister::new().dir("/", vec![entry]);
        let cancel = CancellationToken::new();
        let (_p, on_progress) = collect_progress();

        let outcome = dir_size(&lister, "/", &cancel, on_progress).await.unwrap();

        assert_eq!(outcome.bytes, 0);
        assert_eq!(outcome.entries, 1);
    }

    #[tokio::test]
    async fn does_not_follow_symlink_dirs() {
        let lister = MemLister::new()
            .dir(
                "/",
                vec![
                    MemLister::dir_entry("real"),
                    MemLister::symlink_dir_entry("loop"),
                ],
            )
            .dir("/real", vec![MemLister::file("f.txt", 7)])
            .dir("/loop", vec![MemLister::file("should_not_count.txt", 999)]);
        let cancel = CancellationToken::new();
        let (_p, on_progress) = collect_progress();

        let outcome = dir_size(&lister, "/", &cancel, on_progress).await.unwrap();

        assert_eq!(outcome.bytes, 7);
    }

    #[tokio::test]
    async fn emits_final_progress_with_totals() {
        let lister =
            MemLister::new().dir("/", vec![MemLister::file("a", 3), MemLister::file("b", 4)]);
        let cancel = CancellationToken::new();
        let (progress, on_progress) = collect_progress();

        dir_size(&lister, "/", &cancel, on_progress).await.unwrap();

        let calls = progress.lock().unwrap();
        assert_eq!(calls.last(), Some(&(7, 2)));
    }

    #[tokio::test]
    async fn emits_periodic_progress_above_threshold() {
        let files: Vec<FileEntry> = (0..250)
            .map(|i| MemLister::file(&format!("f{i}"), 1))
            .collect();
        let lister = MemLister::new().dir("/", files);
        let cancel = CancellationToken::new();
        let (progress, on_progress) = collect_progress();

        dir_size(&lister, "/", &cancel, on_progress).await.unwrap();

        let calls = progress.lock().unwrap();
        // 250 записей при шаге 200 → промежуточный вызов на 200-й + финальный на 250.
        assert!(calls.iter().any(|&(_, entries)| entries == 200));
        assert_eq!(calls.last(), Some(&(250, 250)));
    }

    #[tokio::test]
    async fn cancel_before_start_returns_cancelled() {
        let lister = MemLister::new().dir("/", vec![MemLister::file("a", 1)]);
        let cancel = CancellationToken::new();
        cancel.cancel();
        let (_p, on_progress) = collect_progress();

        let result = dir_size(&lister, "/", &cancel, on_progress).await;
        assert!(matches!(result, Err(DirSizeError::Cancelled)));
    }

    #[tokio::test]
    async fn cancel_mid_traversal_stops() {
        let files: Vec<FileEntry> = (0..250)
            .map(|i| MemLister::file(&format!("f{i}"), 1))
            .collect();
        let lister = MemLister::new().dir("/", files);
        let cancel = CancellationToken::new();
        let cancel_cl = cancel.clone();
        let (_p, mut on_progress) = collect_progress();
        // Отменяем сразу после первой пачки прогресса (эмулируется через колбэк).
        let mut cancelled_once = false;
        let result = dir_size(&lister, "/", &cancel, move |bytes, entries| {
            on_progress(bytes, entries);
            if !cancelled_once {
                cancel_cl.cancel();
                cancelled_once = true;
            }
        })
        .await;
        assert!(matches!(result, Err(DirSizeError::Cancelled)));
    }

    #[tokio::test]
    async fn lister_error_does_not_abort_traversal() {
        let lister = MemLister::new()
            .dir(
                "/",
                vec![MemLister::file("ok.txt", 1), MemLister::dir_entry("locked")],
            )
            .fail("/locked", "Permission denied");
        let cancel = CancellationToken::new();
        let (_p, on_progress) = collect_progress();

        let outcome = dir_size(&lister, "/", &cancel, on_progress).await.unwrap();

        assert_eq!(outcome.bytes, 1);
        assert_eq!(outcome.errors.len(), 1);
        assert_eq!(outcome.errors[0].0, "/locked");
        assert!(outcome.errors[0].1.contains("Permission denied"));
    }

    #[test]
    fn error_display_and_std_error() {
        assert!(DirSizeError::Cancelled.to_string().contains("отменён"));
        let _: &dyn std::error::Error = &DirSizeError::Cancelled;
    }
}
