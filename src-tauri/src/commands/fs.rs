//! Tauri-команды файловых операций и листинга (Фаза 4).
//!
//! Local-команды делегируют в `core::local_fs`/`core::viewer`; remote-команды —
//! в `TransportManager` (управляемое состояние). Тонкий слой: вся логика и её
//! тесты — в `core`.
//!
//! Ошибки отдаются структурой [`CommandError`] (код + технический текст), а не
//! голой строкой: код позволяет frontend-у показать переводимое сообщение
//! («Нет доступа») вместо дампа `io::Error` в локали ОС. Нормализация на
//! стороне frontend — `invokeFs` в `src/services/fs.ts`.

use std::path::PathBuf;
use std::sync::Arc;

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::sync::Mutex;
use tokio_util::sync::CancellationToken;

use crate::core::attrs::AttrChange;
use crate::core::disk_usage::DiskUsage;
use crate::core::fileops;
use crate::core::fs_error::CommandError;
use crate::core::local_fs;
use crate::core::local_fs::disks::MountPoint;
use crate::core::sftp_native::entry::FileEntry;
use crate::core::sftp_native::transfer::Progress;
use crate::core::ssh_transport::{reject_unknown_policy, trust_all_policy};
use crate::core::transport_manager::{PasswordProvider, TransportManager};
use crate::core::viewer::{self, ViewContent, DEFAULT_VIEW_LIMIT};
use tauri::Emitter;

/// Управляемое состояние приложения: менеджер remote-сессий.
pub struct AppState {
    pub manager: Arc<TransportManager>,
    /// Пул и файловый сервис телефонов, подключённых по USB/MTP.
    pub mtp: Arc<crate::core::mtp::MtpService>,
    /// Активные передачи с их токенами отмены (по id операции).
    pub transfers: Mutex<std::collections::HashMap<String, CancellationToken>>,
    /// Активные поиски с их токенами отмены (по id операции).
    pub searches: Mutex<std::collections::HashMap<String, CancellationToken>>,
    /// Активные фоновые подсчёты размера директории с их токенами отмены (по
    /// id операции) — диалог свойств, аналогично `searches`.
    pub dir_sizes: Mutex<std::collections::HashMap<String, CancellationToken>>,
    /// Активные подключения к remote-хостам с их токенами отмены (по id
    /// операции фронтенда) — кнопка «Отмена» в бейдже «Подключение к {alias}…».
    pub connects: Mutex<std::collections::HashMap<String, Arc<CancellationToken>>>,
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
            mtp: Arc::new(crate::core::mtp::MtpService::new(Arc::new(
                crate::core::mtp::MtpPool::new(),
            ))),
            transfers: Mutex::new(std::collections::HashMap::new()),
            searches: Mutex::new(std::collections::HashMap::new()),
            dir_sizes: Mutex::new(std::collections::HashMap::new()),
            connects: Mutex::new(std::collections::HashMap::new()),
        })
    }

    /// Регистрирует токен отмены активной передачи.
    pub(crate) async fn register_transfer(&self, id: &str, cancel: CancellationToken) {
        self.transfers.lock().await.insert(id.to_owned(), cancel);
    }

    /// Удаляет регистрацию завершённой передачи.
    pub(crate) async fn unregister_transfer(&self, id: &str) {
        self.transfers.lock().await.remove(id);
    }
}

/// Строит throttled-колбэк, публикующий прогресс передачи в frontend.
///
/// USB/SFTP отдают данные 32–64 КиБ чанками; без порога на большой файл
/// приходят тысячи событий. Событие также всегда отдаётся на завершении.
fn transfer_progress_callback<'a, R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
    operation_id: &str,
) -> impl FnMut(Progress) + 'a {
    let app = app.clone();
    let operation_id = operation_id.to_owned();
    let mut last_emitted = 0u64;

    move |progress: Progress| {
        let complete = progress.total == Some(progress.transferred);
        if progress.transferred.saturating_sub(last_emitted) < 64 * 1024 && !complete {
            return;
        }
        last_emitted = progress.transferred;
        let _ = app.emit(
            "transfer://progress",
            TransferProgressEvent::new(operation_id.clone(), progress),
        );
    }
}

// ── Local commands ───────────────────────────────────────────────────────────

/// Листинг локальной директории.
#[tauri::command]
pub fn fs_local_list(path: String) -> Result<Vec<FileEntry>, CommandError> {
    local_fs::list_dir(&PathBuf::from(path)).map_err(CommandError::from_err)
}

/// Метаданные одной локальной записи без следования по симлинку (для диалога
/// свойств, открытого не из листинга панели — напр. по результату поиска).
#[tauri::command]
pub fn fs_local_lstat(path: String) -> Result<FileEntry, CommandError> {
    local_fs::lstat(&PathBuf::from(path)).map_err(CommandError::from_err)
}

/// Считает количество записей в локальной директории (для колонки «Размер»
/// у директорий в UI). Вызывается лениво, по требованию для видимой строки —
/// не при обычном листинге.
#[tauri::command]
pub fn fs_local_count_entries(path: String) -> Result<u64, CommandError> {
    local_fs::count_entries(&PathBuf::from(path)).map_err(CommandError::from_err)
}

