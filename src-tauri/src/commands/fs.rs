//! Tauri-команды файловых операций и листинга (Фаза 4).
//!
//! Local-команды делегируют в `core::local_fs`/`core::viewer`; remote-команды —
//! в `TransportManager` (управляемое состояние). Тонкий слой: вся логика и её
//! тесты — в `core`.

use std::path::PathBuf;
use std::sync::Arc;

use tokio::sync::Mutex;
use tokio_util::sync::CancellationToken;

use crate::core::attrs::AttrChange;
use crate::core::disk_usage::DiskUsage;
use crate::core::fileops;
use crate::core::local_fs;
use crate::core::local_fs::disks::MountPoint;
use crate::core::sftp_native::entry::FileEntry;
use crate::core::sftp_native::transfer::Progress;
use crate::core::ssh_transport::{reject_unknown_policy, trust_all_policy};
use crate::core::transport_manager::{PasswordProvider, TransportManager};
use crate::core::viewer::{self, ViewContent, DEFAULT_VIEW_LIMIT};

/// Управляемое состояние приложения: менеджер remote-сессий.
pub struct AppState {
    pub manager: Arc<TransportManager>,
    /// Активные передачи с их токенами отмены (по id операции).
    pub transfers: Mutex<std::collections::HashMap<String, CancellationToken>>,
    /// Активные поиски с их токенами отмены (по id операции).
    pub searches: Mutex<std::collections::HashMap<String, CancellationToken>>,
    /// Активные фоновые подсчёты размера директории с их токенами отмены (по
    /// id операции) — диалог свойств, аналогично `searches`.
    pub dir_sizes: Mutex<std::collections::HashMap<String, CancellationToken>>,
}

impl AppState {
    /// Строит состояние с менеджером по дефолтным путям.
    ///
    /// # Errors
    /// Строка-ошибка, если не удалось определить домашнюю директорию.
    pub fn try_default() -> Result<Self, String> {
        let manager = TransportManager::with_defaults().map_err(|e| e.to_string())?;
        Ok(Self {
            manager: Arc::new(manager),
            transfers: Mutex::new(std::collections::HashMap::new()),
            searches: Mutex::new(std::collections::HashMap::new()),
            dir_sizes: Mutex::new(std::collections::HashMap::new()),
        })
    }
}

// ── Local commands ───────────────────────────────────────────────────────────

/// Листинг локальной директории.
#[tauri::command]
pub fn fs_local_list(path: String) -> Result<Vec<FileEntry>, String> {
    local_fs::list_dir(&PathBuf::from(path)).map_err(|e| e.to_string())
}

/// Метаданные одной локальной записи без следования по симлинку (для диалога
/// свойств, открытого не из листинга панели — напр. по результату поиска).
#[tauri::command]
pub fn fs_local_lstat(path: String) -> Result<FileEntry, String> {
    local_fs::lstat(&PathBuf::from(path)).map_err(|e| e.to_string())
}

/// Считает количество записей в локальной директории (для колонки «Размер»
/// у директорий в UI). Вызывается лениво, по требованию для видимой строки —
/// не при обычном листинге.
#[tauri::command]
pub fn fs_local_count_entries(path: String) -> Result<u64, String> {
    local_fs::count_entries(&PathBuf::from(path)).map_err(|e| e.to_string())
}

/// Свободное/общее место на локальной ФС, содержащей `path` (показатель в
/// шапке панели). `Ok(None)` — ФС/платформа не предоставляют статистику
/// (Windows-деградация); `Err` — реальный сбой (напр. путь не существует).
#[tauri::command]
pub fn fs_local_disk_usage(path: String) -> Result<Option<DiskUsage>, String> {
    local_fs::disk_usage(&PathBuf::from(path)).map_err(|e| e.to_string())
}

