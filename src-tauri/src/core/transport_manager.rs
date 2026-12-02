//! Менеджер живых remote-соединений: связывает инвентарь, known_hosts, keychain
//! и SFTP-сессии (Фаза 4). Держит по одной живой [`SftpClient`] на пару
//! `(alias, effective_user)` — переключение SSH-пользователя (`UserSelector`
//! на frontend) для того же alias открывает ОТДЕЛЬНУЮ сессию, а не
//! переиспользует существующую под другим пользователем (иначе UI показал бы
//! одного пользователя, а SFTP реально работал бы под другим).
//!
//! Разрешение host-key делегируется TOFU-политике, переданной вызывающим
//! (UI показывает [`crate::core::ssh_transport::HostKeyDecision`] и решает).

use std::collections::HashMap;
use std::sync::Arc;

use tokio::sync::Mutex;
use tokio_util::sync::CancellationToken;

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
    /// Подключение отменено пользователем (токен отмены сработал во время
    /// handshake/открытия SFTP или сразу после их завершения).
    Cancelled,
}

impl std::fmt::Display for ManagerError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ManagerError::HostNotFound(a) => write!(f, "хост не найден в инвентаре: {a}"),
            ManagerError::Connection(e) => write!(f, "{e}"),
            ManagerError::Sftp(e) => write!(f, "ошибка SFTP: {e}"),
            ManagerError::NoHome => write!(f, "не удалось определить домашнюю директорию"),
            ManagerError::Cancelled => write!(f, "подключение отменено"),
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
            // Отмена — не файловая ошибка: на фронте это `ConnectResult
            // { cancelled: true }`, а не FsError; код нужен только для
            // исчерпывающего match (CommandError тут не строится).
            ManagerError::Cancelled => FsErrorCode::Other,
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
            ManagerError::NoHome | ManagerError::Sftp(_) | ManagerError::Cancelled => {
                ErrorParams::new()
            }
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

/// Ключ сессии в пуле: `alias` + фактически используемый SSH-пользователь.
/// Разные пользователи одного alias — РАЗНЫЕ сессии (см. модульную
/// документацию), поэтому ключ составной, а не просто `alias`.
type SessionKey = (String, String);

/// Эффективный SSH-пользователь для подключения: явный override (см.
/// [`TransportManager::connect`]) имеет приоритет над `User` хоста из
/// инвентаря, а тот — над дефолтом `root` (как и раньше в `default_chain`).
fn effective_user(host: &SshHost, user_override: Option<&str>) -> String {
    user_override
        .or(host.user.as_deref())
        .unwrap_or("root")
        .to_string()
}

