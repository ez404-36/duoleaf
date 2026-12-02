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
use crate::core::fs_error::{ErrorParams, FsErrorCode, FsErrorKind};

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
            // Раньше здесь печаталось Debug-представление энума (`Unknown {
            // fingerprint: "…" }`) — оно утекало прямо в UI. Теперь поля
            // раскрываются явно; сам текст остаётся техническим (фолбэк
            // диагностики), а пользователю показывается перевод по коду.
            ConnectionError::HostKeyRejected(HostKeyDecision::Trusted) => {
                write!(f, "host-key отклонён политикой")
            }
            ConnectionError::HostKeyRejected(HostKeyDecision::Unknown { fingerprint }) => {
                write!(f, "host-key неизвестен, отпечаток {fingerprint}")
            }
            ConnectionError::HostKeyRejected(HostKeyDecision::Changed {
                fingerprint,
                known_key_type,
            }) => write!(
                f,
                "host-key изменился: новый отпечаток {fingerprint}, ранее известен ключ {known_key_type}"
            ),
            ConnectionError::Io(e) => write!(f, "ошибка ввода-вывода: {e}"),
            ConnectionError::KeyLoad(msg) => write!(f, "не удалось загрузить ключ: {msg}"),
        }
    }
}

impl std::error::Error for ConnectionError {}

impl FsErrorKind for ConnectionError {
    fn fs_error_code(&self) -> FsErrorCode {
        match self {
            ConnectionError::AuthFailed => FsErrorCode::SshAuthFailed,
            // `Trusted` не отклоняется политикой (см. `needs_confirmation`),
            // поэтому у него нет своей переводимой формулировки — если он всё
            // же всплывёт, честнее показать технический текст, чем ложное
            // «ключ неизвестен».
            ConnectionError::HostKeyRejected(HostKeyDecision::Trusted) => FsErrorCode::Other,
            ConnectionError::HostKeyRejected(HostKeyDecision::Unknown { .. }) => {
                FsErrorCode::SshHostKeyUnknown
            }
            ConnectionError::HostKeyRejected(HostKeyDecision::Changed { .. }) => {
                FsErrorCode::SshHostKeyChanged
            }
            ConnectionError::KeyLoad(_) => FsErrorCode::SshKeyLoadFailed,
            ConnectionError::Io(e) => FsErrorCode::from_io(e),
            // russh::Error — ошибка чужой библиотеки без структурной
            // категоризации (сеть, версия протокола, таймаут в одном типе):
            // парсить её текст регулярками было бы хрупко, поэтому
            // технический текст показывается как есть.
            ConnectionError::Russh(_) => FsErrorCode::Other,
        }
    }