/// Перечисляет диски/точки монтирования локальной ФС (для селектора дисков
/// панели). Windows — логические диски; Linux — точки монтирования из
/// `/proc/mounts` плюс ещё не смонтированные разделы с ФС, обнаруженные через
/// UDisks2 (D-Bus); прочие Unix — корень `/`.
#[tauri::command]
pub async fn fs_local_disks() -> Result<Vec<MountPoint>, String> {
    local_fs::disks::list_disks().await.map_err(|e| e.to_string())
}

/// Монтирует ранее обнаруженный, но не смонтированный локальный диск (клик по
/// диску селектора с `mounted: false`) через UDisks2 и возвращает путь
/// монтирования — панель должна перейти в него после успешного вызова.
///
/// Поддерживается только на Linux (UDisks2). На прочих ОС/при сбое D-Bus
/// (демон недоступен, устройство исчезло, PolicyKit-авторизация отклонена)
/// возвращает ошибку — ожидаемый (не крашащий) сбой, UI показывает как
/// предупреждение (см. AGENTS.md).
#[tauri::command]
pub async fn fs_mount_disk(device: String) -> Result<String, String> {
    local_fs::disks::mount_disk(&device).await.map_err(|e| e.to_string())
}

/// Размонтирует ранее подключённый локальный диск (пункт «Размонтировать»
/// контекстного меню селектора дисков) через UDisks2.
///
/// Поддерживается только на Linux (UDisks2). На прочих ОС/при сбое D-Bus
/// (демон недоступен, диск занят, устройство исчезло) возвращает ошибку —
/// ожидаемый (не крашащий) сбой, UI показывает как предупреждение (см.
/// AGENTS.md).
#[tauri::command]
pub async fn fs_unmount_disk(device: String) -> Result<(), String> {
    local_fs::disks::unmount_disk(&device).await.map_err(|e| e.to_string())
}

/// Создаёт локальную директорию.
#[tauri::command]
pub fn fs_local_mkdir(path: String) -> Result<(), String> {
    local_fs::mkdir(&PathBuf::from(path)).map_err(|e| e.to_string())
}

/// Создаёт пустой локальный файл.
#[tauri::command]
pub fn fs_local_create_file(path: String) -> Result<(), String> {
    local_fs::create_file(&PathBuf::from(path)).map_err(|e| e.to_string())
}

/// Атомарно записывает текстовое содержимое в локальный файл (сохранение из
/// редактора F4). Перезаписывает существующий файл через temp + rename, сохраняя
/// его права (см. `local_fs::write_text`).
#[tauri::command]
pub fn fs_local_write_text(path: String, contents: String) -> Result<(), String> {
    local_fs::write_text(&PathBuf::from(path), &contents).map_err(|e| e.to_string())
}

/// Переименовывает локальную запись.
#[tauri::command]
pub fn fs_local_rename(from: String, to: String) -> Result<(), String> {
    local_fs::rename(&PathBuf::from(from), &PathBuf::from(to)).map_err(|e| e.to_string())
}

/// Удаляет локальную запись с защитой корня/дома.
#[tauri::command]
pub fn fs_local_delete(path: String) -> Result<(), String> {
    let home = local_fs::home_dir();
    fileops::delete_local_guarded(&PathBuf::from(path), home.as_deref()).map_err(|e| e.to_string())
}

/// Перемещает локальную запись в системную корзину (с защитой корня/дома).
///
/// На платформах/окружениях без поддержки корзины (напр. Linux без
/// freedesktop-совместимого DE) возвращает ошибку — UI должен показать её как
/// предупреждение и предложить безвозвратное удаление, а не падать.
#[tauri::command]
pub fn fs_local_trash(path: String) -> Result<(), String> {
    let home = local_fs::home_dir();
    fileops::trash_local_guarded(&PathBuf::from(path), home.as_deref()).map_err(|e| e.to_string())
}

/// Возвращает домашнюю директорию (стартовый путь панели).
#[tauri::command]
pub fn fs_home_dir() -> Option<String> {
    local_fs::home_dir().map(|p| p.to_string_lossy().into_owned())
}

