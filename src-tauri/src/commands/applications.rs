//! Tauri-команды реестра приложений и открытия через выбранное приложение.

use std::path::PathBuf;

use crate::core::applications::{self, ApplicationInfo};
use crate::core::fs_error::CommandError;

/// Возвращает приложения, доступные пользователю для «Открыть с помощью».
#[tauri::command]
pub fn applications_list() -> Result<Vec<ApplicationInfo>, CommandError> {
    applications::list_applications().map_err(CommandError::from_err)
}

/// Открывает абсолютный путь приложением из текущего реестра Duoleaf.
#[tauri::command]
pub fn applications_open_path(path: String, application_id: String) -> Result<(), CommandError> {
    applications::open_path_with_application(&PathBuf::from(path), &application_id)
        .map_err(CommandError::from_err)
}
