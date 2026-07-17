//! Асинхронное SSH-подключение через `russh`.
//!
//! Верификация host-key делегируется в [`known_hosts`] через политику,
//! переданную вызывающим. Аутентификация выполняется по цепочке
//! [`AuthConfig`]. Покрывается интеграционными тестами против реального `sshd`
//! (см. `tests/`), т.к. это сетевой ввод-вывод.

use std::fmt;
use std::sync::{Arc, Mutex};

use russh::client;
use russh::keys::PublicKeyBase64;

use super::auth::{AuthConfig, AuthMethodKind};
use super::known_hosts::{HostKeyDecision, HostKeyVerifier, KnownHostsEntry};

/// Ошибка подключения/аутентификации.
#[derive(Debug)]
pub enum ConnectionError {
    /// Ошибка транспорта russh.
    Russh(russh::Error),
    /// Все методы аутентификации отклонены сервером.
    AuthFailed,
    /// Host-key отклонён политикой (Unknown/Changed без подтверждения).
    HostKeyRejected(HostKeyDecision),
    /// Ошибка ввода-вывода (чтение ключа и т.п.).
    Io(std::io::Error),
    /// Ключевой файл не удалось загрузить/распарсить.
    KeyLoad(String),
}

impl fmt::Display for ConnectionError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            ConnectionError::Russh(e) => write!(f, "ошибка ssh-транспорта: {e}"),
            ConnectionError::AuthFailed => write!(f, "аутентификация не удалась"),
            ConnectionError::HostKeyRejected(d) => {
                write!(f, "host-key отклонён: {d:?}")
            }
            ConnectionError::Io(e) => write!(f, "ошибка ввода-вывода: {e}"),
            ConnectionError::KeyLoad(msg) => write!(f, "не удалось загрузить ключ: {msg}"),
        }
    }
}

impl std::error::Error for ConnectionError {}

impl From<russh::Error> for ConnectionError {
    fn from(e: russh::Error) -> Self {
        ConnectionError::Russh(e)
    }
}

impl From<std::io::Error> for ConnectionError {
    fn from(e: std::io::Error) -> Self {
        ConnectionError::Io(e)
    }
}

/// Политика TOFU: как поступать с host-key, требующим подтверждения.
///
/// Возвращает `true`, если ключ следует принять (и, при `Unknown`, записать),
/// `false` — отклонить. Позволяет тестам и UI-слою управлять решением без
/// блокировки внутри russh-колбэка.
pub type TofuPolicy = Arc<dyn Fn(&HostKeyDecision) -> bool + Send + Sync>;

/// Политика «доверять всем» — ТОЛЬКО для интеграционных тестов.
#[must_use]
pub fn trust_all_policy() -> TofuPolicy {
    Arc::new(|_| true)
}

/// Политика «отклонять неизвестные» — безопасный дефолт до ответа пользователя.
#[must_use]
pub fn reject_unknown_policy() -> TofuPolicy {
    Arc::new(|decision| !decision.needs_confirmation())
}

/// russh-обработчик клиента: принимает решение по host-key и запоминает
/// предъявленный ключ для последующей записи в known_hosts.
struct ClientHandler {
    host: String,
    verifier: HostKeyVerifier,
    policy: TofuPolicy,
    /// Заполняется в `check_server_key`: (key_type, key_base64, decision).
    accepted_key: Arc<Mutex<Option<KnownHostsEntry>>>,
    last_decision: Arc<Mutex<Option<HostKeyDecision>>>,
}

impl client::Handler for ClientHandler {
    type Error = russh::Error;

    async fn check_server_key(
        &mut self,
        server_public_key: &russh::keys::PublicKey,
    ) -> Result<bool, Self::Error> {
        let key_type = server_public_key.algorithm().to_string();
        let key_base64 = server_public_key.public_key_base64();
        let fingerprint = server_public_key
            .fingerprint(russh::keys::HashAlg::Sha256)
            .to_string();

        let decision = self
            .verifier
            .decide(&self.host, &key_type, &key_base64, &fingerprint);

        if let Ok(mut slot) = self.last_decision.lock() {
            *slot = Some(decision.clone());
        }

        let accept = match &decision {
            HostKeyDecision::Trusted => true,
            HostKeyDecision::Unknown { .. } | HostKeyDecision::Changed { .. } => {
                (self.policy)(&decision)
            }
        };

        if accept {
            if let Ok(mut slot) = self.accepted_key.lock() {
                *slot = Some(KnownHostsEntry {
                    hosts: vec![self.host.clone()],
                    key_type,
                    key_base64,
                });
            }
        }

        Ok(accept)
    }
}

