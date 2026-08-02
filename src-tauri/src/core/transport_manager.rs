//! Менеджер живых remote-соединений: связывает инвентарь, known_hosts, keychain
//! и SFTP-сессии (Фаза 4). Держит по одной живой [`SftpClient`] на alias.
//!
//! Разрешение host-key делегируется TOFU-политике, переданной вызывающим
//! (UI показывает [`crate::core::ssh_transport::HostKeyDecision`] и решает).

use std::collections::HashMap;
use std::sync::Arc;

use tokio::sync::Mutex;

use crate::core::fs_error::{one_param, ErrorParams, FsErrorCode, FsErrorKind};
use crate::core::sftp_native::SftpClient;
use crate::core::ssh::{default_config_path, InventoryService, SshHost};
use crate::core::ssh_transport::{
    AuthConfig, ConnectionError, HostKeyVerifier, SshConnection, TofuPolicy,
};

/// Живое remote-подключение: соединение + открытая SFTP-сессия.
pub struct RemoteSession {
    connection: SshConnection,
    sftp: SftpClient,
}

impl std::fmt::Debug for RemoteSession {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("RemoteSession").finish_non_exhaustive()
    }
}

impl RemoteSession {
    /// Доступ к SFTP-клиенту.
    #[must_use]
    pub fn sftp(&self) -> &SftpClient {
        &self.sftp
    }

    /// Доступ к соединению (для host-key решения/disconnect).
    #[must_use]
    pub fn connection(&self) -> &SshConnection {
        &self.connection
    }
}

/// Ошибка менеджера транспорта.
#[derive(Debug)]
pub enum ManagerError {
    /// Хост с таким alias не найден в инвентаре.
    HostNotFound(String),
    /// Ошибка подключения/аутентификации.
    Connection(ConnectionError),
    /// Ошибка открытия SFTP.
    Sftp(String),
    /// Не удалось определить домашнюю директорию.
    NoHome,
}

impl std::fmt::Display for ManagerError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ManagerError::HostNotFound(a) => write!(f, "хост не найден в инвентаре: {a}"),
            ManagerError::Connection(e) => write!(f, "{e}"),
            ManagerError::Sftp(e) => write!(f, "ошибка SFTP: {e}"),
            ManagerError::NoHome => write!(f, "не удалось определить домашнюю директорию"),
        }
    }
}

impl std::error::Error for ManagerError {}

impl FsErrorKind for ManagerError {
    fn fs_error_code(&self) -> FsErrorCode {
        match self {
            ManagerError::HostNotFound(_) => FsErrorCode::SshHostNotFound,
            ManagerError::NoHome => FsErrorCode::SshNoHome,
            ManagerError::Connection(e) => e.fs_error_code(),
            // Строка от russh-sftp при открытии канала: структурного статуса
            // на этом этапе нет (в отличие от `SftpError::Status` при
            // операциях), поэтому категоризировать нечем — показываем текст.
            ManagerError::Sftp(_) => FsErrorCode::Other,
        }
    }

    fn fs_error_params(&self) -> ErrorParams {
        match self {
            ManagerError::HostNotFound(alias) => one_param("alias", alias.clone()),
            ManagerError::Connection(e) => e.fs_error_params(),
            ManagerError::NoHome | ManagerError::Sftp(_) => ErrorParams::new(),
        }
    }
}

impl From<ConnectionError> for ManagerError {
    fn from(e: ConnectionError) -> Self {
        ManagerError::Connection(e)
    }
}

/// Провайдер пароля хоста (из keychain). Абстрагирован для тестируемости.
pub type PasswordProvider = Arc<dyn Fn(&str) -> Option<String> + Send + Sync>;

/// Менеджер remote-транспорта.
pub struct TransportManager {
    inventory: InventoryService,
    sessions: Mutex<HashMap<String, Arc<RemoteSession>>>,
    known_hosts_path: Option<std::path::PathBuf>,
}