    fn fs_error_params(&self) -> ErrorParams {
        match self {
            ConnectionError::HostKeyRejected(HostKeyDecision::Unknown { fingerprint }) => {
                ErrorParams::from([("fingerprint".to_string(), fingerprint.clone())])
            }
            ConnectionError::HostKeyRejected(HostKeyDecision::Changed {
                fingerprint,
                known_key_type,
            }) => ErrorParams::from([
                ("fingerprint".to_string(), fingerprint.clone()),
                ("knownKeyType".to_string(), known_key_type.clone()),
            ]),
            _ => ErrorParams::new(),
        }
    }
}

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
    #[cfg(windows)]
    let connect_agent = russh::keys::agent::client::AgentClient::connect_pageant();

    #[cfg(not(windows))]
    let connect_agent = russh::keys::agent::client::AgentClient::connect_env();

    let Ok(mut agent) = connect_agent.await else {
        return false;
    };
    let Ok(identities) = agent.request_identities().await else {
        return false;
    };
    let hash = handle
        .best_supported_rsa_hash()
        .await
        .ok()
        .flatten()
        .flatten();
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
    let hash = handle
        .best_supported_rsa_hash()
        .await
        .ok()
        .flatten()
        .flatten();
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

    // Регрессия: `Display` печатал `{d:?}` — Debug-представление Rust-энума
    // (`Unknown { fingerprint: "SHA256:abc" }`) утекало в UI как есть.
    #[test]
    fn host_key_rejected_display_is_not_debug_dump() {
        let unknown = ConnectionError::HostKeyRejected(HostKeyDecision::Unknown {
            fingerprint: "SHA256:abc".into(),
        })
        .to_string();
        assert!(
            !unknown.contains("Unknown"),
            "утечка имени варианта: {unknown}"
        );
        assert!(
            !unknown.contains("fingerprint:"),
            "утечка имени поля: {unknown}"
        );
        assert!(
            unknown.contains("SHA256:abc"),
            "отпечаток сохранён: {unknown}"
        );

        let changed = ConnectionError::HostKeyRejected(HostKeyDecision::Changed {
            fingerprint: "SHA256:new".into(),
            known_key_type: "ssh-ed25519".into(),
        })
        .to_string();
        assert!(
            !changed.contains("Changed"),
            "утечка имени варианта: {changed}"
        );
        assert!(
            !changed.contains("known_key_type"),
            "утечка имени поля: {changed}"
        );
        assert!(changed.contains("SHA256:new"));
        assert!(changed.contains("ssh-ed25519"));
    }

    #[test]
    fn error_codes_map_per_variant() {
        assert_eq!(
            ConnectionError::AuthFailed.fs_error_code(),
            FsErrorCode::SshAuthFailed
        );
        assert_eq!(
            ConnectionError::KeyLoad("bad".into()).fs_error_code(),
            FsErrorCode::SshKeyLoadFailed
        );
        assert_eq!(
            ConnectionError::HostKeyRejected(HostKeyDecision::Unknown {
                fingerprint: "fp".into()
            })
            .fs_error_code(),
            FsErrorCode::SshHostKeyUnknown
        );
        assert_eq!(
            ConnectionError::HostKeyRejected(HostKeyDecision::Changed {
                fingerprint: "fp".into(),
                known_key_type: "ssh-rsa".into()
            })
            .fs_error_code(),
            FsErrorCode::SshHostKeyChanged
        );
        // Trusted политикой не отклоняется — своей формулировки нет.
        assert_eq!(
            ConnectionError::HostKeyRejected(HostKeyDecision::Trusted).fs_error_code(),
            FsErrorCode::Other
        );
    }

    #[test]
    fn io_variant_keeps_fs_codes() {
        let denied: ConnectionError =
            std::io::Error::new(std::io::ErrorKind::PermissionDenied, "x").into();
        assert_eq!(denied.fs_error_code(), FsErrorCode::PermissionDenied);
        let missing: ConnectionError =
            std::io::Error::new(std::io::ErrorKind::NotFound, "x").into();
        assert_eq!(missing.fs_error_code(), FsErrorCode::NotFound);
    }

    #[test]
    fn host_key_params_carry_fingerprint_and_key_type() {
        let unknown = ConnectionError::HostKeyRejected(HostKeyDecision::Unknown {
            fingerprint: "SHA256:abc".into(),
        });
        assert_eq!(
            unknown
                .fs_error_params()
                .get("fingerprint")
                .map(String::as_str),
            Some("SHA256:abc")
        );

        let changed = ConnectionError::HostKeyRejected(HostKeyDecision::Changed {
            fingerprint: "SHA256:new".into(),
            known_key_type: "ssh-ed25519".into(),
        });
        let params = changed.fs_error_params();
        assert_eq!(
            params.get("fingerprint").map(String::as_str),
            Some("SHA256:new")
        );
        assert_eq!(
            params.get("knownKeyType").map(String::as_str),
            Some("ssh-ed25519")
        );
    }

    #[test]
    fn variants_without_params_report_empty_map() {
        assert!(ConnectionError::AuthFailed.fs_error_params().is_empty());
        assert!(ConnectionError::KeyLoad("bad".into())
            .fs_error_params()
            .is_empty());
        assert!(ConnectionError::HostKeyRejected(HostKeyDecision::Trusted)
            .fs_error_params()
            .is_empty());
    }
}
