//! Файловый сервис инвентаря: читает и модифицирует конкретный config-файл.
//!
//! Отделён от Tauri-слоя, чтобы быть полностью тестируемым (операции над
//! путём во временной директории, без глобального `~/.ssh/config`).

use std::fmt;
use std::path::{Path, PathBuf};

use super::config::SshConfigDocument;
use super::edit::{self, HostDraft, HostEditError};
use super::inventory::{hosts_from_document, SshHost};
use crate::core::fs_error::{ErrorParams, FsErrorCode, FsErrorKind};

/// Ошибка сервиса инвентаря.
#[derive(Debug)]
pub enum InventoryError {
    /// Ошибка ввода-вывода при чтении/записи конфигурации.
    Io(std::io::Error),
    /// Ошибка редактирования (валидация alias, дубликат, отсутствие хоста).
    Edit(HostEditError),
}

impl fmt::Display for InventoryError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            InventoryError::Io(e) => write!(f, "ошибка ввода-вывода: {e}"),
            InventoryError::Edit(e) => write!(f, "{e}"),
        }
    }
}

impl std::error::Error for InventoryError {}

impl FsErrorKind for InventoryError {
    fn fs_error_code(&self) -> FsErrorCode {
        match self {
            // Ошибки ввода-вывода над `~/.ssh/config` — обычные файловые:
            // переиспользуем коды ФС, а не заводим SSH-дубликаты
            // («Нет доступа» звучит одинаково верно для любого файла).
            InventoryError::Io(e) => FsErrorCode::from_io(e),
            InventoryError::Edit(e) => e.fs_error_code(),
        }
    }

    fn fs_error_params(&self) -> ErrorParams {
        match self {
            InventoryError::Io(_) => ErrorParams::new(),
            InventoryError::Edit(e) => e.fs_error_params(),
        }
    }
}

impl From<std::io::Error> for InventoryError {
    fn from(e: std::io::Error) -> Self {
        InventoryError::Io(e)
    }
}

impl From<HostEditError> for InventoryError {
    fn from(e: HostEditError) -> Self {
        InventoryError::Edit(e)
    }
}

/// Сервис инвентаря, привязанный к пути config-файла.
#[derive(Debug, Clone)]
pub struct InventoryService {
    config_path: PathBuf,
}

impl InventoryService {
    /// Создаёт сервис для указанного пути `~/.ssh/config`.
    #[must_use]
    pub fn new(config_path: impl Into<PathBuf>) -> Self {
        Self {
            config_path: config_path.into(),
        }
    }

    /// Путь конфигурации.
    #[must_use]
    pub fn config_path(&self) -> &Path {
        &self.config_path
    }

    /// Читает и парсит документ. Отсутствие файла → пустой документ.
    fn read_document(&self) -> Result<SshConfigDocument, InventoryError> {
        match std::fs::read_to_string(&self.config_path) {
            Ok(text) => Ok(SshConfigDocument::parse(&text)),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(SshConfigDocument::parse("")),
            Err(e) => Err(InventoryError::Io(e)),
        }
    }

    /// Записывает документ, создавая родительские директории.
    fn write_document(&self, doc: &SshConfigDocument) -> Result<(), InventoryError> {
        if let Some(parent) = self.config_path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::write(&self.config_path, doc.render())?;
        Ok(())
    }

    /// Список хостов инвентаря.
    ///
    /// # Errors
    /// [`InventoryError::Io`] при ошибке чтения.
    pub fn list_hosts(&self) -> Result<Vec<SshHost>, InventoryError> {
        Ok(hosts_from_document(&self.read_document()?))
    }

    /// Создаёт новый хост и сохраняет конфигурацию.
    ///
    /// # Errors
    /// [`InventoryError::Edit`] при некорректном/дублирующемся alias,
    /// [`InventoryError::Io`] при ошибке записи.
    pub fn create_host(&self, alias: &str, draft: &HostDraft) -> Result<(), InventoryError> {
        let mut doc = self.read_document()?;
        edit::create_host(&mut doc, alias, draft)?;
        self.write_document(&doc)
    }

    /// Редактирует существующий хост и сохраняет конфигурацию.
    ///
    /// # Errors
    /// [`InventoryError::Edit`] если хост не найден, [`InventoryError::Io`]
    /// при ошибке записи.
    pub fn edit_host(&self, alias: &str, draft: &HostDraft) -> Result<(), InventoryError> {
        let mut doc = self.read_document()?;
        edit::edit_host(&mut doc, alias, draft)?;
        self.write_document(&doc)
    }