impl std::fmt::Debug for TransportManager {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("TransportManager").finish_non_exhaustive()
    }
}

impl TransportManager {
    /// Создаёт менеджер поверх инвентаря и файла known_hosts.
    #[must_use]
    pub fn new(
        inventory: InventoryService,
        known_hosts_path: Option<std::path::PathBuf>,
    ) -> Self {
        Self {
            inventory,
            sessions: Mutex::new(HashMap::new()),
            known_hosts_path,
        }
    }

    /// Строит менеджер с дефолтными путями (`~/.ssh/config`, `~/.ssh/known_hosts`).
    ///
    /// # Errors
    /// [`ManagerError::NoHome`] если домашнюю директорию не определить.
    pub fn with_defaults() -> Result<Self, ManagerError> {
        let config = default_config_path().ok_or(ManagerError::NoHome)?;
        let known_hosts = dirs::home_dir().map(|h| h.join(".ssh").join("known_hosts"));
        Ok(Self::new(InventoryService::new(config), known_hosts))
    }

    fn find_host(&self, alias: &str) -> Result<SshHost, ManagerError> {
        self.inventory
            .list_hosts()
            .map_err(|e| ManagerError::Sftp(e.to_string()))?
            .into_iter()
            .find(|h| h.alias == alias)
            .ok_or_else(|| ManagerError::HostNotFound(alias.to_string()))
    }

    fn load_verifier(&self) -> HostKeyVerifier {
        self.known_hosts_path
            .as_deref()
            .and_then(|p| HostKeyVerifier::load(p).ok())
            .unwrap_or_default()
    }

    /// Возвращает существующую сессию по alias, если открыта.
    pub async fn get(&self, alias: &str) -> Option<Arc<RemoteSession>> {
        self.sessions.lock().await.get(alias).cloned()
    }

    /// Открывает (или переиспользует) сессию к хосту `alias`.
    ///
    /// # Errors
    /// [`ManagerError`] при отсутствии хоста/сбое подключения/SFTP.
    pub async fn connect(
        &self,
        alias: &str,
        policy: TofuPolicy,
        password_provider: &PasswordProvider,
    ) -> Result<Arc<RemoteSession>, ManagerError> {
        if let Some(existing) = self.get(alias).await {
            return Ok(existing);
        }

        let host = self.find_host(alias)?;
        let verifier = self.load_verifier();
        let auth = AuthConfig::default_chain(
            host.user.as_deref().unwrap_or("root"),
            host.identity_file.as_deref(),
        );
        let provider = Arc::clone(password_provider);
        let alias_owned = alias.to_string();

        let connection = SshConnection::connect(
            alias,
            (host.hostname.as_str(), host.port),
            verifier,
            policy,
            &auth,
            move || provider(&alias_owned),
        )
        .await?;

        // После успешного TOFU-подтверждения (Unknown/Changed, принятого
        // политикой) записываем ключ в known_hosts, иначе следующее
        // подключение снова покажет Unknown — TOFU-запись должна быть
        // постоянной, а не только на время сессии. Для уже `Trusted`
        // (точное совпадение с существующей записью) — ничего не пишем,
        // иначе known_hosts будет дублироваться на каждый connect.
        let needs_persist = connection
            .host_key_decision()
            .is_some_and(super::ssh_transport::HostKeyDecision::needs_confirmation);
        if needs_persist {
            if let (Some(entry), Some(path)) = (connection.accepted_key(), &self.known_hosts_path) {
                HostKeyVerifier::append_to_file(path, entry).ok();
            }
        }

        let sftp = SftpClient::open(&connection)
            .await
            .map_err(|e| ManagerError::Sftp(e.to_string()))?;

        let session = Arc::new(RemoteSession { connection, sftp });
        self.sessions
            .lock()
            .await
            .insert(alias.to_string(), Arc::clone(&session));
        Ok(session)
    }