/// Просмотр локального файла (F3).
#[tauri::command]
pub fn fs_local_view(path: String) -> Result<ViewContent, String> {
    viewer::view_local(&PathBuf::from(path), DEFAULT_VIEW_LIMIT).map_err(|e| e.to_string())
}

/// Применяет изменение атрибутов к локальному файлу (chmod/chown/utimes).
///
/// На Windows uid/gid/mode деградируют (см. `local_fs::set_attributes`).
#[tauri::command]
pub fn fs_local_set_attrs(path: String, change: AttrChange) -> Result<(), String> {
    local_fs::set_attributes(&PathBuf::from(path), &change).map_err(|e| e.to_string())
}

/// Читает цель локального симлинка (для диалога свойств).
#[tauri::command]
pub fn fs_local_read_link(path: String) -> Result<String, String> {
    std::fs::read_link(&path)
        .map(|p| p.to_string_lossy().into_owned())
        .map_err(|e| e.to_string())
}

// ── Remote commands ──────────────────────────────────────────────────────────

/// Провайдер пароля из keychain для указанного alias.
fn keychain_password_provider() -> PasswordProvider {
    use crate::security::{KeyringStore, PasswordStore};
    Arc::new(|alias: &str| KeyringStore.get_password(alias).ok())
}

/// Публичная обёртка над [`keychain_password_provider`] для переиспользования в
/// других командных модулях (напр. поиск).
#[must_use]
pub fn keychain_password_provider_pub() -> PasswordProvider {
    keychain_password_provider()
}

/// Подключается к remote-хосту (или переиспользует сессию) и листит директорию.
///
/// `trust_unknown` = true применяет trust-all-политику (после подтверждения
/// пользователя в UI); иначе неизвестные ключи отклоняются.
#[tauri::command]
pub async fn fs_remote_list(
    state: tauri::State<'_, AppState>,
    alias: String,
    path: String,
    trust_unknown: bool,
) -> Result<Vec<FileEntry>, String> {
    let policy = if trust_unknown {
        trust_all_policy()
    } else {
        reject_unknown_policy()
    };
    let provider = keychain_password_provider();
    let session = state
        .manager
        .connect(&alias, policy, &provider)
        .await
        .map_err(|e| e.to_string())?;
    session.sftp().list_dir(&path).await.map_err(|e| e.to_string())
}

/// Метаданные одной remote-записи без следования по симлинку (для диалога
/// свойств, открытого не из листинга панели — напр. по результату поиска).
/// Требует уже открытой сессии (после `fs_remote_list`/`search_start`),
/// аналогично `fs_remote_count_entries`.
#[tauri::command]
pub async fn fs_remote_lstat(
    state: tauri::State<'_, AppState>,
    alias: String,
    path: String,
) -> Result<FileEntry, String> {
    let session = state
        .manager
        .get(&alias)
        .await
        .ok_or_else(|| format!("нет активной сессии для {alias}"))?;
    session.sftp().lstat(&path).await.map_err(|e| e.to_string())
}

/// Домашняя директория remote-пользователя на хосте `alias` (стартовый путь
/// панели при переключении на этот источник).
///
/// SFTP-протокол не имеет отдельной команды «получить home», но сервер
/// разворачивает `.` относительно стартовой директории пользователя при
/// `SSH_FXP_REALPATH` (`canonicalize`) — тот же приём использует интерактивный
/// `sftp`-клиент OpenSSH для показа `pwd` сразу после логина. Требует уже
/// открытой сессии (вызывается после успешного `ssh_connect`), иначе — ошибка
/// «нет активной сессии», аналогично `fs_remote_count_entries`.
#[tauri::command]
pub async fn fs_remote_home_dir(
    state: tauri::State<'_, AppState>,
    alias: String,
) -> Result<String, String> {
    let session = state
        .manager
        .get(&alias)
        .await
        .ok_or_else(|| format!("нет активной сессии для {alias}"))?;
    session.sftp().canonicalize(".").await.map_err(|e| e.to_string())
}

