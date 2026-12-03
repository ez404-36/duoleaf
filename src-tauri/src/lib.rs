//! Ядро backend-а Duoleaf.
//!
//! Модули заполняются по фазам (см. `docs/plans/mvp/`):
//! - [`core`] — транспорт, SFTP, файловые операции, поиск, архивы (Фазы 2–5).
//! - [`security`] — keychain, пароли SSH (Фаза 1).
//! - [`storage`] — метаданные хостов, закладки (Фазы 1, 5).

pub mod commands;
pub mod core;
pub mod security;
pub mod storage;

/// Версия приложения из `Cargo.toml`.
#[must_use]
pub fn app_version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

#[tauri::command]
fn app_version_command() -> String {
    app_version().to_string()
}

/// Точка входа Tauri-приложения.
///
/// # Panics
/// Паникует, если Tauri-рантайм не удалось инициализировать.
pub fn run() {
    // На Linux приложение работает через XWayland: бэкенд Wayland в
    // WebKitGTK ломает drag-and-drop — keymap клавиатуры замерзает во время
    // переноса (модификаторы не видны), dragover при стационарном курсоре не
    // приходит, а drag с зажатым до клика Shift вообще не стартует. X11-бэкенд
    // (XWayland) свободен от всех трёх проблем; явная переменная окружения
    // пользователя имеет приоритет. Переменная должна быть выставлена до
    // инициализации GTK в билдере.
    #[cfg(target_os = "linux")]
    if std::env::var_os("GDK_BACKEND").is_none() {
        std::env::set_var("GDK_BACKEND", "x11");
    }

    let mut builder = tauri::Builder::default();

    // Управляемое состояние: менеджер remote-сессий. Если home недоступен —
    // приложение всё равно стартует (remote-команды вернут ошибку явно).
    if let Ok(state) = commands::fs::AppState::try_default() {
        builder = builder.manage(state);
    }

    // Канал Duoleaf Link: opt-in-состояние, сервер стартует только командой
    // `duoleaf_link_start` — никогда автоматически при запуске приложения.
    builder = builder.manage(commands::duoleaf_link::DuoleafLinkState::new());

    builder
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .invoke_handler(tauri::generate_handler![
            app_version_command,
            commands::applications::applications_list,
            commands::applications::applications_open_path,
            commands::ssh::ssh_list_hosts,
            commands::ssh::ssh_create_host,
            commands::ssh::ssh_edit_host,
            commands::ssh::ssh_delete_host,
            commands::ssh::ssh_rename_host,
            commands::ssh::ssh_check_reachability,
            commands::ssh::ssh_connect,
            commands::ssh::ssh_connect_cancel,
            commands::ssh::ssh_set_password,
            commands::ssh::ssh_delete_password,
            commands::fs::fs_local_list,
            commands::fs::fs_local_lstat,
            commands::fs::fs_local_count_entries,
            commands::fs::fs_local_disk_usage,
            commands::fs::fs_local_check_write_access,
            commands::fs::fs_local_disks,
            commands::fs::fs_mount_disk,
            commands::fs::fs_unmount_disk,
            commands::fs::fs_local_mkdir,
            commands::fs::fs_local_create_file,
            commands::fs::fs_local_write_text,
            commands::fs::fs_local_write_bytes,
            commands::fs::fs_local_rename,
            commands::fs::fs_local_delete,
            commands::fs::fs_local_trash,
            commands::fs::fs_home_dir,
            commands::fs::fs_local_username,
            commands::fs::fs_local_view,
            commands::fs::fs_local_set_attrs,
            commands::fs::fs_local_read_link,
            commands::fs::fs_remote_list,
            commands::fs::fs_remote_lstat,
            commands::fs::fs_remote_home_dir,
            commands::fs::fs_remote_count_entries,
            commands::fs::fs_remote_disk_usage,
            commands::fs::fs_remote_mkdir,
            commands::fs::fs_remote_rename,
            commands::fs::fs_remote_delete,
            commands::fs::fs_remote_set_attrs,
            commands::fs::fs_remote_read_link,
            commands::fs::fs_remote_view,
            commands::fs::fs_cancel_transfer,
            commands::fs::fs_disconnect,
            commands::fs::fs_copy_entry,
            commands::mtp::mtp_list_devices,
            commands::mtp::fs_mtp_list,
            commands::mtp::fs_mtp_count_entries,
            commands::mtp::fs_mtp_disk_usage,
            commands::mtp::fs_mtp_mkdir,
            commands::mtp::fs_mtp_rename,
            commands::mtp::fs_mtp_delete,
            commands::mtp::fs_mtp_view,
            commands::mtp::fs_mtp_check_write_access,
            commands::mtp::fs_mtp_disconnect,
            commands::bookmarks::bookmarks_list,
            commands::bookmarks::bookmarks_add,
            commands::bookmarks::bookmarks_remove,
            commands::history::history_list,
            commands::history::history_push,
            commands::recent_files::recent_files_list,
            commands::recent_files::recent_files_push,
            commands::search::search_start,
            commands::search::search_cancel,
            commands::dir_size::dir_size_start,
            commands::dir_size::dir_size_cancel,
            commands::archive::archive_create_local,
            commands::archive::archive_extract_local,
            commands::terminal::open_local_terminal,
            commands::archive::archive_create_remote,
            commands::archive::archive_extract_remote,
            commands::duoleaf_link::duoleaf_link_start,
            commands::duoleaf_link::duoleaf_link_stop,
            commands::duoleaf_link::duoleaf_link_status,
            commands::duoleaf_link::duoleaf_link_set_root,
            commands::duoleaf_link::duoleaf_link_device_dir,
            commands::duoleaf_link::duoleaf_link_fetch_device_file,
            commands::fs::fs_symlink_create,
        ])
        .run(tauri::generate_context!())
        .expect("ошибка запуска Tauri-приложения");
}