/// Менеджер remote-транспорта.
pub struct TransportManager {
    inventory: InventoryService,
    sessions: Mutex<HashMap<SessionKey, Arc<RemoteSession>>>,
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
    pub fn new(inventory: InventoryService, known_hosts_path: Option<std::path::PathBuf>) -> Self {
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

    /// Возвращает существующую сессию по alias — если задан `user_override`,
    /// ищет сессию именно под этим пользователем (а не любую сессию alias),
    /// иначе, за неимением явного пользователя, эффективный пользователь
    /// определяется по инвентарю (`host.user`/`root`), поэтому запрашивать
    /// приходится с разрешением хоста — см. [`Self::get_by_alias_user`] для
    /// случая, когда effective user уже известен вызывающему.
    pub async fn get(
        &self,
        alias: &str,
        user_override: Option<&str>,
    ) -> Option<Arc<RemoteSession>> {
        let user = match user_override {
            Some(u) => u.to_string(),
            None => effective_user(&self.find_host(alias).ok()?, None),
        };
        self.get_by_alias_user(alias, &user).await
    }

    /// Возвращает существующую сессию по уже известному составному ключу
    /// `(alias, user)` — без обращения к инвентарю (используется внутри
    /// [`Self::connect`], где `user` уже вычислен).
    async fn get_by_alias_user(&self, alias: &str, user: &str) -> Option<Arc<RemoteSession>> {
        self.sessions
            .lock()
            .await
            .get(&(alias.to_string(), user.to_string()))
            .cloned()
    }

    /// Открывает (или переиспользует) сессию к хосту `alias` без отмены.
    ///
    /// `user_override`, если задан, переопределяет `User` хоста из инвентаря
    /// для ЭТОГО подключения без изменения `~/.ssh/config` (временное
    /// переключение SSH-пользователя из `UserSelector`, напр. на `root`).
    /// `None` — поведение как раньше: `host.user`, а если не задан — `root`.
    ///
    /// # Errors
    /// [`ManagerError`] при отсутствии хоста/сбое подключения/SFTP.
    pub async fn connect(
        &self,
        alias: &str,
        user_override: Option<&str>,
        policy: TofuPolicy,
        password_provider: &PasswordProvider,
    ) -> Result<Arc<RemoteSession>, ManagerError> {
        self.connect_impl(alias, user_override, policy, password_provider, None)
            .await
    }

    /// То же, что [`Self::connect`], но попытка прерывается токеном отмены:
    /// пока handshake/открытие SFTP в полёте, срабатывание `cancel` бросает
    /// незавершённое будущее (сетевой сокет закрывается при drop) и возвращает
    /// [`ManagerError::Cancelled`]. Если отмена пришла одновременно с
    /// завершением — только что созданную сессию закрываем, чтобы «Отмена» не
    /// оставляла в пуле живую сессию, от которой пользователь отказался.
    ///
    /// # Errors
    /// [`ManagerError`] при отсутствии хоста/сбое подключения/SFTP,
    /// [`ManagerError::Cancelled`] при отмене.
    pub async fn connect_cancellable(
        &self,
        alias: &str,
        user_override: Option<&str>,
        policy: TofuPolicy,
        password_provider: &PasswordProvider,
        cancel: &CancellationToken,
    ) -> Result<Arc<RemoteSession>, ManagerError> {
        self.connect_impl(
            alias,
            user_override,
            policy,
            password_provider,
            Some(cancel),
        )
        .await
    }

    /// Общая реализация [`Self::connect`]/[`Self::connect_cancellable`].
    ///
    /// # Errors
    /// [`ManagerError`] при отсутствии хоста/сбое подключения/SFTP,
    /// [`ManagerError::Cancelled`] при отмене (см. [`Self::connect_cancellable`]).
    async fn connect_impl(
        &self,
        alias: &str,
        user_override: Option<&str>,
        policy: TofuPolicy,
        password_provider: &PasswordProvider,
        cancel: Option<&CancellationToken>,
    ) -> Result<Arc<RemoteSession>, ManagerError> {
        let host = self.find_host(alias)?;
        let user = effective_user(&host, user_override);

        if let Some(existing) = self.get_by_alias_user(alias, &user).await {
            return Ok(existing);
        }

        let verifier = self.load_verifier();
        let auth = AuthConfig::default_chain(&user, host.identity_file.as_deref());
        let provider = Arc::clone(password_provider);
        let alias_owned = alias.to_string();

        let create = async {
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
                if let (Some(entry), Some(path)) =
                    (connection.accepted_key(), &self.known_hosts_path)
                {
                    HostKeyVerifier::append_to_file(path, entry).ok();
                }
            }

            let sftp = SftpClient::open(&connection)
                .await
                .map_err(|e| ManagerError::Sftp(e.to_string()))?;
            Ok((connection, sftp))
        };

        let created = match cancel {
            None => create.await,
            Some(token) => {
                tokio::select! {
                    // biased: если отмена уже сработала — не начинаем и не
                    // ждём подключение, даже когда оно тоже готово к опросу.
                    biased;
                    _ = token.cancelled() => Err(ManagerError::Cancelled),
                    result = create => match result {
                        // Гонка «connect завершился в тот же момент, что и
                        // cancel»: закрываем свежую сессию, в пул не кладём.
                        Ok((connection, _sftp)) if token.is_cancelled() => {
                            connection.disconnect().await.ok();
                            Err(ManagerError::Cancelled)
                        }
                        other => other,
                    },
                }
            }
        };

        let (connection, sftp) = created?;

        let session = Arc::new(RemoteSession { connection, sftp });
        self.sessions
            .lock()
            .await
            .insert((alias.to_string(), user), Arc::clone(&session));
        Ok(session)
    }

