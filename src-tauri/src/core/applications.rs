//! Реестр приложений ОС для пункта «Открыть с помощью».
//!
//! Список строится из деклараций рабочего стола (Linux), бандлов приложений
//! (macOS) и ярлыков меню «Пуск» (Windows). Менеджер никогда не исполняет
//! команду, пришедшую напрямую из фронтенда: по идентификатору сначала
//! находится запись текущего реестра, затем запускается её проверенный
//! лаунчер.

use std::cmp::Ordering;
use std::collections::HashMap;
#[cfg(target_os = "linux")]
use std::env;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
#[cfg(any(target_os = "linux", target_os = "macos"))]
use std::process::Command;

use serde::Serialize;

/// Публичное описание приложения для диалога выбора.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplicationInfo {
    /// Непрозрачный стабильный идентификатор записи реестра.
    pub id: String,
    /// Отображаемое имя с учётом локали, где она заявлена.
    pub name: String,
    /// Data URL системной иконки; `None`, если ОС не дала пригодного изображения.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
}

/// Внутренняя запись с путём лаунчера; не сериализуется во фронтенд.
#[derive(Debug, Clone, PartialEq, Eq)]
struct InstalledApplication {
    info: ApplicationInfo,
    launcher: PathBuf,
}

/// Список видимых приложений текущего пользователя.
///
/// Список предназначен для UI и не претендует на полный реестр обработчиков
/// MIME: скрытые записи, записи других рабочих столов и служебные лаунчеры
/// сознательно отфильтрованы.
///
/// # Errors
/// Возвращает ошибку, только если недоступна домашняя директория на платформе,
/// где она обязательна.
pub fn list_applications() -> io::Result<Vec<ApplicationInfo>> {
    Ok(installed_applications()?
        .into_iter()
        .map(|application| application.info)
        .collect())
}

/// Открывает путь выбранной записью реестра приложений.
///
/// # Errors
/// Ошибку возвратит неизвестный/удалённый идентификатор приложения,
/// несуществующий целевой путь или неудачный запуск лаунчера.
pub fn open_path_with_application(target: &Path, application_id: &str) -> io::Result<()> {
    if !target.is_absolute() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "target path must be absolute",
        ));
    }
    target.metadata()?;

    let applications = installed_applications()?;
    let application = applications
        .into_iter()
        .find(|application| application.info.id == application_id)
        .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "application is not registered"))?;

    launch(&application, target)
}

/// Запускает проверенный лаунчер платформы.
fn launch(application: &InstalledApplication, target: &Path) -> io::Result<()> {
    #[cfg(target_os = "linux")]
    {
        let mut command = Command::new("gio");
        command.arg("launch").arg(&application.launcher).arg(target);
        command.status()?;
        Ok(())
    }

    #[cfg(target_os = "macos")]
    {
        let mut command = Command::new("open");
        command.arg("-a").arg(&application.launcher).arg(target);
        command.status()?;
        Ok(())
    }

    #[cfg(target_os = "windows")]
    {
        // Плагин использует ShellExecuteEx и умеет запускать `.exe` и `.lnk`
        // без создания видимого консольного процесса.
        tauri_plugin_opener::open_path(
            target,
            Some(application.launcher.to_string_lossy().as_ref()),
        )
        .map_err(|error| io::Error::other(error.to_string()))
    }

    #[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
    {
        let _ = (application, target);
        Err(io::Error::new(
            io::ErrorKind::Unsupported,
            "application picker is not supported on this platform",
        ))
    }
}

/// Читает системные каталоги в порядке приоритета и убирает дубликаты.
fn installed_applications() -> io::Result<Vec<InstalledApplication>> {
    let mut by_id: HashMap<String, InstalledApplication> = HashMap::new();

    for root in application_roots()? {
        for path in entries_in_root(&root, APPLICATION_SCAN_DEPTH)? {
            if let Some(application) = read_application(&path) {
                by_id
                    .entry(application.info.id.clone())
                    .or_insert(application);
            }
        }
    }

    let mut applications: Vec<_> = by_id.into_values().collect();
    applications.sort_by(compare_applications);
    Ok(applications)
}