#[cfg(test)]
mod tests {
    use super::app_version;

    /// Имя функции из строки объявления (`pub async fn fs_remote_list(` →
    /// `fs_remote_list`).
    fn fn_name(line: &str) -> Option<String> {
        let idx = line.find("fn ")?;
        let rest = &line[idx + 3..];
        let name: String = rest
            .chars()
            .take_while(|c| c.is_ascii_alphanumeric() || *c == '_')
            .collect();
        if name.is_empty() {
            None
        } else {
            Some(name)
        }
    }

    /// Guard регистрации Tauri-команд: каждая `#[tauri::command]` из модулей
    /// `commands/` обязана присутствовать в списке `generate_handler!` выше.
    /// Регрессия v0.3.0: при добавлении `fs_symlink_create` из списка случайно
    /// выпала `fs_remote_home_dir` — фронт на КАЖДОМ SSH-подключении получал
    /// «Command fs_remote_home_dir not found», и ни один тест этого не ловил
    /// (фронтовые тесты мокают `invoke`, до живого бэкенда они не доходят).
    #[test]
    fn all_tauri_commands_are_registered() {
        const COMMAND_MODULES: &[(&str, &str)] = &[
            ("applications", include_str!("commands/applications.rs")),
            ("archive", include_str!("commands/archive.rs")),
            ("bookmarks", include_str!("commands/bookmarks.rs")),
            ("dir_size", include_str!("commands/dir_size.rs")),
            ("duoleaf_link", include_str!("commands/duoleaf_link.rs")),
            ("fs", include_str!("commands/fs.rs")),
            ("history", include_str!("commands/history.rs")),
            ("mtp", include_str!("commands/mtp.rs")),
            ("recent_files", include_str!("commands/recent_files.rs")),
            ("search", include_str!("commands/search.rs")),
            ("ssh", include_str!("commands/ssh.rs")),
            ("terminal", include_str!("commands/terminal.rs")),
        ];

        // Список модулей в тесте должен совпадать с mod.rs: добавление нового
        // командного модуля без расширения COMMAND_MODULES не должно проходить
        // мимо guard-а молча.
        let declared_modules: Vec<&str> = include_str!("commands/mod.rs")
            .lines()
            .filter_map(|line| {
                line.trim()
                    .strip_prefix("pub mod ")
                    .and_then(|rest| rest.strip_suffix(';'))
            })
            .collect();
        let listed_modules: Vec<&str> =
            COMMAND_MODULES.iter().map(|(module, _)| *module).collect();
        assert_eq!(
            declared_modules, listed_modules,
            "добавьте новый commands-модуль в COMMAND_MODULES этого теста"
        );

        // Полные пути зарегистрированных команд: строки списка `generate_handler!`
        // вида `commands::fs::fs_remote_list,`. Ссылки на типы (`AppState`) и
        // вызовы (`try_default()`) отфильтровываются отсутствием `(...)` формы
        // строки-записи.
        let registered: std::collections::HashSet<&str> = include_str!("lib.rs")
            .lines()
            .filter_map(|line| {
                let trimmed = line.trim().trim_end_matches(',');
                trimmed.starts_with("commands::").then_some(trimmed)
            })
            .chain(std::iter::once("app_version_command"))
            .collect();

        let mut defined: Vec<String> = Vec::new();
        for (module, source) in COMMAND_MODULES {
            let mut lines = source.lines();
            while let Some(line) = lines.next() {
                if !line.trim_start().starts_with("#[tauri::command") {
                    continue;
                }
                for candidate in lines.by_ref() {
                    let trimmed = candidate.trim_start();
                    if trimmed.is_empty()
                        || trimmed.starts_with("//")
                        || trimmed.starts_with("#[")
                    {
                        continue;
                    }
                    if let Some(name) = fn_name(trimmed) {
                        defined.push(format!("commands::{module}::{name}"));
                    }
                    break;
                }
            }
        }

        assert!(
            !defined.is_empty(),
            "парсер теста не нашёл ни одной команды — guard сломан"
        );
        for command in &defined {
            assert!(
                registered.contains(command.as_str()),
                "команда {command} определена, но не зарегистрирована в invoke_handler (lib.rs)"
            );
        }
    }

    #[test]
    fn app_version_matches_cargo_manifest() {
        assert_eq!(app_version(), env!("CARGO_PKG_VERSION"));
    }

    #[test]
    fn app_version_is_semver_like() {
        let parts: Vec<&str> = app_version().split('.').collect();
        assert_eq!(
            parts.len(),
            3,
            "версия должна быть в формате MAJOR.MINOR.PATCH"
        );
        for part in parts {
            assert!(
                part.chars().all(|c| c.is_ascii_digit()),
                "каждый сегмент версии должен быть числом: {part}"
            );
        }
    }
}