/// Свободное/общее место на локальной ФС, содержащей `path` (показатель в
/// шапке панели). `Ok(None)` — ФС/платформа не предоставляют статистику
/// (Windows-деградация); `Err` — реальный сбой (напр. путь не существует).
#[tauri::command]
pub fn fs_local_disk_usage(path: String) -> Result<Option<DiskUsage>, CommandError> {
    local_fs::disk_usage(&PathBuf::from(path)).map_err(CommandError::from_err)
}

/// Проверяет право на запись в локальную директорию — для UI-гейтинга кнопок
/// удаления/переименования (они разрешаются ядром по правам **родительской**
/// директории, а не самой записи). Sticky-bit не интерпретируется здесь:
/// наружу отдаются сырые данные, сравнение с uid конкретной записи делает
/// frontend (`lib/writeAccess.ts`).
///
/// На не-Unix (Windows) возвращает permissive-результат — кнопки не гейтятся
/// (uid/gid/mode неприменимы, см. AGENTS.md). Для remote-источников команда не
/// вызывается вовсе: SFTP не даёт numeric uid текущего пользователя.
#[tauri::command]
pub fn fs_local_check_write_access(
    path: String,
) -> Result<local_fs::write_access::DirWriteCheck, CommandError> {
    local_fs::write_access::check_write_access(&PathBuf::from(path)).map_err(CommandError::from_err)
}

/// Перечисляет диски/точки монтирования локальной ФС (для селектора дисков
/// панели). Windows — логические диски; Linux — точки монтирования из
/// `/proc/mounts` плюс ещё не смонтированные разделы с ФС, обнаруженные через
/// UDisks2 (D-Bus); прочие Unix — корень `/`.
#[tauri::command]
pub async fn fs_local_disks() -> Result<Vec<MountPoint>, CommandError> {
    local_fs::disks::list_disks()
        .await
        .map_err(CommandError::from_err)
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
pub async fn fs_mount_disk(device: String) -> Result<String, CommandError> {
    local_fs::disks::mount_disk(&device)
        .await
        .map_err(CommandError::from_err)
}

/// Размонтирует ранее подключённый локальный диск (пункт «Размонтировать»
/// контекстного меню селектора дисков) через UDisks2.
///
/// Поддерживается только на Linux (UDisks2). На прочих ОС/при сбое D-Bus
/// (демон недоступен, диск занят, устройство исчезло) возвращает ошибку —
/// ожидаемый (не крашащий) сбой, UI показывает как предупреждение (см.
/// AGENTS.md).
#[tauri::command]
pub async fn fs_unmount_disk(device: String) -> Result<(), CommandError> {
    local_fs::disks::unmount_disk(&device)
        .await
        .map_err(CommandError::from_err)
}

/// Создаёт локальную директорию.
#[tauri::command]
pub fn fs_local_mkdir(path: String) -> Result<(), CommandError> {
    local_fs::mkdir(&PathBuf::from(path)).map_err(CommandError::from_err)
}

/// Создаёт пустой локальный файл.
#[tauri::command]
pub fn fs_local_create_file(path: String) -> Result<(), CommandError> {
    local_fs::create_file(&PathBuf::from(path)).map_err(CommandError::from_err)
}

/// Создаёт символическую ссылку `link_path`, указывающую на `source_path`.
///
/// Ссылка на директорию создаётся как ссылка на директорию (Windows
/// требует различать типы; на Unix тип ссылки не различается). Цель
/// `source_path` может не существовать — ядро допускает «висячие» ссылки,
/// но проверка выполняется, чтобы опечатки в пути давали явную ошибку, а не
/// молча создали битую ссылку.
#[tauri::command]
pub fn fs_symlink_create(source_path: String, link_path: String) -> Result<(), CommandError> {
    let source = PathBuf::from(&source_path);
    let link = PathBuf::from(&link_path);
    if link.exists() {
        return Err(CommandError::other(format!(
            "Ссылка уже существует: {link_path}"
        )));
    }
    // Явная ошибка на несуществующую цель — иначе опечатка в пути создаст
    // молча битую ссылку.
    source
        .symlink_metadata()
        .map_err(|e| {
            CommandError::other(format!("Цель ссылки недоступна: {source_path}: {e}"))
        })?;
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(&source, &link).map_err(CommandError::from_err)
    }
    #[cfg(windows)]
    {
        // Windows различает типы ссылок — по метаданным цели (без следования
        // по самой ссылке).
        let target_is_dir = source
            .symlink_metadata()
            .map(|m| m.is_dir())
            .unwrap_or(false);
        if target_is_dir {
            std::os::windows::fs::symlink_dir(&source, &link).map_err(CommandError::from_err)
        } else {
            std::os::windows::fs::symlink_file(&source, &link).map_err(CommandError::from_err)
        }
    }
}

/// Атомарно записывает текстовое содержимое в локальный файл (сохранение из
/// редактора F4). Перезаписывает существующий файл через temp + rename, сохраняя
/// его права (см. `local_fs::write_text`).
#[tauri::command]
pub fn fs_local_write_text(path: String, contents: String) -> Result<(), CommandError> {
    local_fs::write_text(&PathBuf::from(path), &contents).map_err(CommandError::from_err)
}