    /// Закрывает ВСЕ сессии хоста `alias` (под любым пользователем — ключ
    /// пула составной, `disconnect` не различает пользователя специально:
    /// смена источника панели на другой alias/local должна освобождать
    /// ресурсы независимо от того, под каким пользователем была открыта
    /// сессия). Возвращает `true`, если хотя бы одна была.
    pub async fn disconnect(&self, alias: &str) -> bool {
        // Собираем удаляемые сессии под коротко удерживаемым локом, затем
        // await'им disconnect каждой уже БЕЗ лока — иначе `MutexGuard` держался
        // бы через await-поинты цикла, без нужды блокируя остальных
        // пользователей пула на время сетевого disconnect.
        let removed: Vec<Arc<RemoteSession>> = {
            let mut sessions = self.sessions.lock().await;
            let keys: Vec<SessionKey> = sessions
                .keys()
                .filter(|(a, _)| a == alias)
                .cloned()
                .collect();
            keys.iter().filter_map(|k| sessions.remove(k)).collect()
        };
        if removed.is_empty() {
            return false;
        }
        for session in removed {
            session.connection.disconnect().await.ok();
        }
        true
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
        assert!(mgr.get("web", None).await.is_none());
        assert!(mgr.get("web", Some("root")).await.is_none());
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
        let err = mgr
            .connect("ghost", None, policy, &provider)
            .await
            .unwrap_err();
        assert!(matches!(err, ManagerError::HostNotFound(_)));
        std::fs::remove_dir_all(&dir).ok();
    }

    fn host(user: Option<&str>) -> SshHost {
        SshHost {
            alias: "web".into(),
            hostname: "10.0.0.1".into(),
            user: user.map(str::to_string),
            port: 22,
            identity_file: None,
        }
    }

    #[test]
    fn effective_user_prefers_override_over_inventory() {
        assert_eq!(effective_user(&host(Some("deploy")), Some("root")), "root");
    }

    #[test]
    fn effective_user_falls_back_to_inventory_without_override() {
        assert_eq!(effective_user(&host(Some("deploy")), None), "deploy");
    }

    #[test]
    fn effective_user_falls_back_to_root_without_inventory_user_or_override() {
        assert_eq!(effective_user(&host(None), None), "root");
    }

    // Регрессия: override должен побеждать даже когда инвентарь не задаёт
    // `User` вовсе (не только когда он расходится с override).
    #[test]
    fn effective_user_override_wins_over_missing_inventory_user() {
        assert_eq!(effective_user(&host(None), Some("deploy")), "deploy");
    }

    #[tokio::test]
    async fn get_with_different_user_override_are_independent_lookups() {
        // Без реального sshd нельзя открыть сессию, но составной ключ пула
        // должен различать пользователей ДО попытки подключения: `get` для
        // alias без сессий возвращает `None` независимо от `user_override`,
        // а не путает "любую сессию alias" с "сессию конкретного user" —
        // регрессия на баг, где `get(alias)` без учёта user переиспользовал
        // бы чужую сессию.
        let dir = std::env::temp_dir().join(format!("duoleaf-mgr-user-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(
            dir.join("config"),
            "Host web\n    HostName 10.0.0.1\n    User deploy\n",
        )
        .unwrap();
        let mgr = TransportManager::new(InventoryService::new(dir.join("config")), None);
        assert!(mgr.get("web", None).await.is_none());
        assert!(mgr.get("web", Some("root")).await.is_none());
        assert!(mgr.get("web", Some("deploy")).await.is_none());
        std::fs::remove_dir_all(&dir).ok();
    }
}
