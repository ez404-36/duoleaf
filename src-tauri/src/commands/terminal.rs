//! Открытие системного терминала в локальной директории.

#[cfg(target_os = "linux")]
use std::io;
use std::path::PathBuf;
#[cfg(target_os = "linux")]
use std::path::Path;
use std::process::{Child, Command};

use crate::core::fs_error::CommandError;

/// Терминальные эмуляторы Linux в порядке предпочтения.
#[cfg(target_os = "linux")]
const LINUX_TERMINALS: &[&str] = &[
    "x-terminal-emulator",
    "gnome-terminal",
    "konsole",
    "xfce4-terminal",
    "xterm",
];

/// Проверяет, что путь существует и является директорией.
fn directory_for_terminal(path: &str) -> Result<PathBuf, CommandError> {
    let path = PathBuf::from(path);
    let metadata = std::fs::metadata(&path).map_err(CommandError::from_err)?;
    if !metadata.is_dir() {
        return Err(CommandError::new(
            crate::core::fs_error::FsErrorCode::NotADirectory,
            "терминал можно открыть только в директории",
        ));
    }
    Ok(path)
}

/// Ожидает завершение запущенного терминала в фоновом потоке.
///
/// Без `wait()` Unix оставил бы зомби-процесс до завершения приложения.
fn detach_terminal(mut child: Child) {
    std::thread::spawn(move || {
        let _ = child.wait();
    });
}

/// Запускает первый доступный терминал из списка с рабочей директорией `path`.
///
/// Ошибка последней попытки возвращается, если ни один эмулятор не запустился.
#[cfg(target_os = "linux")]
fn spawn_linux_terminal(path: &Path, terminals: &[&str]) -> io::Result<std::process::Child> {
    let mut last_error: Option<io::Error> = None;
    for terminal in terminals {
        match Command::new(terminal).current_dir(path).spawn() {
            Ok(child) => return Ok(child),
            Err(error) => last_error = Some(error),
        }
    }

    Err(last_error.unwrap_or_else(|| io::Error::new(io::ErrorKind::NotFound, "no terminals")))
}

/// Открывает терминал в локальной директории `path`.
///
/// Терминал — отдельный процесс приложения: ожидать его завершения нельзя.
#[tauri::command]
pub fn open_local_terminal(path: String) -> Result<(), CommandError> {
    let path = directory_for_terminal(&path)?;

    #[cfg(target_os = "linux")]
    {
        let child = spawn_linux_terminal(&path, LINUX_TERMINALS).map_err(CommandError::from_err)?;
        detach_terminal(child);
    }

    #[cfg(target_os = "macos")]
    {
        let child = Command::new("open")
            .args(["-a", "Terminal", &path.to_string_lossy()])
            .spawn()
            .map_err(CommandError::from_err)?;
        detach_terminal(child);
    }

    #[cfg(target_os = "windows")]
    {
        // `start` — встроенная команда cmd; пустая строка задаёт пустой заголовок
        // окна. Текущая директория наследуется запускаемым `cmd /K`.
        let child = Command::new("cmd")
            .args(["/C", "start", "", "cmd", "/K"])
            .current_dir(path)
            .spawn()
            .map_err(CommandError::from_err)?;
        detach_terminal(child);
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::os::unix::fs::PermissionsExt;

    #[cfg(target_os = "linux")]
    #[test]
    fn linux_spawns_first_available_terminal_in_selected_directory() {
        let workspace = tempfile::tempdir().unwrap();
        let terminal = workspace.path().join("duoleaf-test-terminal");
        fs::write(&terminal, "#!/bin/sh\nexit 0\n").unwrap();
        let mut permissions = fs::metadata(&terminal).unwrap().permissions();
        permissions.set_mode(0o755);
        fs::set_permissions(&terminal, permissions).unwrap();

        let mut child = spawn_linux_terminal(workspace.path(), &[terminal.to_str().unwrap()])
            .expect("fake terminal should spawn");
        child.wait().unwrap();
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn linux_reports_missing_terminal() {
        let workspace = tempfile::tempdir().unwrap();
        let error = spawn_linux_terminal(workspace.path(), &["duoleaf-missing-terminal"])
            .expect_err("missing terminal should fail");
        assert_eq!(error.kind(), io::ErrorKind::NotFound);
    }

    #[test]
    fn directory_required_for_terminal() {
        let workspace = tempfile::tempdir().unwrap();
        let file = workspace.path().join("file.txt");
        fs::write(&file, b"x").unwrap();

        assert!(directory_for_terminal(workspace.path().to_str().unwrap()).is_ok());
        let error = directory_for_terminal(file.to_str().unwrap()).unwrap_err();
        assert_eq!(
            error.code,
            crate::core::fs_error::FsErrorCode::NotADirectory
        );
        assert_eq!(
            directory_for_terminal("/duoleaf/missing-directory")
                .unwrap_err()
                .code,
            crate::core::fs_error::FsErrorCode::NotFound
        );
    }
}