/// Атомарно записывает бинарные байты в локальный файл (приёмник копий из
/// устройства: fetch через Tauri-IPC приходит как `Vec<u8>`, см.
/// `duoleaf_link_fetch_device_file`).
#[tauri::command]
pub fn fs_local_write_bytes(path: String, contents: Vec<u8>) -> Result<(), CommandError> {
    local_fs::write_bytes(&PathBuf::from(path), &contents).map_err(CommandError::from_err)
}

/// Переименовывает локальную запись.
#[tauri::command]
pub fn fs_local_rename(from: String, to: String) -> Result<(), CommandError> {
    local_fs::rename(&PathBuf::from(from), &PathBuf::from(to)).map_err(CommandError::from_err)
}

/// Удаляет локальную запись с защитой корня/дома.
#[tauri::command]
pub fn fs_local_delete(path: String) -> Result<(), CommandError> {
    let home = local_fs::home_dir();
    fileops::delete_local_guarded(&PathBuf::from(path), home.as_deref())
        .map_err(CommandError::from_err)
}

/// Перемещает локальную запись в системную корзину (с защитой корня/дома).
///
/// На платформах/окружениях без поддержки корзины (напр. Linux без
/// freedesktop-совместимого DE) возвращает ошибку — UI должен показать её как
/// предупреждение и предложить безвозвратное удаление, а не падать.
#[tauri::command]
pub fn fs_local_trash(path: String) -> Result<(), CommandError> {
    let home = local_fs::home_dir();
    fileops::trash_local_guarded(&PathBuf::from(path), home.as_deref())
        .map_err(CommandError::from_err)
}

/// Возвращает домашнюю директорию (стартовый путь панели).
#[tauri::command]
pub fn fs_home_dir() -> Option<String> {
    local_fs::home_dir().map(|p| p.to_string_lossy().into_owned())
}

/// Возвращает имя текущего ОС-пользователя — инфо-индикатор `UserSelector`
/// на local-источнике (см. `local_fs::username`).
#[tauri::command]
pub fn fs_local_username() -> Option<String> {
    local_fs::username()
}

/// Просмотр локального файла (F3).
#[tauri::command]
pub fn fs_local_view(path: String) -> Result<ViewContent, CommandError> {
    viewer::view_local(&PathBuf::from(path), DEFAULT_VIEW_LIMIT).map_err(CommandError::from_err)
}

/// Применяет изменение атрибутов к локальному файлу (chmod/chown/utimes).
///
/// На Windows uid/gid/mode деградируют (см. `local_fs::set_attributes`).
#[tauri::command]
pub fn fs_local_set_attrs(path: String, change: AttrChange) -> Result<(), CommandError> {
    local_fs::set_attributes(&PathBuf::from(path), &change).map_err(CommandError::from_err)
}

/// Читает цель локального симлинка (для диалога свойств).
#[tauri::command]
pub fn fs_local_read_link(path: String) -> Result<String, CommandError> {
    std::fs::read_link(&path)
        .map(|p| p.to_string_lossy().into_owned())
        .map_err(CommandError::from_err)
}

// ── Remote commands ──────────────────────────────────────────────────────────