/// Корни реестра с пользовательскими записями раньше системных.
fn application_roots() -> io::Result<Vec<PathBuf>> {
    let mut roots = Vec::new();

    #[cfg(target_os = "linux")]
    {
        let data_home = env::var_os("XDG_DATA_HOME")
            .map(PathBuf::from)
            .or_else(|| dirs::home_dir().map(|home| home.join(".local/share")));
        if let Some(home) = data_home {
            roots.push(home.join("applications"));
        }
        let data_dirs = env::var_os("XDG_DATA_DIRS")
            .map(|value| PathBuf::from(value.to_string_lossy().into_owned()))
            .unwrap_or_else(|| PathBuf::from("/usr/local/share:/usr/share:/var/lib/snapd/desktop"));
        for directory in data_dirs.to_string_lossy().split(':') {
            if !directory.is_empty() {
                roots.push(Path::new(directory).join("applications"));
            }
        }
    }

    #[cfg(target_os = "macos")]
    {
        roots.push(PathBuf::from("/Applications"));
        roots.push(PathBuf::from("/System/Applications"));
        if let Some(home) = dirs::home_dir() {
            roots.push(home.join("Applications"));
        }
    }

    #[cfg(target_os = "windows")]
    {
        if let Some(app_data) = env::var_os("APPDATA") {
            roots.push(PathBuf::from(app_data).join("Microsoft/Windows/Start Menu"));
        }
        if let Some(program_data) = env::var_os("PROGRAMDATA") {
            roots.push(PathBuf::from(program_data).join("Microsoft/Windows/Start Menu"));
        }
    }

    if roots.is_empty() {
        return Err(io::Error::new(
            io::ErrorKind::NotFound,
            "home directory is unavailable",
        ));
    }
    Ok(roots)
}

/// Глубина сканирования реестра: Start Menu часто содержит Programs/Vendor/App.lnk.
const APPLICATION_SCAN_DEPTH: u8 = 4;

/// Собирает записи корня на ограниченную глубину.
fn entries_in_root(root: &Path, depth: u8) -> io::Result<Vec<PathBuf>> {
    let mut entries = Vec::new();
    let read = match fs::read_dir(root) {
        Ok(read) => read,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(entries),
        Err(error) => return Err(error),
    };

    for entry in read {
        let entry = entry?;
        let path = entry.path();
        if entry.file_type()?.is_dir() {
            if depth > 0 {
                entries.extend(entries_in_root(&path, depth - 1)?);
            }
        } else {
            entries.push(path);
        }
    }

    Ok(entries)
}

/// Читает одну запись; неподдерживаемые и скрытые файлы пропускаются.
#[must_use]
fn read_application(path: &Path) -> Option<InstalledApplication> {
    #[cfg(target_os = "linux")]
    return read_desktop_entry(path);

    #[cfg(target_os = "macos")]
    return read_macos_application(path);

    #[cfg(target_os = "windows")]
    return read_windows_application(path);

    #[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
    return None;
}

/// Читает Linux `.desktop` без внешнего INI-парсера.
#[cfg(target_os = "linux")]
fn read_desktop_entry(path: &Path) -> Option<InstalledApplication> {
    if path.extension()?.to_str()? != "desktop" {
        return None;
    }
    let text = fs::read_to_string(path).ok()?;
    let entry = parse_desktop_entry(&text)?;
    let launcher = PathBuf::from(entry.value("Exec")?.trim());
    if launcher.as_os_str().is_empty() {
        return None;
    }
    if entry.flag("NoDisplay") || entry.flag("Hidden") {
        return None;
    }
    if let Some(try_exec) = entry.value("TryExec") {
        let command = Path::new(try_exec.trim());
        let available = if command.is_absolute() {
            command.exists()
        } else {
            which(command.to_string_lossy().as_ref()).is_some()
        };
        if !available {
            return None;
        }
    }

    Some(InstalledApplication {
        info: ApplicationInfo {
            id: path.file_stem()?.to_str()?.to_owned(),
            name: entry.localized_name(&env_locale_candidates())?,
            icon: icon_data_url(entry.value("Icon")),
        },
        launcher: path.to_path_buf(),
    })
}

