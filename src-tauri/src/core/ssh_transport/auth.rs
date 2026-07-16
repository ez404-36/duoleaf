//! Конфигурация цепочки аутентификации (agent → key-file → password).
//!
//! Чистая структура-описание порядка методов; само выполнение — в `connection`.

/// Один метод аутентификации в порядке предпочтения.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AuthMethodKind {
    /// SSH-agent (OpenSSH agent; Pageant на Windows — опционально).
    Agent,
    /// Файл приватного ключа (`IdentityFile`).
    KeyFile {
        /// Путь к ключу (уже раскрытый, без `~`).
        path: String,
    },
    /// Пароль из keychain.
    Password,
}

/// Конфигурация аутентификации хоста: user + упорядоченная цепочка методов.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AuthConfig {
    /// Имя пользователя SSH.
    pub user: String,
    /// Упорядоченный список методов (первый — наиболее предпочтительный).
    pub methods: Vec<AuthMethodKind>,
}

impl AuthConfig {
    /// Строит цепочку по умолчанию: agent → [key-file] → password.
    ///
    /// `identity_file` включается в цепочку только если задан.
    #[must_use]
    pub fn default_chain(user: &str, identity_file: Option<&str>) -> Self {
        let mut methods = vec![AuthMethodKind::Agent];
        if let Some(path) = identity_file {
            methods.push(AuthMethodKind::KeyFile {
                path: path.to_string(),
            });
        }
        methods.push(AuthMethodKind::Password);
        Self {
            user: user.to_string(),
            methods,
        }
    }

    /// Есть ли в цепочке метод, требующий пароля (для решения, спрашивать ли его).
    #[must_use]
    pub fn needs_password(&self) -> bool {
        self.methods.contains(&AuthMethodKind::Password)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_chain_without_key() {
        let cfg = AuthConfig::default_chain("deploy", None);
        assert_eq!(cfg.user, "deploy");
        assert_eq!(
            cfg.methods,
            vec![AuthMethodKind::Agent, AuthMethodKind::Password]
        );
    }

    #[test]
    fn default_chain_with_key_inserts_keyfile() {
        let cfg = AuthConfig::default_chain("root", Some("/home/u/.ssh/id_ed25519"));
        assert_eq!(
            cfg.methods,
            vec![
                AuthMethodKind::Agent,
                AuthMethodKind::KeyFile {
                    path: "/home/u/.ssh/id_ed25519".into()
                },
                AuthMethodKind::Password,
            ]
        );
    }

    #[test]
    fn chain_order_is_agent_key_password() {
        let cfg = AuthConfig::default_chain("u", Some("/k"));
        assert_eq!(cfg.methods[0], AuthMethodKind::Agent);
        assert!(matches!(cfg.methods[1], AuthMethodKind::KeyFile { .. }));
        assert_eq!(cfg.methods[2], AuthMethodKind::Password);
    }

    #[test]
    fn needs_password_true_by_default() {
        assert!(AuthConfig::default_chain("u", None).needs_password());
    }

    #[test]
    fn needs_password_false_without_password_method() {
        let cfg = AuthConfig {
            user: "u".into(),
            methods: vec![AuthMethodKind::Agent],
        };
        assert!(!cfg.needs_password());
    }
}