/// Провайдер пароля из keychain для указанного alias.
fn keychain_password_provider() -> PasswordProvider {
    use crate::security::{KeyringStore, PasswordStore};
    Arc::new(|alias: &str| KeyringStore::default().get_password(alias).ok())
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
/// пользователя в UI); иначе неизвестные ключи отклоняются. `user`, если
/// задан, переопределяет SSH-пользователя сессии (см. `ssh_connect`) — панель
/// с активным `UserSelector`-переключением обязана листить директорию именно
/// той сессией, что показывает пользователю, а не дефолтной сессией alias.
#[tauri::command]
pub async fn fs_remote_list(
    state: tauri::State<'_, AppState>,
    alias: String,
    path: String,
    trust_unknown: bool,
    user: Option<String>,
) -> Result<Vec<FileEntry>, CommandError> {
    let policy = if trust_unknown {
        trust_all_policy()
    } else {
        reject_unknown_policy()
    };
    let provider = keychain_password_provider();
    let session = state
        .manager
        .connect(&alias, user.as_deref(), policy, &provider)
        .await
        // Сбой подключения (хост не найден, аутентификация, host-key) — не
        // файловая ошибка: кода из набора `FsErrorCode` у неё нет, а её
        // собственный текст и есть содержательное сообщение для пользователя.
        .map_err(|e| CommandError::other(e.to_string()))?;
    session
        .sftp()
        .list_dir(&path)
        .await
        .map_err(CommandError::from_err)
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
    user: Option<String>,
) -> Result<FileEntry, CommandError> {
    let session = state
        .manager
        .get(&alias, user.as_deref())
        .await
        .ok_or_else(|| CommandError::other(format!("нет активной сессии для {alias}")))?;
    session
        .sftp()
        .lstat(&path)
        .await
        .map_err(CommandError::from_err)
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
    user: Option<String>,
) -> Result<String, CommandError> {
    let session = state
        .manager
        .get(&alias, user.as_deref())
        .await
        .ok_or_else(|| CommandError::other(format!("нет активной сессии для {alias}")))?;
    session
        .sftp()
        .canonicalize(".")
        .await
        .map_err(CommandError::from_err)
}

/// Считает количество записей в remote-директории по SFTP (для колонки
/// «Размер» у директорий в UI). Требует уже открытой сессии (после
/// `fs_remote_list`) — вызывается лениво, по требованию для видимой строки.
#[tauri::command]
pub async fn fs_remote_count_entries(
    state: tauri::State<'_, AppState>,
    alias: String,
    path: String,
    user: Option<String>,
) -> Result<u64, CommandError> {
    let session = state
        .manager
        .get(&alias, user.as_deref())
        .await
        .ok_or_else(|| CommandError::other(format!("нет активной сессии для {alias}")))?;
    session
        .sftp()
        .count_entries(&path)
        .await
        .map_err(CommandError::from_err)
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
    user: Option<String>,
) -> Result<Option<DiskUsage>, CommandError> {
    let session = state
        .manager
        .get(&alias, user.as_deref())
        .await
        .ok_or_else(|| CommandError::other(format!("нет активной сессии для {alias}")))?;
    session
        .sftp()
        .disk_usage(&path)
        .await
        .map_err(CommandError::from_err)
}

/// Создаёт remote-директорию.
#[tauri::command]
pub async fn fs_remote_mkdir(
    state: tauri::State<'_, AppState>,
    alias: String,
    path: String,
    user: Option<String>,
) -> Result<(), CommandError> {
    let session = state
        .manager
        .get(&alias, user.as_deref())
        .await
        .ok_or_else(|| CommandError::other(format!("нет активной сессии для {alias}")))?;
    session
        .sftp()
        .mkdir(&path)
        .await
        .map_err(CommandError::from_err)
}

/// Переименовывает remote-запись.
#[tauri::command]
pub async fn fs_remote_rename(
    state: tauri::State<'_, AppState>,
    alias: String,
    from: String,
    to: String,
    user: Option<String>,
) -> Result<(), CommandError> {
    let session = state
        .manager
        .get(&alias, user.as_deref())
        .await
        .ok_or_else(|| CommandError::other(format!("нет активной сессии для {alias}")))?;
    session
        .sftp()
        .rename(&from, &to)
        .await
        .map_err(CommandError::from_err)
}

/// Удаляет remote-файл или директорию.
#[tauri::command]
pub async fn fs_remote_delete(
    state: tauri::State<'_, AppState>,
    alias: String,
    path: String,
    is_dir: bool,
    user: Option<String>,
) -> Result<(), CommandError> {
    let session = state
        .manager
        .get(&alias, user.as_deref())
        .await
        .ok_or_else(|| CommandError::other(format!("нет активной сессии для {alias}")))?;
    if is_dir {
        // Рекурсивное удаление необратимо: корень сервера и пути с
        // псевдо-компонентами (`.`/`..`/`~`) запрещены явно.
        if is_unsafe_remote_delete_target(&path) {
            return Err(CommandError::other(
                "удаление корня или небезопасного пути на remote запрещено",
            ));
        }
        session
            .sftp()
            .remove_dir_all(&path)
            .await
            .map_err(CommandError::from_err)
    } else {
        session
            .sftp()
            .remove_file(&path)
            .await
            .map_err(CommandError::from_err)
    }
}

/// Пути, которые запрещено удалять рекурсивно на remote: корень ФС сервера
/// (`/`), пустой путь и пути с опасными последними компонентами. Вызывается
/// только для директорий; обычные файлы удаляются через `remove_file`, где
/// несуществующая цель даёт честную ошибку сервера без риска снести дерево.
fn is_unsafe_remote_delete_target(path: &str) -> bool {
    let trimmed = path.trim_end_matches('/');
    let last = trimmed.rsplit('/').next().unwrap_or("");
    trimmed.is_empty()
        || trimmed == "~"
        || trimmed == "."
        || trimmed == ".."
        || last == "."
        || last == ".."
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
    user: Option<String>,
) -> Result<(), CommandError> {
    let session = state
        .manager
        .get(&alias, user.as_deref())
        .await
        .ok_or_else(|| CommandError::other(format!("нет активной сессии для {alias}")))?;
    session
        .sftp()
        .set_attributes(&path, &change)
        .await
        .map_err(CommandError::from_err)
}

/// Читает цель remote-симлинка (для диалога свойств).
#[tauri::command]
pub async fn fs_remote_read_link(
    state: tauri::State<'_, AppState>,
    alias: String,
    path: String,
    user: Option<String>,
) -> Result<String, CommandError> {
    let session = state
        .manager
        .get(&alias, user.as_deref())
        .await
        .ok_or_else(|| CommandError::other(format!("нет активной сессии для {alias}")))?;
    session
        .sftp()
        .read_link(&path)
        .await
        .map_err(CommandError::from_err)
}

/// Читает remote-файл для просмотрщика F3 (аналог `fs_local_view`).
///
/// Требует уже открытой сессии (после `fs_remote_list`/`search_start`),
/// аналогично `fs_remote_lstat`. Лимит размера и классификация — в
/// `SftpClient::view_file`.
#[tauri::command]
pub async fn fs_remote_view(
    state: tauri::State<'_, AppState>,
    alias: String,
    path: String,
    user: Option<String>,
) -> Result<ViewContent, CommandError> {
    let session = state
        .manager
        .get(&alias, user.as_deref())
        .await
        .ok_or_else(|| CommandError::other(format!("нет активной сессии для {alias}")))?;
    session
        .sftp()
        .view_file(&path, DEFAULT_VIEW_LIMIT)
        .await
        .map_err(CommandError::from_err)
}

/// Отменяет активную передачу по id.
#[tauri::command]
pub async fn fs_cancel_transfer(
    state: tauri::State<'_, AppState>,
    id: String,
) -> Result<(), CommandError> {
    if let Some(token) = state.transfers.lock().await.get(&id) {
        token.cancel();
    }
    Ok(())
}

/// Отключает remote-сессию.
#[tauri::command]
pub async fn fs_disconnect(
    state: tauri::State<'_, AppState>,
    alias: String,
) -> Result<bool, CommandError> {
    Ok(state.manager.disconnect(&alias).await)
}

/// Спецификация конечной точки копирования из frontend.
#[derive(Debug, Clone, PartialEq, Eq, serde::Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "lowercase",
    rename_all_fields = "camelCase"
)]
pub enum EndpointSpec {
    /// Локальный путь к файлу.
    Local { path: String },
    /// Remote-путь по alias. `user` — эффективный SSH-пользователь сессии
    /// (см. `ssh_connect`/`TransportManager` — составной ключ пула);
    /// `None` — сессия по умолчанию (без `UserSelector`-override).
    Remote {
        alias: String,
        path: String,
        #[serde(default)]
        user: Option<String>,
    },
    /// Хранилище телефона по USB/MTP.
    Mtp {
        device_id: String,
        storage_id: u32,
        path: String,
    },
}