/// Читает macOS `.app`-бандл.
#[cfg(target_os = "macos")]
fn read_macos_application(path: &Path) -> Option<InstalledApplication> {
    if path.extension()?.to_str()? != "app" {
        return None;
    }
    Some(InstalledApplication {
        info: ApplicationInfo {
            id: path.to_string_lossy().into_owned(),
            name: path.file_stem()?.to_string_lossy().into_owned(),
            icon: macos_icon_data_url(path),
        },
        launcher: path.to_path_buf(),
    })
}

/// Читает ярлык Windows-меню «Пуск».
#[cfg(target_os = "windows")]
fn read_windows_application(path: &Path) -> Option<InstalledApplication> {
    let extension = path.extension()?.to_str()?;
    if !extension.eq_ignore_ascii_case("lnk") {
        return None;
    }
    Some(InstalledApplication {
        info: ApplicationInfo {
            id: path.to_string_lossy().into_owned(),
            name: path.file_stem()?.to_string_lossy().into_owned(),
            icon: None,
        },
        launcher: path.to_path_buf(),
    })
}

/// Плоская модель значимого заголовка desktop-записи.
#[cfg(target_os = "linux")]
#[derive(Debug, Default, PartialEq, Eq)]
struct DesktopEntry {
    values: HashMap<String, String>,
}

#[cfg(target_os = "linux")]
impl DesktopEntry {
    /// Возвращает локализованное имя по приоритету locale, затем точное `Name`.
    #[must_use]
    fn localized_name(&self, locales: &[String]) -> Option<String> {
        for locale in locales {
            let base = locale.split('.').next().unwrap_or(locale);
            let base = base.split('@').next().unwrap_or(base);
            let language = base.split('_').next().unwrap_or(base);
            let keys = [
                format!("Name[{locale}]"),
                format!("Name[{base}]"),
                format!("Name[{language}]"),
            ];
            for key in keys {
                if let Some(value) = self.values.get(&key) {
                    let trimmed = value.trim();
                    if !trimmed.is_empty() {
                        return Some(trimmed.to_owned());
                    }
                }
            }
        }
        self.values
            .get("Name")
            .map(|value| value.trim())
            .filter(|value| !value.is_empty())
            .map(ToOwned::to_owned)
    }

    /// Истинно, когда ключ задан значением true (desktop-boolean).
    #[must_use]
    fn flag(&self, key: &str) -> bool {
        self.values
            .get(key)
            .is_some_and(|value| value.trim() == "true")
    }

    /// Значение основного заголовка без `[locale]`.
    #[must_use]
    fn value(&self, key: &str) -> Option<&str> {
        self.values.get(key).map(String::as_str)
    }
}

/// Парсит секцию `[Desktop Entry]`, игнорируя actions и комментарии.
#[cfg(target_os = "linux")]
#[must_use]
fn parse_desktop_entry(text: &str) -> Option<DesktopEntry> {
    let mut entry = DesktopEntry::default();
    let mut inside = false;
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if line.starts_with('[') && line.ends_with(']') {
            inside = line == "[Desktop Entry]";
            continue;
        }
        if !inside {
            continue;
        }
        let (key, value) = line.split_once('=')?;
        entry
            .values
            .insert(key.trim().to_owned(), value.trim().to_owned());
    }
    (!entry.values.is_empty()).then_some(entry)
}

/// Locale-кандидаты в порядке приоритета GLib/gettext.
///
/// `LANGUAGE` переопределяет даже `LC_ALL=C.UTF-8`; без него используется
/// обычная цепочка `LC_ALL` → `LC_MESSAGES` → `LANG`. Значения `C*` не считаются
/// национальной локалью и не должны мешать `LANGUAGE`.
#[cfg(target_os = "linux")]
#[must_use]
fn env_locale_candidates() -> Vec<String> {
    let mut candidates = env::var("LANGUAGE")
        .unwrap_or_default()
        .split(':')
        .filter(|locale| !locale.trim().is_empty())
        .map(ToOwned::to_owned)
        .collect::<Vec<_>>();
    for variable in ["LC_ALL", "LC_MESSAGES", "LANG"] {
        if let Ok(value) = env::var(variable) {
            if !value.trim().is_empty() && !value.to_ascii_lowercase().starts_with('c') {
                candidates.push(value);
            }
        }
    }
    if candidates.is_empty() {
        candidates.push("C".to_owned());
    }
    candidates
}