/// Живое SSH-подключение (аутентифицированное).
pub struct SshConnection {
    handle: client::Handle<ClientHandler>,
    /// Ключ, принятый при рукопожатии (для записи в known_hosts, если был Unknown).
    accepted_key: Option<KnownHostsEntry>,
    /// Решение верификатора по host-key.
    host_key_decision: Option<HostKeyDecision>,
}

impl fmt::Debug for SshConnection {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("SshConnection")
            .field("accepted_key", &self.accepted_key)
            .field("host_key_decision", &self.host_key_decision)
            .finish_non_exhaustive()
    }
}

impl SshConnection {
    /// Подключается к `addr` (host:port), верифицирует host-key по `verifier`
    /// с политикой `policy` и аутентифицируется по `auth`.
    ///
    /// `password_provider` вызывается лениво, только если дошли до метода
    /// password (чтобы не читать keychain без необходимости).
    ///
    /// # Errors
    /// [`ConnectionError`] при сбое сети/host-key/аутентификации.
    pub async fn connect(
        host: &str,
        addr: (&str, u16),
        verifier: HostKeyVerifier,
        policy: TofuPolicy,
        auth: &AuthConfig,
        password_provider: impl FnOnce() -> Option<String>,
    ) -> Result<Self, ConnectionError> {
        let config = Arc::new(client::Config::default());
        let accepted_key = Arc::new(Mutex::new(None));
        let last_decision = Arc::new(Mutex::new(None));

        let handler = ClientHandler {
            host: host.to_string(),
            verifier,
            policy,
            accepted_key: Arc::clone(&accepted_key),
            last_decision: Arc::clone(&last_decision),
        };

        let connect_result = client::connect(config, addr, handler).await;

        let decision = last_decision.lock().ok().and_then(|g| g.clone());
        let key = accepted_key.lock().ok().and_then(|g| g.clone());

        // Если политика отклонила host-key (Unknown/Changed без
        // подтверждения), russh обрывает рукопожатие ошибкой транспорта —
        // подменяем её на `HostKeyRejected(decision)`, чтобы вызывающий (UI)
        // мог показать TOFU-подтверждение, а не голую сетевую ошибку.
        let mut handle = match connect_result {
            Ok(h) => h,
            Err(e) => {
                if key.is_none() {
                    if let Some(d) = decision {
                        if d.needs_confirmation() {
                            return Err(ConnectionError::HostKeyRejected(d));
                        }
                    }
                }
                return Err(e.into());
            }
        };

        authenticate(&mut handle, auth, password_provider).await?;

        Ok(SshConnection {
            handle,
            accepted_key: key,
            host_key_decision: decision,
        })
    }

    /// Решение верификатора по host-key (для UI: показать TOFU/warning).
    #[must_use]
    pub fn host_key_decision(&self) -> Option<&HostKeyDecision> {
        self.host_key_decision.as_ref()
    }

    /// Ключ, принятый при подключении (для записи в known_hosts).
    #[must_use]
    pub fn accepted_key(&self) -> Option<&KnownHostsEntry> {
        self.accepted_key.as_ref()
    }

    /// Открывает канал сессии и запускает SFTP-подсистему, возвращая канал.
    ///
    /// # Errors
    /// [`ConnectionError::Russh`] при сбое открытия канала/подсистемы.
    pub async fn open_sftp_channel(&self) -> Result<russh::Channel<client::Msg>, ConnectionError> {
        let channel = self.handle.channel_open_session().await?;
        channel.request_subsystem(true, "sftp").await?;
        Ok(channel)
    }