/// Считает количество записей в remote-директории по SFTP (для колонки
/// «Размер» у директорий в UI). Требует уже открытой сессии (после
/// `fs_remote_list`) — вызывается лениво, по требованию для видимой строки.
#[tauri::command]
pub async fn fs_remote_count_entries(
    state: tauri::State<'_, AppState>,
    alias: String,
    path: String,
) -> Result<u64, String> {
    let session = state
        .manager
        .get(&alias)
        .await
        .ok_or_else(|| format!("нет активной сессии для {alias}"))?;
    session.sftp().count_entries(&path).await.map_err(|e| e.to_string())
}

/// Свободное/общее место на remote-ФС, содержащей `path`, через расширение
/// `statvfs@openssh.com` (показатель в шапке панели). Требует уже открытой
/// сессии (после `fs_remote_list`). `Ok(None)` — сервер не поддерживает
/// расширение (деградация); `Err` — реальный сбой запроса/нет сессии.
#[tauri::command]
pub async fn fs_remote_disk_usage(
    state: tauri::State<'_, AppState>,
    alias: String,
    path: String,
) -> Result<Option<DiskUsage>, String> {
    let session = state
        .manager
        .get(&alias)
        .await
        .ok_or_else(|| format!("нет активной сессии для {alias}"))?;
    session.sftp().disk_usage(&path).await.map_err(|e| e.to_string())
}

/// Создаёт remote-директорию.
#[tauri::command]
pub async fn fs_remote_mkdir(
    state: tauri::State<'_, AppState>,
    alias: String,
    path: String,
) -> Result<(), String> {
    let session = state
        .manager
        .get(&alias)
        .await
        .ok_or_else(|| format!("нет активной сессии для {alias}"))?;
    session.sftp().mkdir(&path).await.map_err(|e| e.to_string())
}

/// Переименовывает remote-запись.
#[tauri::command]
pub async fn fs_remote_rename(
    state: tauri::State<'_, AppState>,
    alias: String,
    from: String,
    to: String,
) -> Result<(), String> {
    let session = state
        .manager
        .get(&alias)
        .await
        .ok_or_else(|| format!("нет активной сессии для {alias}"))?;
    session.sftp().rename(&from, &to).await.map_err(|e| e.to_string())
}

/// Удаляет remote-файл или директорию.
#[tauri::command]
pub async fn fs_remote_delete(
    state: tauri::State<'_, AppState>,
    alias: String,
    path: String,
    is_dir: bool,
) -> Result<(), String> {
    let session = state
        .manager
        .get(&alias)
        .await
        .ok_or_else(|| format!("нет активной сессии для {alias}"))?;
    if is_dir {
        session.sftp().remove_dir(&path).await.map_err(|e| e.to_string())
    } else {
        session.sftp().remove_file(&path).await.map_err(|e| e.to_string())
    }
}

/// Применяет изменение атрибутов к remote-файлу (setstat).
///
/// `chown` часто требует root — `Permission denied` ожидаем и возвращается как
/// ошибка-строка (UI показывает как предупреждение).
#[tauri::command]
pub async fn fs_remote_set_attrs(
    state: tauri::State<'_, AppState>,
    alias: String,
    path: String,
    change: AttrChange,
) -> Result<(), String> {
    let session = state
        .manager
        .get(&alias)
        .await
        .ok_or_else(|| format!("нет активной сессии для {alias}"))?;
    session
        .sftp()
        .set_attributes(&path, &change)
        .await
        .map_err(|e| e.to_string())
}

/// Читает цель remote-симлинка (для диалога свойств).
#[tauri::command]
pub async fn fs_remote_read_link(
    state: tauri::State<'_, AppState>,
    alias: String,
    path: String,
) -> Result<String, String> {
    let session = state
        .manager
        .get(&alias)
        .await
        .ok_or_else(|| format!("нет активной сессии для {alias}"))?;
    session.sftp().read_link(&path).await.map_err(|e| e.to_string())
}