    /// Удаляет хост и сохраняет конфигурацию.
    ///
    /// # Errors
    /// [`InventoryError::Edit`] если хост не найден, [`InventoryError::Io`]
    /// при ошибке записи.
    pub fn delete_host(&self, alias: &str) -> Result<(), InventoryError> {
        let mut doc = self.read_document()?;
        edit::delete_host(&mut doc, alias)?;
        self.write_document(&doc)
    }

    /// Переименовывает хост и сохраняет конфигурацию.
    ///
    /// # Errors
    /// [`InventoryError::Edit`] при некорректном/занятом/отсутствующем alias,
    /// [`InventoryError::Io`] при ошибке записи.
    pub fn rename_host(&self, old_alias: &str, new_alias: &str) -> Result<(), InventoryError> {
        let mut doc = self.read_document()?;
        edit::rename_host(&mut doc, old_alias, new_alias)?;
        self.write_document(&doc)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TempConfig {
        dir: PathBuf,
        service: InventoryService,
    }

    impl TempConfig {
        fn new(name: &str) -> Self {
            let dir = std::env::temp_dir().join(format!(
                "duoleaf-inv-{}-{}-{:?}",
                name,
                std::process::id(),
                std::thread::current().id()
            ));
            std::fs::create_dir_all(&dir).unwrap();
            let service = InventoryService::new(dir.join("config"));
            Self { dir, service }
        }

        fn write(&self, text: &str) {
            std::fs::write(self.service.config_path(), text).unwrap();
        }

        fn read(&self) -> String {
            std::fs::read_to_string(self.service.config_path()).unwrap()
        }
    }

    impl Drop for TempConfig {
        fn drop(&mut self) {
            std::fs::remove_dir_all(&self.dir).ok();
        }
    }

    fn draft() -> HostDraft {
        HostDraft {
            hostname: Some("10.0.0.1".into()),
            user: Some("deploy".into()),
            port: Some(2222),
            identity_file: None,
        }
    }

    #[test]
    fn list_on_missing_file_is_empty() {
        let tc = TempConfig::new("missing");
        // Файл ещё не создан.
        assert!(tc.service.list_hosts().unwrap().is_empty());
    }

    #[test]
    fn list_reads_existing_hosts() {
        let tc = TempConfig::new("list");
        tc.write("Host web\n    HostName 10.0.0.1\nHost db\n    HostName 10.0.0.2\n");
        let hosts = tc.service.list_hosts().unwrap();
        assert_eq!(hosts.len(), 2);
        assert_eq!(hosts[0].alias, "web");
    }

    #[test]
    fn create_persists_host() {
        let tc = TempConfig::new("create");
        tc.service.create_host("web", &draft()).unwrap();
        let hosts = tc.service.list_hosts().unwrap();
        assert_eq!(hosts.len(), 1);
        assert_eq!(hosts[0].hostname, "10.0.0.1");
        assert_eq!(hosts[0].port, 2222);
    }

    #[test]
    fn create_duplicate_errors() {
        let tc = TempConfig::new("create-dup");
        tc.service.create_host("web", &draft()).unwrap();
        let err = tc.service.create_host("web", &draft()).unwrap_err();
        assert!(matches!(
            err,
            InventoryError::Edit(HostEditError::AliasExists(_))
        ));
    }

    #[test]
    fn edit_persists_changes() {
        let tc = TempConfig::new("edit");
        tc.service.create_host("web", &draft()).unwrap();
        let new = HostDraft {
            hostname: Some("10.0.0.99".into()),
            user: Some("root".into()),
            port: Some(22),
            identity_file: None,
        };
        tc.service.edit_host("web", &new).unwrap();
        let host = &tc.service.list_hosts().unwrap()[0];
        assert_eq!(host.hostname, "10.0.0.99");
        assert_eq!(host.user.as_deref(), Some("root"));
        assert_eq!(host.port, 22);
    }

    #[test]
    fn edit_missing_errors() {
        let tc = TempConfig::new("edit-missing");
        let err = tc.service.edit_host("ghost", &draft()).unwrap_err();
        assert!(matches!(
            err,
            InventoryError::Edit(HostEditError::AliasNotFound(_))
        ));
    }

    #[test]
    fn delete_persists() {
        let tc = TempConfig::new("delete");
        tc.service.create_host("web", &draft()).unwrap();
        tc.service.create_host("db", &draft_alias()).unwrap();
        tc.service.delete_host("web").unwrap();
        let hosts = tc.service.list_hosts().unwrap();
        assert_eq!(hosts.len(), 1);
        assert_eq!(hosts[0].alias, "db");
    }

    fn draft_alias() -> HostDraft {
        HostDraft {
            hostname: Some("10.0.0.2".into()),
            ..HostDraft::default()
        }
    }

    #[test]
    fn delete_missing_errors() {
        let tc = TempConfig::new("delete-missing");
        assert!(matches!(
            tc.service.delete_host("ghost").unwrap_err(),
            InventoryError::Edit(HostEditError::AliasNotFound(_))
        ));
    }

    #[test]
    fn rename_persists() {
        let tc = TempConfig::new("rename");
        tc.service.create_host("web", &draft()).unwrap();
        tc.service.rename_host("web", "web2").unwrap();
        let hosts = tc.service.list_hosts().unwrap();
        assert_eq!(hosts[0].alias, "web2");
    }

    #[test]
    fn rename_to_existing_errors() {
        let tc = TempConfig::new("rename-dup");
        tc.service.create_host("web", &draft()).unwrap();
        tc.service.create_host("db", &draft_alias()).unwrap();
        assert!(matches!(
            tc.service.rename_host("web", "db").unwrap_err(),
            InventoryError::Edit(HostEditError::AliasExists(_))
        ));
    }

    #[test]
    fn edits_preserve_unrelated_content() {
        let tc = TempConfig::new("preserve");
        tc.write("# my ssh config\n\nHost keep\n    HostName 1.1.1.1\n");
        tc.service.create_host("web", &draft()).unwrap();
        let content = tc.read();
        assert!(content.contains("# my ssh config"));
        assert!(content.contains("Host keep"));
        assert!(content.contains("Host web"));
    }

    #[test]
    fn config_path_accessor() {
        let tc = TempConfig::new("path");
        assert!(tc.service.config_path().ends_with("config"));
    }

    #[test]
    fn error_display_and_conversions() {
        let io = std::io::Error::new(std::io::ErrorKind::PermissionDenied, "denied");
        let err: InventoryError = io.into();
        assert!(err.to_string().contains("ввода-вывода"));

        let edit_err: InventoryError = HostEditError::AliasNotFound("x".into()).into();
        assert!(edit_err.to_string().contains("не найден"));
        let _: &dyn std::error::Error = &edit_err;
    }

    // Ошибки чтения/записи `~/.ssh/config` — обычные файловые: переиспользуем
    // коды ФС, а не заводим отдельные SSH-варианты для того же смысла.
    #[test]
    fn io_variant_reuses_fs_codes() {
        let denied: InventoryError =
            std::io::Error::new(std::io::ErrorKind::PermissionDenied, "x").into();
        assert_eq!(denied.fs_error_code(), FsErrorCode::PermissionDenied);
        assert!(denied.fs_error_params().is_empty());

        let missing: InventoryError = std::io::Error::new(std::io::ErrorKind::NotFound, "x").into();
        assert_eq!(missing.fs_error_code(), FsErrorCode::NotFound);
    }

    // Обёртка обязана прокидывать код и alias вложенной HostEditError.
    #[test]
    fn edit_variant_delegates_code_and_params() {
        let err: InventoryError = HostEditError::AliasExists("web".into()).into();
        assert_eq!(err.fs_error_code(), FsErrorCode::SshAliasExists);
        assert_eq!(
            err.fs_error_params().get("alias").map(String::as_str),
            Some("web")
        );
    }

    // Сквозной путь домена: сервис → CommandError с кодом и параметром.
    #[test]
    fn create_duplicate_host_surfaces_alias_exists_command_error() {
        let tc = TempConfig::new("dup-code");
        tc.service
            .create_host("web", &HostDraft::default())
            .unwrap();

        let err = crate::core::fs_error::CommandError::from_err(
            tc.service
                .create_host("web", &HostDraft::default())
                .unwrap_err(),
        );
        assert_eq!(err.code, FsErrorCode::SshAliasExists);
        assert_eq!(err.params.get("alias").map(String::as_str), Some("web"));
        assert!(err.message.contains("web"), "диагностика сохранена");
    }
}