    /// Закрывает сессию по alias. Возвращает `true`, если была.
    pub async fn disconnect(&self, alias: &str) -> bool {
        let removed = self.sessions.lock().await.remove(alias);
        if let Some(session) = removed {
            session.connection.disconnect().await.ok();
            true
        } else {
            false
        }
    }

    /// Количество открытых сессий.
    pub async fn session_count(&self) -> usize {
        self.sessions.lock().await.len()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn error_display_covers_variants() {
        assert!(ManagerError::HostNotFound("web".into())
            .to_string()
            .contains("не найден"));
        assert!(ManagerError::NoHome.to_string().contains("домашнюю"));
        assert!(ManagerError::Sftp("x".into()).to_string().contains("SFTP"));
        let conn: ManagerError = ConnectionError::AuthFailed.into();
        assert!(conn.to_string().contains("аутентификация"));
        let _: &dyn std::error::Error = &ManagerError::NoHome;
    }

    #[test]
    fn error_codes_map_per_variant() {
        assert_eq!(
            ManagerError::HostNotFound("web".into()).fs_error_code(),
            FsErrorCode::SshHostNotFound
        );
        assert_eq!(ManagerError::NoHome.fs_error_code(), FsErrorCode::SshNoHome);
        // Строка от russh-sftp при открытии канала структуры не имеет.
        assert_eq!(
            ManagerError::Sftp("channel closed".into()).fs_error_code(),
            FsErrorCode::Other
        );
    }

    // Обёртка обязана прокидывать код и параметры вложенной ошибки, иначе
    // TOFU-подтверждение и провал аутентификации схлопнулись бы в `other`.
    #[test]
    fn connection_variant_delegates_code_and_params() {
        let auth: ManagerError = ConnectionError::AuthFailed.into();
        assert_eq!(auth.fs_error_code(), FsErrorCode::SshAuthFailed);

        let host_key: ManagerError = ConnectionError::HostKeyRejected(
            crate::core::ssh_transport::HostKeyDecision::Unknown {
                fingerprint: "SHA256:abc".into(),
            },
        )
        .into();
        assert_eq!(host_key.fs_error_code(), FsErrorCode::SshHostKeyUnknown);
        assert_eq!(
            host_key
                .fs_error_params()
                .get("fingerprint")
                .map(String::as_str),
            Some("SHA256:abc")
        );
    }

    #[test]
    fn host_not_found_carries_alias_param() {
        let params = ManagerError::HostNotFound("web".into()).fs_error_params();
        assert_eq!(params.get("alias").map(String::as_str), Some("web"));
        assert!(ManagerError::NoHome.fs_error_params().is_empty());
        assert!(ManagerError::Sftp("x".into()).fs_error_params().is_empty());
    }

    #[tokio::test]
    async fn get_missing_session_is_none() {
        let mgr = TransportManager::new(
            InventoryService::new(std::env::temp_dir().join("duoleaf-mgr-none/config")),
            None,
        );
        assert!(mgr.get("web").await.is_none());
        assert_eq!(mgr.session_count().await, 0);
    }

    #[tokio::test]
    async fn disconnect_missing_returns_false() {
        let mgr = TransportManager::new(
            InventoryService::new(std::env::temp_dir().join("duoleaf-mgr-dc/config")),
            None,
        );
        assert!(!mgr.disconnect("web").await);
    }

    #[tokio::test]
    async fn connect_unknown_alias_errors() {
        // Пустой конфиг → хост не найден.
        let dir = std::env::temp_dir().join(format!("duoleaf-mgr-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("config"), "").unwrap();
        let mgr = TransportManager::new(InventoryService::new(dir.join("config")), None);
        let policy: TofuPolicy = Arc::new(|_| true);
        let provider: PasswordProvider = Arc::new(|_| None);
        let err = mgr.connect("ghost", policy, &provider).await.unwrap_err();
        assert!(matches!(err, ManagerError::HostNotFound(_)));
        std::fs::remove_dir_all(&dir).ok();
    }
}