/// Максимальный размер иконки, переносимой во frontend как Data URL.
#[cfg(any(target_os = "linux", target_os = "macos"))]
const ICON_DATA_LIMIT: usize = 1024 * 1024;

/// Читает изображение и строит Data URL для `<img>`.
#[cfg(any(target_os = "linux", target_os = "macos"))]
fn image_data_url(path: &Path) -> Option<String> {
    let file_name = path.file_name()?.to_string_lossy();
    let mime = crate::core::viewer::image_mime(&file_name)?;
    let metadata = fs::metadata(path).ok()?;
    if metadata.len() > ICON_DATA_LIMIT as u64 {
        return None;
    }
    let bytes = fs::read(path).ok()?;
    if bytes.is_empty() || bytes.len() > ICON_DATA_LIMIT {
        return None;
    }
    Some(format!(
        "data:{mime};base64,{}",
        crate::core::viewer::base64_encode(&bytes)
    ))
}

/// Разрешает `Icon=` из desktop-записи: абсолютный путь или имя в icon-theme.
#[cfg(target_os = "linux")]
fn icon_data_url(icon: Option<&str>) -> Option<String> {
    let icon = desktop_unescape(icon?.trim());
    if icon.is_empty() {
        return None;
    }
    let path = Path::new(&icon);
    if path.is_absolute() {
        return image_data_url(path);
    }
    find_theme_icon(&icon)
}

/// Раскрывает минимальные desktop-escapes в значении поля.
#[cfg(target_os = "linux")]
#[must_use]
fn desktop_unescape(value: &str) -> String {
    value
        .replace("\\s", " ")
        .replace("\\n", "\n")
        .replace("\\t", "\t")
        .replace("\\r", "\r")
        .replace("\\\\", "\\")
}

/// Читает имя иконки из GTK settings; Ubuntu использует Yaru и производные.
#[cfg(target_os = "linux")]
#[must_use]
fn gtk_icon_theme() -> Option<String> {
    let home = dirs::home_dir()?;
    for config in [
        home.join(".config/gtk-4.0/settings.ini"),
        home.join(".config/gtk-3.0/settings.ini"),
    ] {
        let text = fs::read_to_string(config).ok()?;
        for line in text.lines() {
            let Some((key, value)) = line.split_once('=') else {
                continue;
            };
            if key.trim().eq_ignore_ascii_case("gtk-icon-theme-name") {
                let theme = value.trim();
                if !theme.is_empty() {
                    return Some(theme.to_owned());
                }
            }
        }
    }
    None
}

/// Цепочка icon-themes с наследованием; hicolor всегда фолбэк.
#[cfg(target_os = "linux")]
#[must_use]
fn theme_chain(theme: &str) -> Vec<String> {
    let mut result = Vec::new();
    let mut queue = vec![theme.to_owned()];
    while let Some(current) = queue.pop() {
        if current.is_empty() || result.iter().any(|item| item == &current) {
            continue;
        }
        result.push(current.clone());
        for root in icon_roots() {
            let index = root.join(&current).join("index.theme");
            if let Ok(text) = fs::read_to_string(&index) {
                for line in text.lines() {
                    let Some((key, value)) = line.split_once('=') else {
                        continue;
                    };
                    if key.trim().eq_ignore_ascii_case("Inherits") {
                        for parent in value
                            .split([';', ',', ':'])
                            .rev()
                            .filter(|item| !item.trim().is_empty())
                        {
                            queue.push(parent.trim().to_owned());
                        }
                    }
                }
            }
        }
    }
    if !result.iter().any(|item| item == "hicolor") {
        result.push("hicolor".to_owned());
    }
    result
}

/// Каталоги icon-themes в порядке приоритета + legacy `/usr/share/pixmaps`.
#[cfg(target_os = "linux")]
fn icon_roots() -> Vec<PathBuf> {
    let mut roots = Vec::new();
    let data_home = env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .or_else(|| dirs::home_dir().map(|home| home.join(".local/share")));
    if let Some(home) = data_home {
        roots.push(home.join("icons"));
    }
    if let Some(home) = dirs::home_dir() {
        roots.push(home.join(".icons"));
    }
    let data_dirs = env::var_os("XDG_DATA_DIRS")
        .map(|value| PathBuf::from(value.to_string_lossy().into_owned()))
        .unwrap_or_else(|| PathBuf::from("/usr/local/share:/usr/share"));
    for directory in data_dirs.to_string_lossy().split(':') {
        if !directory.is_empty() {
            roots.push(Path::new(directory).join("icons"));
        }
    }
    roots.push(PathBuf::from("/usr/share/pixmaps"));
    roots
}

