//! Тонкие Tauri-команды для телефона по USB (MTP).

use crate::commands::fs::AppState;
use crate::core::disk_usage::DiskUsage;
use crate::core::fs_error::CommandError;
use crate::core::mtp::{DirWriteCheck, MtpDeviceListing};
use crate::core::sftp_native::entry::FileEntry;
use crate::core::viewer::ViewContent;

/// Перечисляет подключённые MTP-устройства и их хранилища.
///
/// Недоступные устройства (напр. телефон занят Nautilus/gvfs) возвращаются
/// внутри листинга с кодом причины, а не ошибкой всей команды.
#[tauri::command]
pub async fn mtp_list_devices(
    state: tauri::State<'_, AppState>,
) -> Result<MtpDeviceListing, CommandError> {
    state.mtp.list_devices().await
}

/// Листинг директории на MTP-устройстве.
#[tauri::command]
pub async fn fs_mtp_list(
    state: tauri::State<'_, AppState>,
    device_id: String,
    storage_id: u32,
    path: String,
) -> Result<Vec<FileEntry>, CommandError> {
    state.mtp.list(&device_id, storage_id, &path).await
}

/// Количество записей в директории MTP.
#[tauri::command]
pub async fn fs_mtp_count_entries(
    state: tauri::State<'_, AppState>,
    device_id: String,
    storage_id: u32,
    path: String,
) -> Result<u64, CommandError> {
    state.mtp.count_entries(&device_id, storage_id, &path).await
}

/// Свободное/общее место хранилища телефона.
#[tauri::command]
pub async fn fs_mtp_disk_usage(
    state: tauri::State<'_, AppState>,
    device_id: String,
    storage_id: u32,
) -> Result<DiskUsage, CommandError> {
    state.mtp.disk_usage(&device_id, storage_id).await
}

/// Создаёт директорию на телефоне.
#[tauri::command]
pub async fn fs_mtp_mkdir(
    state: tauri::State<'_, AppState>,
    device_id: String,
    storage_id: u32,
    path: String,
) -> Result<(), CommandError> {
    state.mtp.mkdir(&device_id, storage_id, &path).await
}

/// Переименовывает объект в пределах одного хранилища.
#[tauri::command]
pub async fn fs_mtp_rename(
    state: tauri::State<'_, AppState>,
    device_id: String,
    storage_id: u32,
    from: String,
    to: String,
) -> Result<(), CommandError> {
    state.mtp.rename(&device_id, storage_id, &from, &to).await
}

/// Удаляет файл или рекурсивно папку на телефоне.
#[tauri::command]
pub async fn fs_mtp_delete(
    state: tauri::State<'_, AppState>,
    device_id: String,
    storage_id: u32,
    path: String,
) -> Result<(), CommandError> {
    state.mtp.delete(&device_id, storage_id, &path).await
}

/// Читает файл для просмотрщика F3.
#[tauri::command]
pub async fn fs_mtp_view(
    state: tauri::State<'_, AppState>,
    device_id: String,
    storage_id: u32,
    path: String,
) -> Result<ViewContent, CommandError> {
    state.mtp.view(&device_id, storage_id, &path).await
}

/// UX-гейтинг записи для MTP-хранилища.
#[tauri::command]
pub async fn fs_mtp_check_write_access(
    state: tauri::State<'_, AppState>,
    device_id: String,
    storage_id: u32,
) -> Result<DirWriteCheck, CommandError> {
    state.mtp.check_write_access(&device_id, storage_id).await
}

/// «Извлекает» устройство: закрывает его сессию в пуле Duoleaf.
#[tauri::command]
pub async fn fs_mtp_disconnect(
    state: tauri::State<'_, AppState>,
    device_id: String,
) -> Result<bool, CommandError> {
    Ok(state.mtp.disconnect(&device_id).await)
}