/// Отменяет активную передачу по id.
#[tauri::command]
pub async fn fs_cancel_transfer(state: tauri::State<'_, AppState>, id: String) -> Result<(), String> {
    if let Some(token) = state.transfers.lock().await.get(&id) {
        token.cancel();
    }
    Ok(())
}

/// Отключает remote-сессию.
#[tauri::command]
pub async fn fs_disconnect(state: tauri::State<'_, AppState>, alias: String) -> Result<bool, String> {
    Ok(state.manager.disconnect(&alias).await)
}

/// Спецификация конечной точки копирования из frontend.
#[derive(Debug, Clone, serde::Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum EndpointSpec {
    /// Локальный путь к файлу.
    Local { path: String },
    /// Remote-путь по alias.
    Remote { alias: String, path: String },
}

/// Копирует (или перемещает) один файл между конечными точками. Поддерживает
/// все 4 направления; remote↔remote идёт транзитом через локаль без записи на
/// диск. Директории в MVP не рекурсируются на уровне команды (UI обходит).
#[tauri::command]
pub async fn fs_copy_entry(
    state: tauri::State<'_, AppState>,
    from: EndpointSpec,
    to: EndpointSpec,
    move_entry: bool,
) -> Result<(), String> {
    let cancel = CancellationToken::new();
    let noop = |_: Progress| {};

    match (&from, &to) {
        (EndpointSpec::Local { path: src }, EndpointSpec::Local { path: dst }) => {
            let (src, dst) = (PathBuf::from(src), PathBuf::from(dst));
            if move_entry {
                fileops::move_local_to_local(&src, &dst, &cancel, noop)
                    .await
                    .map_err(|e| e.to_string())?;
            } else {
                fileops::copy_local_to_local(&src, &dst, &cancel, noop)
                    .await
                    .map_err(|e| e.to_string())?;
            }
        }
        (EndpointSpec::Local { path: src }, EndpointSpec::Remote { alias, path: dst }) => {
            let session = state
                .manager
                .get(alias)
                .await
                .ok_or_else(|| format!("нет активной сессии для {alias}"))?;
            fileops::copy_local_to_remote(session.sftp(), &PathBuf::from(src), dst, None, &cancel, noop)
                .await
                .map_err(|e| e.to_string())?;
            if move_entry {
                std::fs::remove_file(src).map_err(|e| e.to_string())?;
            }
        }
        (EndpointSpec::Remote { alias, path: src }, EndpointSpec::Local { path: dst }) => {
            let session = state
                .manager
                .get(alias)
                .await
                .ok_or_else(|| format!("нет активной сессии для {alias}"))?;
            fileops::copy_remote_to_local(session.sftp(), src, &PathBuf::from(dst), &cancel, noop)
                .await
                .map_err(|e| e.to_string())?;
            if move_entry {
                session.sftp().remove_file(src).await.map_err(|e| e.to_string())?;
            }
        }
        (
            EndpointSpec::Remote {
                alias: src_alias,
                path: src,
            },
            EndpointSpec::Remote {
                alias: dst_alias,
                path: dst,
            },
        ) => {
            let src_session = state
                .manager
                .get(src_alias)
                .await
                .ok_or_else(|| format!("нет активной сессии для {src_alias}"))?;
            let dst_session = state
                .manager
                .get(dst_alias)
                .await
                .ok_or_else(|| format!("нет активной сессии для {dst_alias}"))?;
            fileops::copy_remote_to_remote(
                src_session.sftp(),
                src,
                dst_session.sftp(),
                dst,
                None,
                &cancel,
                noop,
            )
            .await
            .map_err(|e| e.to_string())?;
            if move_entry {
                src_session.sftp().remove_file(src).await.map_err(|e| e.to_string())?;
            }
        }
    }
    Ok(())
}