/// Кандидат иконки для сортировки: размер → тип изображения → путь.
#[cfg(target_os = "linux")]
#[derive(Debug, PartialEq, Eq, PartialOrd, Ord)]
struct IconCandidate {
    size_score: u32,
    format_score: u32,
    path: PathBuf,
}

/// Ищет themed-иконку вокруг размера 64px в переданном реестре (для тестов).
#[cfg(target_os = "linux")]
fn find_theme_icon_in(icon: &str, roots: &[PathBuf], themes: &[String]) -> Option<String> {
    let base = Path::new(icon)
        .extension()
        .and_then(|_| Path::new(icon).file_stem())
        .map(|stem| stem.to_string_lossy().into_owned())
        .unwrap_or_else(|| icon.to_owned());
    let names = [base.as_str(), icon];
    let extensions = ["png", "svg", "jpg", "jpeg", "webp", "bmp"];
    let contexts = [
        "apps",
        "categories",
        "mimetypes",
        "places",
        "devices",
        "status",
        "actions",
    ];
    let mut candidates = Vec::new();

    for root in roots {
        if root.ends_with("pixmaps") {
            for name in names {
                for extension in extensions {
                    let path = root.join(format!("{name}.{extension}"));
                    if path.is_file() {
                        return image_data_url(&path);
                    }
                }
            }
            continue;
        }

        for theme in themes {
            let theme_root = root.join(theme);
            let Ok(size_directories) = fs::read_dir(&theme_root) else {
                continue;
            };
            for size_directory in size_directories.flatten() {
                let size_name = size_directory.file_name().to_string_lossy().into_owned();
                let size_score = if size_name.eq_ignore_ascii_case("scalable")
                    || size_name.eq_ignore_ascii_case("symbolic")
                {
                    0
                } else {
                    let size = size_name
                        .split('x')
                        .next()
                        .and_then(|value| value.parse::<u32>().ok());
                    match size {
                        Some(size) => size.abs_diff(64),
                        None => continue,
                    }
                };
                for name in names {
                    for extension in extensions {
                        let direct = size_directory.path().join(format!("{name}.{extension}"));
                        if direct.is_file() {
                            candidates.push(IconCandidate {
                                size_score,
                                format_score: if extension == "png" { 0 } else { 1 },
                                path: direct,
                            });
                        }
                        for context in contexts {
                            let path = size_directory
                                .path()
                                .join(context)
                                .join(format!("{name}.{extension}"));
                            if path.is_file() {
                                candidates.push(IconCandidate {
                                    size_score,
                                    format_score: if extension == "png" { 0 } else { 1 },
                                    path,
                                });
                            }
                        }
                    }
                }
            }
        }
    }

    candidates.sort();
    candidates
        .iter()
        .find_map(|candidate| image_data_url(&candidate.path))
}

/// Ищет themed-иконку вокруг размера 64px, поддерживая scalable-каталоги.
#[cfg(target_os = "linux")]
fn find_theme_icon(icon: &str) -> Option<String> {
    let themes = gtk_icon_theme()
        .map(|theme| theme_chain(&theme))
        .unwrap_or_else(|| theme_chain("hicolor"));
    find_theme_icon_in(icon, &icon_roots(), &themes)
}

/// Извлекает PNG-поток из современного `.icns` (macOS Big Sur и новше).
#[cfg(target_os = "macos")]
fn macos_icon_data_url(bundle: &Path) -> Option<String> {
    let resources = bundle.join("Contents/Resources");
    let mut icons: Vec<(u64, PathBuf)> = fs::read_dir(&resources)
        .ok()?
        .flatten()
        .filter_map(|entry| {
            let path = entry.path();
            let is_icns = path
                .extension()
                .and_then(|value| value.to_str())
                .is_some_and(|value| value.eq_ignore_ascii_case("icns"));
            is_icns.then(|| {
                (
                    entry.metadata().map(|metadata| metadata.len()).unwrap_or(0),
                    path,
                )
            })
        })
        .collect();
    icons.sort();

    for (_, path) in icons.into_iter().rev() {
        if let Some(data_url) = icns_png_data_url(&path) {
            return Some(data_url);
        }
    }
    None
}

