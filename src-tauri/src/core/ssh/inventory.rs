//! Модель SSH-хоста и сборка инвентаря из [`SshConfigDocument`].

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use super::config::{HostBlock, SshConfigDocument};

/// Порт SSH по умолчанию.
pub const DEFAULT_SSH_PORT: u16 = 22;

/// Один хост инвентаря, выведенный из блока `Host` конфигурации.
///
/// `alias` — первый паттерн блока `Host` (используется как ключ пула сессий
/// в Фазе 2 и как метка источника панели в Фазе 4). Хосты с wildcard-паттерном
/// в качестве первого паттерна (напр. `Host *`) не являются конкретными
/// хостами инвентаря и отфильтровываются.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SshHost {
    /// Alias хоста — первый паттерн блока `Host`.
    pub alias: String,
    /// `HostName` (адрес). Если не задан, равен `alias`.
    pub hostname: String,
    /// `User`, если задан.
    pub user: Option<String>,
    /// `Port`; по умолчанию [`DEFAULT_SSH_PORT`].
    pub port: u16,
    /// `IdentityFile`, если задан (путь как в конфиге, без раскрытия `~`).
    pub identity_file: Option<String>,
}

/// Является ли паттерн `Host` wildcard-паттерном (не конкретный хост).
fn is_wildcard(pattern: &str) -> bool {
    pattern.contains(['*', '?']) || pattern.starts_with('!')
}

impl SshHost {
    /// Строит хост из блока `Host`. Возвращает `None`, если первый паттерн —
    /// wildcard (такой блок задаёт общие правила, а не конкретный хост).
    #[must_use]
    pub fn from_block(block: &HostBlock) -> Option<Self> {
        let alias = block.pattern_list().first().map(|s| (*s).to_string())?;
        if is_wildcard(&alias) {
            return None;
        }

        let hostname = block
            .get("HostName")
            .map_or_else(|| alias.clone(), str::to_string);
        let user = block.get("User").map(str::to_string);
        let port = block
            .get("Port")
            .and_then(|p| p.parse::<u16>().ok())
            .unwrap_or(DEFAULT_SSH_PORT);
        let identity_file = block.get("IdentityFile").map(str::to_string);

        Some(SshHost {
            alias,
            hostname,
            user,
            port,
            identity_file,
        })
    }
}

/// Извлекает все конкретные хосты инвентаря из документа конфигурации.
#[must_use]
pub fn hosts_from_document(doc: &SshConfigDocument) -> Vec<SshHost> {
    doc.host_blocks().filter_map(SshHost::from_block).collect()
}