    /// Закрывает соединение с уведомлением сервера.
    ///
    /// # Errors
    /// [`ConnectionError::Russh`] при сбое отправки disconnect.
    pub async fn disconnect(&self) -> Result<(), ConnectionError> {
        self.handle
            .disconnect(russh::Disconnect::ByApplication, "", "")
            .await?;
        Ok(())
    }
}

/// Выполняет цепочку аутентификации по `auth`.
async fn authenticate(
    handle: &mut client::Handle<ClientHandler>,
    auth: &AuthConfig,
    password_provider: impl FnOnce() -> Option<String>,
) -> Result<(), ConnectionError> {
    let mut password_provider = Some(password_provider);

    for method in &auth.methods {
        let authenticated = match method {
            AuthMethodKind::Agent => try_agent(handle, &auth.user).await,
            AuthMethodKind::KeyFile { path } => try_key_file(handle, &auth.user, path).await?,
            AuthMethodKind::Password => {
                let provider = password_provider.take();
                match provider.and_then(|p| p()) {
                    Some(password) => handle
                        .authenticate_password(&auth.user, password)
                        .await?
                        .success(),
                    None => false,
                }
            }
        };
        if authenticated {
            return Ok(());
        }
    }

    Err(ConnectionError::AuthFailed)
}

/// Пробует аутентификацию через SSH-agent. Ошибки agent (недоступен и т.п.)
/// трактуются как «метод не сработал», а не как фатальный сбой.
async fn try_agent(handle: &mut client::Handle<ClientHandler>, user: &str) -> bool {
    let Ok(mut agent) = russh::keys::agent::client::AgentClient::connect_env().await else {
        return false;
    };
    let Ok(identities) = agent.request_identities().await else {
        return false;
    };
    let hash = handle.best_supported_rsa_hash().await.ok().flatten().flatten();
    for identity in identities {
        let public_key = identity.public_key().into_owned();
        if let Ok(result) = handle
            .authenticate_publickey_with(user, public_key, hash, &mut agent)
            .await
        {
            if result.success() {
                return true;
            }
        }
    }
    false
}

/// Пробует аутентификацию файлом ключа.
async fn try_key_file(
    handle: &mut client::Handle<ClientHandler>,
    user: &str,
    path: &str,
) -> Result<bool, ConnectionError> {
    let key = russh::keys::load_secret_key(path, None)
        .map_err(|e| ConnectionError::KeyLoad(e.to_string()))?;
    let hash = handle.best_supported_rsa_hash().await.ok().flatten().flatten();
    let key_with_hash = russh::keys::PrivateKeyWithHashAlg::new(Arc::new(key), hash);
    Ok(handle
        .authenticate_publickey(user, key_with_hash)
        .await?
        .success())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn trust_all_policy_accepts_everything() {
        let policy = trust_all_policy();
        assert!(policy(&HostKeyDecision::Unknown {
            fingerprint: "fp".into()
        }));
        assert!(policy(&HostKeyDecision::Changed {
            fingerprint: "fp".into(),
            known_key_type: "ssh-ed25519".into()
        }));
    }

    #[test]
    fn reject_unknown_policy_rejects_confirmable() {
        let policy = reject_unknown_policy();
        assert!(!policy(&HostKeyDecision::Unknown {
            fingerprint: "fp".into()
        }));
        assert!(!policy(&HostKeyDecision::Changed {
            fingerprint: "fp".into(),
            known_key_type: "ssh-ed25519".into()
        }));
        assert!(policy(&HostKeyDecision::Trusted));
    }

    #[test]
    fn error_display_covers_variants() {
        assert!(ConnectionError::AuthFailed
            .to_string()
            .contains("аутентификация"));
        assert!(ConnectionError::KeyLoad("bad".into())
            .to_string()
            .contains("ключ"));
        assert!(ConnectionError::HostKeyRejected(HostKeyDecision::Unknown {
            fingerprint: "fp".into()
        })
        .to_string()
        .contains("host-key"));
        let io: ConnectionError = std::io::Error::other("x").into();
        assert!(io.to_string().contains("ввода-вывода"));
        let _: &dyn std::error::Error = &ConnectionError::AuthFailed;
    }
}