/// Выбирает встроенный PNG из ICNS; старые bitmap-типы webview не отобразит.
#[cfg(target_os = "macos")]
fn icns_png_data_url(path: &Path) -> Option<String> {
    if fs::metadata(path).ok()?.len() > ICON_DATA_LIMIT as u64 * 4 {
        return None;
    }
    let bytes = fs::read(path).ok()?;
    if bytes.len() < 8 || &bytes[0..4] != b"icns" {
        return None;
    }

    let mut best: Option<(u8, &[u8])> = None;
    let mut offset = 8usize;
    while offset + 8 <= bytes.len() {
        let kind = &bytes[offset..offset + 4];
        let length = u32::from_be_bytes([
            bytes[offset + 4],
            bytes[offset + 5],
            bytes[offset + 6],
            bytes[offset + 7],
        ]) as usize;
        if length < 8 || offset + length > bytes.len() {
            return None;
        }
        let payload = &bytes[offset + 8..length.min(bytes.len())];
        if payload.starts_with(b"\x89PNG") {
            let score = match kind {
                b"ic10" => 6,
                b"ic09" => 5,
                b"ic08" => 4,
                b"ic07" => 3,
                b"ic14" => 2,
                b"ic13" => 1,
                _ => 0,
            };
            if best.is_none_or(|(best_score, _)| score > best_score) {
                best = Some((score, payload));
            }
        }
        offset += length;
    }

    let (_, png) = best?;
    Some(format!(
        "data:image/png;base64,{}",
        crate::core::viewer::base64_encode(png)
    ))
}

/// Ищет команду в `PATH` без внешних crate.
#[cfg(target_os = "linux")]
#[must_use]
fn which(command: &str) -> Option<PathBuf> {
    let paths = env::var_os("PATH")?;
    paths
        .to_string_lossy()
        .split(':')
        .filter(|directory| !directory.is_empty())
        .map(PathBuf::from)
        .map(|directory| directory.join(command))
        .find(|candidate| candidate.is_file())
}