/// Раскрывает ведущий `~` в путь внутри домашней директории.
///
/// `home` передаётся явно (для тестируемости и кроссплатформенности).
/// На Windows разделители сохраняются как есть в исходной строке.
#[must_use]
pub fn resolve_path(raw: &str, home: &Path) -> PathBuf {
    if raw == "~" {
        return home.to_path_buf();
    }
    if let Some(rest) = raw.strip_prefix("~/").or_else(|| raw.strip_prefix("~\\")) {
        return home.join(rest);
    }
    PathBuf::from(raw)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::ssh::config::SshConfigDocument;

    fn first_block(text: &str) -> HostBlock {
        SshConfigDocument::parse(text)
            .host_blocks()
            .next()
            .cloned()
            .expect("ожидался хотя бы один Host-блок")
    }

    #[test]
    fn builds_host_with_all_fields() {
        let block = first_block(
            "Host web\n    HostName 10.0.0.1\n    User deploy\n    Port 2222\n    IdentityFile ~/.ssh/id_web\n",
        );
        let host = SshHost::from_block(&block).unwrap();
        assert_eq!(host.alias, "web");
        assert_eq!(host.hostname, "10.0.0.1");
        assert_eq!(host.user.as_deref(), Some("deploy"));
        assert_eq!(host.port, 2222);
        assert_eq!(host.identity_file.as_deref(), Some("~/.ssh/id_web"));
    }

    #[test]
    fn hostname_defaults_to_alias() {
        let block = first_block("Host myserver\n    User root\n");
        let host = SshHost::from_block(&block).unwrap();
        assert_eq!(host.hostname, "myserver");
    }

    #[test]
    fn port_defaults_to_22() {
        let block = first_block("Host web\n    HostName 10.0.0.1\n");
        let host = SshHost::from_block(&block).unwrap();
        assert_eq!(host.port, DEFAULT_SSH_PORT);
    }

    #[test]
    fn invalid_port_falls_back_to_default() {
        let block = first_block("Host web\n    HostName 10.0.0.1\n    Port notanumber\n");
        let host = SshHost::from_block(&block).unwrap();
        assert_eq!(host.port, DEFAULT_SSH_PORT);
    }

    #[test]
    fn out_of_range_port_falls_back_to_default() {
        let block = first_block("Host web\n    HostName 10.0.0.1\n    Port 70000\n");
        let host = SshHost::from_block(&block).unwrap();
        assert_eq!(host.port, DEFAULT_SSH_PORT);
    }

    #[test]
    fn wildcard_host_is_skipped() {
        let block = first_block("Host *\n    User deploy\n");
        assert!(SshHost::from_block(&block).is_none());
    }

    #[test]
    fn question_mark_wildcard_is_skipped() {
        let block = first_block("Host web?\n    HostName 10.0.0.1\n");
        assert!(SshHost::from_block(&block).is_none());
    }

    #[test]
    fn negated_pattern_is_skipped() {
        let block = first_block("Host !web\n    HostName 10.0.0.1\n");
        assert!(SshHost::from_block(&block).is_none());
    }

    #[test]
    fn first_pattern_is_alias_when_multiple() {
        let block = first_block("Host web extra\n    HostName 10.0.0.1\n");
        let host = SshHost::from_block(&block).unwrap();
        assert_eq!(host.alias, "web");
    }

    #[test]
    fn hosts_from_document_filters_wildcards() {
        let doc = SshConfigDocument::parse(
            "Host *\n    ForwardAgent yes\nHost web\n    HostName 10.0.0.1\nHost db\n    HostName 10.0.0.2\n",
        );
        let hosts = hosts_from_document(&doc);
        assert_eq!(hosts.len(), 2);
        assert_eq!(hosts[0].alias, "web");
        assert_eq!(hosts[1].alias, "db");
    }

    #[test]
    fn empty_document_yields_no_hosts() {
        let doc = SshConfigDocument::parse("");
        assert!(hosts_from_document(&doc).is_empty());
    }

    #[test]
    fn resolve_path_expands_tilde_root() {
        let home = Path::new("/home/user");
        assert_eq!(resolve_path("~", home), PathBuf::from("/home/user"));
    }

    #[test]
    fn resolve_path_expands_tilde_slash() {
        let home = Path::new("/home/user");
        assert_eq!(
            resolve_path("~/.ssh/id_rsa", home),
            PathBuf::from("/home/user/.ssh/id_rsa")
        );
    }

    #[test]
    fn resolve_path_expands_tilde_backslash_windows_style() {
        let home = Path::new("/home/user");
        assert_eq!(
            resolve_path("~\\keys\\id_rsa", home),
            PathBuf::from("/home/user").join("keys\\id_rsa")
        );
    }

    #[test]
    fn resolve_path_leaves_absolute_untouched() {
        let home = Path::new("/home/user");
        assert_eq!(
            resolve_path("/etc/ssh/key", home),
            PathBuf::from("/etc/ssh/key")
        );
    }

    #[test]
    fn resolve_path_does_not_expand_tilde_in_middle() {
        let home = Path::new("/home/user");
        assert_eq!(resolve_path("/a/~/b", home), PathBuf::from("/a/~/b"));
    }

    #[test]
    fn host_serializes_to_json() {
        let host = SshHost {
            alias: "web".into(),
            hostname: "10.0.0.1".into(),
            user: Some("deploy".into()),
            port: 22,
            identity_file: None,
        };
        let json = serde_json::to_string(&host).unwrap();
        let back: SshHost = serde_json::from_str(&json).unwrap();
        assert_eq!(host, back);
    }
}