/// Событие прогресса передачи для frontend (эмитится через Tauri events).
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TransferProgressEvent {
    pub id: String,
    pub transferred: u64,
    pub total: Option<u64>,
}

impl TransferProgressEvent {
    #[must_use]
    pub fn new(id: String, progress: Progress) -> Self {
        Self {
            id,
            transferred: progress.transferred,
            total: progress.total,
        }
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
                "duoleaf-cmd-{tag}-{}-{:?}",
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

    #[test]
    fn local_list_and_mkdir_and_delete() {
        let td = TempDir::new("list");
        let sub = td.path.join("d");
        fs_local_mkdir(sub.to_string_lossy().into_owned()).unwrap();
        let entries = fs_local_list(td.path.to_string_lossy().into_owned()).unwrap();
        assert!(entries.iter().any(|e| e.name == "d" && e.is_dir()));

        fs_local_delete(sub.to_string_lossy().into_owned()).unwrap();
        let entries = fs_local_list(td.path.to_string_lossy().into_owned()).unwrap();
        assert!(!entries.iter().any(|e| e.name == "d"));
    }

    #[test]
    fn local_lstat_returns_entry() {
        let td = TempDir::new("lstat");
        let f = td.path.join("f.txt");
        std::fs::write(&f, b"hello").unwrap();
        let entry = fs_local_lstat(f.to_string_lossy().into_owned()).unwrap();
        assert_eq!(entry.name, "f.txt");
        assert_eq!(entry.size, Some(5));
    }

    #[test]
    fn local_lstat_missing_errors() {
        let err = fs_local_lstat("/nonexistent/duoleaf/xyz".into()).unwrap_err();
        assert!(!err.is_empty());
    }

    #[test]
    fn local_create_and_rename_file() {
        let td = TempDir::new("create");
        let f = td.path.join("a.txt");
        fs_local_create_file(f.to_string_lossy().into_owned()).unwrap();
        let g = td.path.join("b.txt");
        fs_local_rename(
            f.to_string_lossy().into_owned(),
            g.to_string_lossy().into_owned(),
        )
        .unwrap();
        assert!(g.exists());
        assert!(!f.exists());
    }

    #[test]
    fn local_write_text_creates_and_overwrites() {
        let td = TempDir::new("write-cmd");
        let f = td.path.join("note.txt");
        fs_local_write_text(f.to_string_lossy().into_owned(), "первая версия".into()).unwrap();
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "первая версия");
        fs_local_write_text(f.to_string_lossy().into_owned(), "вторая".into()).unwrap();
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "вторая");
    }

    #[test]
    fn local_write_text_error_maps_to_string() {
        let err =
            fs_local_write_text("/nonexistent/duoleaf/xyz/f.txt".into(), "x".into()).unwrap_err();
        assert!(!err.is_empty());
    }

    #[test]
    fn local_list_error_maps_to_string() {
        let err = fs_local_list("/nonexistent/duoleaf/xyz".into()).unwrap_err();
        assert!(!err.is_empty());
    }

    #[test]
    fn local_delete_guarded_rejects_root() {
        let err = fs_local_delete("/".into()).unwrap_err();
        assert!(!err.is_empty());
    }

    #[test]
    fn local_trash_moves_file_and_rejects_root() {
        let td = TempDir::new("trash-cmd");
        let f = td.path.join("f.txt");
        std::fs::write(&f, b"x").unwrap();
        fs_local_trash(f.to_string_lossy().into_owned()).unwrap();
        assert!(!f.exists());

        let err = fs_local_trash("/".into()).unwrap_err();
        assert!(!err.is_empty());
    }

    #[test]
    fn local_count_entries_counts_children() {
        let td = TempDir::new("count-cmd");
        std::fs::write(td.path.join("a"), b"x").unwrap();
        std::fs::write(td.path.join("b"), b"y").unwrap();
        let count = fs_local_count_entries(td.path.to_string_lossy().into_owned()).unwrap();
        assert_eq!(count, 2);
    }

    #[test]
    fn local_count_entries_error_maps_to_string() {
        let err = fs_local_count_entries("/nonexistent/duoleaf/xyz".into()).unwrap_err();
        assert!(!err.is_empty());
    }

    #[cfg(unix)]
    #[test]
    fn local_disk_usage_returns_some_on_unix() {
        let td = TempDir::new("disk-usage-cmd");
        let usage = fs_local_disk_usage(td.path.to_string_lossy().into_owned())
            .unwrap()
            .expect("Unix: statvfs даёт данные");
        assert!(usage.total_bytes > 0);
        assert!(usage.free_bytes <= usage.total_bytes);
    }

    #[cfg(unix)]
    #[test]
    fn local_disk_usage_error_maps_to_string() {
        let err = fs_local_disk_usage("/nonexistent/duoleaf/xyz".into()).unwrap_err();
        assert!(!err.is_empty());
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn local_disks_lists_root() {
        let disks = fs_local_disks().await.unwrap();
        assert!(disks.iter().any(|d| d.path == "/"));
    }

    #[cfg(not(unix))]
    #[test]
    fn local_disk_usage_none_on_non_unix() {
        let td = TempDir::new("disk-usage-cmd-nonunix");
        assert_eq!(
            fs_local_disk_usage(td.path.to_string_lossy().into_owned()).unwrap(),
            None
        );
    }

    #[test]
    fn local_view_text_file() {
        let td = TempDir::new("view");
        let f = td.path.join("t.txt");
        let mut file = std::fs::File::create(&f).unwrap();
        file.write_all(b"hello").unwrap();
        let content = fs_local_view(f.to_string_lossy().into_owned()).unwrap();
        assert_eq!(content, ViewContent::Text { text: "hello".into() });
    }

    #[test]
    fn home_dir_command() {
        // Может быть None в экзотическом окружении — не считаем провалом.
        let _ = fs_home_dir();
    }

    #[cfg(unix)]
    #[test]
    fn local_set_attrs_chmod() {
        use std::os::unix::fs::PermissionsExt;
        let td = TempDir::new("setattr");
        let f = td.path.join("f");
        let mut file = std::fs::File::create(&f).unwrap();
        file.write_all(b"x").unwrap();
        fs_local_set_attrs(
            f.to_string_lossy().into_owned(),
            AttrChange {
                mode: Some(0o600),
                ..AttrChange::default()
            },
        )
        .unwrap();
        let mode = std::fs::metadata(&f).unwrap().permissions().mode() & 0o7777;
        assert_eq!(mode, 0o600);
    }

    #[test]
    fn local_set_attrs_error_maps_to_string() {
        let err = fs_local_set_attrs(
            "/nonexistent/duoleaf/xyz".into(),
            AttrChange {
                mtime: Some(1),
                ..AttrChange::default()
            },
        )
        .unwrap_err();
        assert!(!err.is_empty());
    }

    #[cfg(unix)]
    #[test]
    fn local_read_link_command() {
        use std::os::unix::fs::symlink;
        let td = TempDir::new("readlink");
        let target = td.path.join("target");
        std::fs::File::create(&target).unwrap();
        let link = td.path.join("link");
        symlink(&target, &link).unwrap();
        let result = fs_local_read_link(link.to_string_lossy().into_owned()).unwrap();
        assert_eq!(result, target.to_string_lossy());
    }

    #[test]
    fn local_read_link_error() {
        assert!(fs_local_read_link("/not/a/link/xyz".into()).is_err());
    }

    #[test]
    fn progress_event_from_progress() {
        let ev = TransferProgressEvent::new(
            "op1".into(),
            Progress {
                transferred: 10,
                total: Some(100),
            },
        );
        assert_eq!(ev.id, "op1");
        assert_eq!(ev.transferred, 10);
        assert_eq!(ev.total, Some(100));
        let json = serde_json::to_string(&ev).unwrap();
        assert!(json.contains(r#""transferred":10"#));
    }
}