/// Имя — primary sort, id — стабильный secondary.
fn compare_applications(left: &InstalledApplication, right: &InstalledApplication) -> Ordering {
    left.info
        .name
        .to_lowercase()
        .cmp(&right.info.name.to_lowercase())
        .then_with(|| left.info.id.cmp(&right.info.id))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(target_os = "linux")]
    #[test]
    fn desktop_entry_prefers_current_locale() {
        let mut entry = DesktopEntry::default();
        entry.values.insert("Name".to_owned(), "Editor".to_owned());
        entry
            .values
            .insert("Name[ru]".to_owned(), "Редактор".to_owned());
        entry
            .values
            .insert("Name[ru_RU]".to_owned(), "Текстовый редактор".to_owned());
        let ru = vec!["ru_RU".to_owned()];
        let en = vec!["en_US.UTF-8".to_owned()];
        assert_eq!(
            entry.localized_name(&ru).as_deref(),
            Some("Текстовый редактор")
        );
        assert_eq!(
            entry.localized_name(&["ru".to_owned()]).as_deref(),
            Some("Редактор")
        );
        assert_eq!(entry.localized_name(&en).as_deref(), Some("Editor"));
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn localized_name_follows_language_priority() {
        let mut entry = DesktopEntry::default();
        entry.values.insert("Name".to_owned(), "Editor".to_owned());
        entry
            .values
            .insert("Name[en]".to_owned(), "English".to_owned());
        entry
            .values
            .insert("Name[ru_RU]".to_owned(), "Русский".to_owned());
        let candidates = vec!["ru_RU".to_owned(), "en".to_owned()];
        assert_eq!(
            entry.localized_name(&candidates).as_deref(),
            Some("Русский")
        );
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn desktop_parser_reads_only_main_section() {
        let entry = parse_desktop_entry(
            "[Desktop Action new]\nName=Hidden\n[Desktop Entry]\nName=Files\nExec=nautilus %U\nNoDisplay=false\n",
        )
        .expect("valid entry");
        assert_eq!(entry.value("Name"), Some("Files"));
        assert!(!entry.flag("NoDisplay"));
        assert!(parse_desktop_entry("# comment").is_none());
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn desktop_entry_hidden_or_without_exec_is_skipped() {
        let directory = tempfile::tempdir().expect("temp dir");
        let hidden = directory.path().join("hidden.desktop");
        fs::write(
            &hidden,
            "[Desktop Entry]\nName=Hidden\nExec=x\nNoDisplay=true\n",
        )
        .expect("write");
        assert!(read_desktop_entry(&hidden).is_none());

        let visible = directory.path().join("visible.desktop");
        fs::write(&visible, "[Desktop Entry]\nName=Visible\nExec=duoleaf %F\n").expect("write");
        let application = read_desktop_entry(&visible).expect("visible");
        assert_eq!(application.info.id, "visible");
        assert_eq!(application.info.name, "Visible");
        assert_eq!(application.launcher, visible);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn desktop_entry_reads_absolute_icon_as_data_url() {
        let directory = tempfile::tempdir().expect("temp dir");
        let icon = directory.path().join("icon.png");
        fs::write(&icon, b"PNG").expect("icon");
        let desktop = directory.path().join("visible.desktop");
        fs::write(
            &desktop,
            format!(
                "[Desktop Entry]\nName=Visible\nExec=duoleaf %F\nIcon={}\n",
                icon.display()
            ),
        )
        .expect("desktop");

        let application = read_desktop_entry(&desktop).expect("application");
        assert_eq!(
            application.info.icon.as_deref(),
            Some("data:image/png;base64,UE5H")
        );
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn theme_icon_prefers_scalable_and_best_size() {
        let root = tempfile::tempdir().expect("icon root");
        let root_path = root.path().to_path_buf();
        for path in [
            "Yaru/16x16/apps/app.png",
            "Yaru/256x256/apps/app.png",
            "Yaru/scalable/apps/app.svg",
        ] {
            let path = root_path.join(path);
            fs::create_dir_all(path.parent().expect("parent")).expect("directories");
            fs::write(path, b"icon").expect("icon");
        }
        let themes = vec!["Yaru".to_owned()];
        let data_url = find_theme_icon_in("app", &[root_path], &themes).expect("icon");
        assert!(data_url.starts_with("data:image/svg+xml;base64,"));
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn registry_scans_nested_directories_up_to_limit() {
        let root = tempfile::tempdir().expect("temp root");
        let nested = root.path().join("Programs").join("Vendor");
        fs::create_dir_all(&nested).expect("nested directories");
        fs::write(
            nested.join("deep.desktop"),
            "[Desktop Entry]\nName=Deep\nExec=x\n",
        )
        .expect("desktop entry");

        assert!(entries_in_root(root.path(), 1)
            .expect("depth one scan")
            .is_empty());
        assert_eq!(
            entries_in_root(root.path(), 2)
                .expect("depth two scan")
                .len(),
            1
        );
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn macos_bundle_uses_stem() {
        let application = read_application(Path::new("/Applications/Duoleaf.app"));
        assert_eq!(
            application.map(|item| item.info.name),
            Some("Duoleaf".to_owned())
        );
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn windows_shortcut_uses_stem() {
        let application = read_application(Path::new(r"C:\Links\Duoleaf.lnk"));
        assert_eq!(
            application.map(|item| item.info.name),
            Some("Duoleaf".to_owned())
        );
    }

    #[test]
    fn applications_are_sorted_by_localized_name() {
        let first = InstalledApplication {
            info: ApplicationInfo {
                id: "b".to_owned(),
                name: "Alpha".to_owned(),
                icon: None,
            },
            launcher: PathBuf::from("b"),
        };
        let second = InstalledApplication {
            info: ApplicationInfo {
                id: "a".to_owned(),
                name: "beta".to_owned(),
                icon: None,
            },
            launcher: PathBuf::from("a"),
        };
        assert_eq!(compare_applications(&first, &second), Ordering::Less);
    }
}