/// Копирует (или перемещает) один файл между конечными точками. Поддерживает
/// все 4 направления; remote↔remote идёт транзитом через локаль без записи на
/// диск. Директории в MVP не рекурсируются на уровне команды (UI обходит).
#[tauri::command]
pub async fn fs_copy_entry(
    state: tauri::State<'_, AppState>,
    app: tauri::AppHandle,
    from: EndpointSpec,
    to: EndpointSpec,
    move_entry: bool,
    operation_id: Option<String>,
) -> Result<(), CommandError> {
    let operation_id = operation_id.unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
    let cancel = CancellationToken::new();
    state.register_transfer(&operation_id, cancel.clone()).await;
    let mut progress = transfer_progress_callback(&app, &operation_id);

    let result_future = async {
        match (&from, &to) {
            (EndpointSpec::Local { path: src }, EndpointSpec::Local { path: dst }) => {
                let (src, dst) = (PathBuf::from(src), PathBuf::from(dst));
                if move_entry {
                    fileops::move_local_to_local(&src, &dst, &cancel, &mut progress)
                        .await
                        .map_err(CommandError::from_err)?;
                } else {
                    fileops::copy_local_to_local(&src, &dst, &cancel, &mut progress)
                        .await
                        .map_err(CommandError::from_err)?;
                }
            }
            (
                EndpointSpec::Mtp {
                    device_id,
                    storage_id,
                    path: src,
                },
                EndpointSpec::Local { path: dst },
            ) => {
                let mut destination = tokio::fs::File::create(PathBuf::from(dst))
                    .await
                    .map_err(CommandError::from_err)?;
                let mut mtp_progress =
                    |transferred, total| progress(Progress { transferred, total });
                state
                    .mtp
                    .download_file_to(
                        device_id,
                        *storage_id,
                        src,
                        &mut destination,
                        &cancel,
                        &mut mtp_progress,
                    )
                    .await?;
                if move_entry {
                    state.mtp.delete(device_id, *storage_id, src).await?;
                }
            }
            (
                EndpointSpec::Local { path: src },
                EndpointSpec::Mtp {
                    device_id,
                    storage_id,
                    path: dst,
                },
            ) => {
                let mut source = tokio::fs::File::open(PathBuf::from(src))
                    .await
                    .map_err(CommandError::from_err)?;
                let total_size = source
                    .metadata()
                    .await
                    .ok()
                    .map(|meta| meta.len())
                    .ok_or_else(|| {
                        CommandError::other("не удалось определить размер файла для MTP")
                    })?;
                let mut mtp_progress =
                    |transferred, total| progress(Progress { transferred, total });
                state
                    .mtp
                    .upload_file_from(
                        device_id,
                        *storage_id,
                        dst,
                        total_size,
                        &mut source,
                        &cancel,
                        &mut mtp_progress,
                    )
                    .await?;
                if move_entry {
                    tokio::fs::remove_file(PathBuf::from(src))
                        .await
                        .map_err(CommandError::from_err)?;
                }
            }
            (
                EndpointSpec::Local { path: src },
                EndpointSpec::Remote {
                    alias,
                    path: dst,
                    user,
                },
            ) => {
                let session = state
                    .manager
                    .get(alias, user.as_deref())
                    .await
                    .ok_or_else(|| {
                        CommandError::other(format!("нет активной сессии для {alias}"))
                    })?;
                fileops::copy_local_to_remote(
                    session.sftp(),
                    &PathBuf::from(src),
                    dst,
                    None,
                    &cancel,
                    &mut progress,
                )
                .await
                .map_err(CommandError::from_err)?;
                if move_entry {
                    std::fs::remove_file(src).map_err(CommandError::from_err)?;
                }
            }
            (
                EndpointSpec::Remote {
                    alias,
                    path: src,
                    user,
                },
                EndpointSpec::Local { path: dst },
            ) => {
                let session = state
                    .manager
                    .get(alias, user.as_deref())
                    .await
                    .ok_or_else(|| {
                        CommandError::other(format!("нет активной сессии для {alias}"))
                    })?;
                fileops::copy_remote_to_local(
                    session.sftp(),
                    src,
                    &PathBuf::from(dst),
                    &cancel,
                    &mut progress,
                )
                .await
                .map_err(CommandError::from_err)?;
                if move_entry {
                    session
                        .sftp()
                        .remove_file(src)
                        .await
                        .map_err(CommandError::from_err)?;
                }
            }
            (
                EndpointSpec::Remote {
                    alias,
                    path: src,
                    user,
                },
                EndpointSpec::Mtp {
                    device_id,
                    storage_id,
                    path: dst,
                },
            ) => {
                let session = state
                    .manager
                    .get(alias, user.as_deref())
                    .await
                    .ok_or_else(|| {
                        CommandError::other(format!("нет активной сессии для {alias}"))
                    })?;
                let mut source = session
                    .sftp()
                    .open_for_read(src)
                    .await
                    .map_err(CommandError::from_err)?;
                let total_size = source.metadata().await.ok().and_then(|meta| meta.size);
                let mut mtp_progress =
                    |transferred, total| progress(Progress { transferred, total });
                match total_size {
                    Some(total_size) => {
                        state
                            .mtp
                            .upload_file_from(
                                device_id,
                                *storage_id,
                                dst,
                                total_size,
                                &mut source,
                                &cancel,
                                &mut mtp_progress,
                            )
                            .await?;
                    }
                    None => {
                        let mut bytes = Vec::new();
                        source
                            .read_to_end(&mut bytes)
                            .await
                            .map_err(CommandError::from_err)?;
                        state
                            .mtp
                            .upload_file(device_id, *storage_id, dst, bytes)
                            .await?;
                    }
                }
                if move_entry {
                    session
                        .sftp()
                        .remove_file(src)
                        .await
                        .map_err(CommandError::from_err)?;
                }
            }
            (
                EndpointSpec::Mtp {
                    device_id,
                    storage_id,
                    path: src,
                },
                EndpointSpec::Remote {
                    alias,
                    path: dst,
                    user,
                },
            ) => {
                let session = state
                    .manager
                    .get(alias, user.as_deref())
                    .await
                    .ok_or_else(|| {
                        CommandError::other(format!("нет активной сессии для {alias}"))
                    })?;
                let mut destination = session
                    .sftp()
                    .create_for_write(dst, None)
                    .await
                    .map_err(CommandError::from_err)?;
                let mut mtp_progress =
                    |transferred, total| progress(Progress { transferred, total });
                state
                    .mtp
                    .download_file_to(
                        device_id,
                        *storage_id,
                        src,
                        &mut destination,
                        &cancel,
                        &mut mtp_progress,
                    )
                    .await?;
                destination
                    .shutdown()
                    .await
                    .map_err(CommandError::from_err)?;
                if move_entry {
                    state.mtp.delete(device_id, *storage_id, src).await?;
                }
            }
            (
                EndpointSpec::Mtp {
                    device_id: src_device,
                    storage_id: src_storage,
                    path: src,
                },
                EndpointSpec::Mtp {
                    device_id: dst_device,
                    storage_id: dst_storage,
                    path: dst,
                },
            ) => {
                let bytes = state
                    .mtp
                    .download_file(src_device, *src_storage, src)
                    .await?;
                state
                    .mtp
                    .upload_file(dst_device, *dst_storage, dst, bytes)
                    .await?;
                if move_entry {
                    state.mtp.delete(src_device, *src_storage, src).await?;
                }
            }
            (
                EndpointSpec::Remote {
                    alias: src_alias,
                    path: src,
                    user: src_user,
                },
                EndpointSpec::Remote {
                    alias: dst_alias,
                    path: dst,
                    user: dst_user,
                },
            ) => {
                let src_session = state
                    .manager
                    .get(src_alias, src_user.as_deref())
                    .await
                    .ok_or_else(|| {
                        CommandError::other(format!("нет активной сессии для {src_alias}"))
                    })?;
                let dst_session = state
                    .manager
                    .get(dst_alias, dst_user.as_deref())
                    .await
                    .ok_or_else(|| {
                        CommandError::other(format!("нет активной сессии для {dst_alias}"))
                    })?;
                fileops::copy_remote_to_remote(
                    src_session.sftp(),
                    src,
                    dst_session.sftp(),
                    dst,
                    None,
                    &cancel,
                    &mut progress,
                )
                .await
                .map_err(CommandError::from_err)?;
                if move_entry {
                    src_session
                        .sftp()
                        .remove_file(src)
                        .await
                        .map_err(CommandError::from_err)?;
                }
            }
        }
        Ok(())
    };
    let result = result_future.await;
    state.unregister_transfer(&operation_id).await;
    result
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
    use crate::core::fs_error::FsErrorCode;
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
        assert_eq!(err.code, FsErrorCode::NotFound);
        assert!(!err.message.is_empty(), "техдетали сохраняются");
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
    fn local_write_text_error_maps_to_code() {
        let err =
            fs_local_write_text("/nonexistent/duoleaf/xyz/f.txt".into(), "x".into()).unwrap_err();
        assert_eq!(err.code, FsErrorCode::NotFound);
    }

    #[test]
    fn local_list_error_maps_to_code() {
        let err = fs_local_list("/nonexistent/duoleaf/xyz".into()).unwrap_err();
        assert_eq!(err.code, FsErrorCode::NotFound);
    }

    /// Реальный сценарий из баг-репорта: листинг директории без права чтения
    /// (аналог `/root` под обычным пользователем) должен давать код
    /// `permissionDenied`, а не строку `ошибка ввода-вывода: … (os error 13)`.
    #[cfg(unix)]
    #[test]
    fn local_list_without_read_permission_is_permission_denied() {
        use std::os::unix::fs::PermissionsExt;

        let td = TempDir::new("no-read");
        let closed = td.path.join("closed");
        std::fs::create_dir(&closed).unwrap();
        std::fs::set_permissions(&closed, std::fs::Permissions::from_mode(0o000)).unwrap();

        let result = fs_local_list(closed.to_string_lossy().into_owned());
        if nix::unistd::Uid::effective().is_root() {
            // root обходит permission bits (CAP_DAC_OVERRIDE) — листинг
            // успешен, и это корректное поведение ядра, а не провал теста.
            let entries = result.expect("root читает директорию без прав");
            assert!(entries.is_empty(), "директория пуста");
        } else {
            let err = result.expect_err("обычный пользователь не читает mode 000");
            assert_eq!(err.code, FsErrorCode::PermissionDenied);
        }
        // Восстанавливаем права, иначе TempDir::drop не сможет удалить каталог.
        std::fs::set_permissions(&closed, std::fs::Permissions::from_mode(0o700)).unwrap();
    }

    #[test]
    fn local_delete_guarded_rejects_root() {
        let err = fs_local_delete("/".into()).unwrap_err();
        // Защита приложения, а не отказ ОС: код `Other`, а осмысленное
        // сообщение должно дойти до пользователя как есть.
        assert_eq!(err.code, FsErrorCode::Other);
        assert!(err.message.contains("удаление корневой"));
    }

    #[test]
    fn local_trash_moves_file_and_rejects_root() {
        let td = TempDir::new("trash-cmd");
        let f = td.path.join("f.txt");
        std::fs::write(&f, b"x").unwrap();
        fs_local_trash(f.to_string_lossy().into_owned()).unwrap();
        assert!(!f.exists());

        let err = fs_local_trash("/".into()).unwrap_err();
        assert_eq!(err.code, FsErrorCode::Other);
        assert!(err.message.contains("корзину корневой"));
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
    fn local_count_entries_error_maps_to_code() {
        let err = fs_local_count_entries("/nonexistent/duoleaf/xyz".into()).unwrap_err();
        assert_eq!(err.code, FsErrorCode::NotFound);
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
    fn local_disk_usage_error_maps_to_code() {
        let err = fs_local_disk_usage("/nonexistent/duoleaf/xyz".into()).unwrap_err();
        assert_eq!(err.code, FsErrorCode::NotFound);
    }

    #[test]
    fn local_check_write_access_on_writable_dir() {
        let td = TempDir::new("write-access-cmd");
        let check = fs_local_check_write_access(td.path.to_string_lossy().into_owned()).unwrap();
        assert!(check.writable);
        assert!(!check.sticky);
    }

    #[cfg(unix)]
    #[test]
    fn local_check_write_access_error_maps_to_code() {
        // Несуществующий путь — реальный сбой, а не permissive-деградация.
        let err = fs_local_check_write_access("/nonexistent/duoleaf/xyz".into()).unwrap_err();
        assert_eq!(err.code, FsErrorCode::NotFound);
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
        assert_eq!(
            content,
            ViewContent::Text {
                text: "hello".into()
            }
        );
    }

    #[test]
    fn endpoint_spec_accepts_mtp_camel_case() {
        let value = serde_json::json!({
            "kind": "mtp",
            "deviceId": "mtp-one",
            "storageId": 2,
            "path": "/DCIM/photo.jpg"
        });
        let endpoint: EndpointSpec = serde_json::from_value(value).unwrap();
        assert_eq!(
            endpoint,
            EndpointSpec::Mtp {
                device_id: "mtp-one".into(),
                storage_id: 2,
                path: "/DCIM/photo.jpg".into()
            }
        );
    }

    #[test]
    fn home_dir_command() {
        // Может быть None в экзотическом окружении — не считаем провалом.
        let _ = fs_home_dir();
    }

    #[test]
    fn local_username_command() {
        // Может быть None в экзотическом окружении — не считаем провалом.
        let _ = fs_local_username();
    }

    #[cfg(unix)]
    #[test]
    fn symlink_create_and_errors() {
        let td = TempDir::new("symlink-create");
        let target = td.path.join("orig.txt");
        std::fs::write(&target, b"data").unwrap();
        let link = td.path.join("link.txt");

        fs_symlink_create(
            target.to_string_lossy().into_owned(),
            link.to_string_lossy().into_owned(),
        )
        .unwrap();
        assert_eq!(std::fs::read_link(&link).unwrap(), target);

        // Повторное создание по занятому пути — явная ошибка.
        let err = fs_symlink_create(
            target.to_string_lossy().into_owned(),
            link.to_string_lossy().into_owned(),
        )
        .unwrap_err();
        assert!(err.to_string().contains("уже существует"));

        // Несуществующая цель — явная ошибка (не молча битая ссылка).
        let err2 = fs_symlink_create(
            td.path.join("missing").to_string_lossy().into_owned(),
            td.path.join("link2.txt").to_string_lossy().into_owned(),
        )
        .unwrap_err();
        let msg = err2.to_string().to_lowercase();
        assert!(
            msg.contains("недоступна") || msg.contains("no such file"),
            "неожиданное сообщение: {msg}"
        );
        assert!(!td.path.join("link2.txt").exists());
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
    fn local_set_attrs_error_maps_to_code() {
        let err = fs_local_set_attrs(
            "/nonexistent/duoleaf/xyz".into(),
            AttrChange {
                mtime: Some(1),
                ..AttrChange::default()
            },
        )
        .unwrap_err();
        assert_eq!(err.code, FsErrorCode::NotFound);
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
        let err = fs_local_read_link("/not/a/link/xyz".into()).unwrap_err();
        assert_eq!(err.code, FsErrorCode::NotFound);
    }

    /// `fs_local_create_file` использует `create_new` — повтор даёт EEXIST.
    /// (`fs_local_mkdir` идемпотентен по `create_dir_all` и здесь не подходит.)
    #[test]
    fn local_create_file_existing_is_already_exists() {
        let td = TempDir::new("create-exists");
        let f = td.path.join("a.txt");
        fs_local_create_file(f.to_string_lossy().into_owned()).unwrap();
        let err = fs_local_create_file(f.to_string_lossy().into_owned()).unwrap_err();
        assert_eq!(err.code, FsErrorCode::AlreadyExists);
    }

    #[cfg(unix)]
    #[test]
    fn local_list_through_file_component_is_not_a_directory() {
        let td = TempDir::new("notdir");
        let f = td.path.join("f.txt");
        std::fs::write(&f, b"x").unwrap();
        let err = fs_local_list(f.join("inner").to_string_lossy().into_owned()).unwrap_err();
        assert_eq!(err.code, FsErrorCode::NotADirectory);
    }

    /// Переименование директории поверх НЕПУСТОЙ директории — ENOTEMPTY.
    #[cfg(unix)]
    #[test]
    fn local_rename_onto_non_empty_dir_is_directory_not_empty() {
        let td = TempDir::new("notempty");
        let src = td.path.join("src");
        std::fs::create_dir(&src).unwrap();
        let dst = td.path.join("dst");
        std::fs::create_dir(&dst).unwrap();
        std::fs::write(dst.join("inner"), b"x").unwrap();

        let err = fs_local_rename(
            src.to_string_lossy().into_owned(),
            dst.to_string_lossy().into_owned(),
        )
        .unwrap_err();
        assert_eq!(err.code, FsErrorCode::DirectoryNotEmpty);
    }

    /// Контракт границы Rust↔TS на уровне команды: реджект уходит на frontend
    /// как JSON `{code, message}` — форма, которую разбирает `invokeFs`.
    #[test]
    fn command_error_serializes_for_frontend() {
        let err = fs_local_list("/nonexistent/duoleaf/xyz".into()).unwrap_err();
        let json = serde_json::to_value(&err).unwrap();
        assert_eq!(json["code"], "notFound");
        assert!(json["message"].as_str().is_some_and(|m| !m.is_empty()));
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

    #[test]
    fn unsafe_remote_delete_targets_are_rejected() {
        // Корень, пустой путь, `~` и пути с псевдо-компонентами в хвосте.
        for unsafe_path in [
            "",
            "/",
            "//",
            "~",
            ".",
            "..",
            "/etc/..",
            "/home/user/.",
            "/srv/data///..",
        ] {
            assert!(
                is_unsafe_remote_delete_target(unsafe_path),
                "{unsafe_path:?} должен считаться небезопасной целью"
            );
        }
        // Обычные пути (в т.ч. с хвостовыми слэшами и `~` внутри) безопасны.
        for safe_path in [
            "/home/user/project",
            "/srv/data/",
            "/tmp/~user",
            "/a/.config",
            "relative/dir",
        ] {
            assert!(
                !is_unsafe_remote_delete_target(safe_path),
                "{safe_path:?} должен считаться безопасной целью"
            );
        }
    }
}
