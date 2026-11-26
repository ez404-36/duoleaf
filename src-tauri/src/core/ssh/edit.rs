//! Редактирование инвентаря: create / edit / delete / rename хостов
//! внутри [`SshConfigDocument`] с сохранением остального форматирования.

use std::fmt;

use serde::{Deserialize, Serialize};

use super::config::{Directive, HostBlock, Item, SshConfigDocument};
use super::inventory::DEFAULT_SSH_PORT;
use crate::core::fs_error::{one_param, ErrorParams, FsErrorCode, FsErrorKind};

/// Отступ директив по умолчанию для новых блоков.
const DEFAULT_INDENT: &str = "    ";

/// Черновик хоста для create/edit: значения, задаваемые пользователем.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct HostDraft {
    pub hostname: Option<String>,
    pub user: Option<String>,
    pub port: Option<u16>,
    pub identity_file: Option<String>,
}

/// Ошибки редактирования инвентаря.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum HostEditError {
    /// Alias пуст или содержит пробелы.
    InvalidAlias(String),
    /// Хост с таким alias уже существует.
    AliasExists(String),
    /// Хост с таким alias не найден.
    AliasNotFound(String),
}

impl fmt::Display for HostEditError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            // `{a:?}` намеренно: у некорректного alias проблема часто в
            // невидимых символах (пробел, пустая строка) — кавычки и escape
            // делают её различимой в техническом тексте.
            HostEditError::InvalidAlias(a) => write!(f, "некорректный alias: {a:?}"),
            HostEditError::AliasExists(a) => write!(f, "alias уже существует: {a}"),
            HostEditError::AliasNotFound(a) => write!(f, "alias не найден: {a}"),
        }
    }
}

impl std::error::Error for HostEditError {}

impl FsErrorKind for HostEditError {
    fn fs_error_code(&self) -> FsErrorCode {
        match self {
            HostEditError::InvalidAlias(_) => FsErrorCode::SshInvalidAlias,
            HostEditError::AliasExists(_) => FsErrorCode::SshAliasExists,
            HostEditError::AliasNotFound(_) => FsErrorCode::SshAliasNotFound,
        }
    }

    fn fs_error_params(&self) -> ErrorParams {
        let (HostEditError::InvalidAlias(alias)
        | HostEditError::AliasExists(alias)
        | HostEditError::AliasNotFound(alias)) = self;
        one_param("alias", alias.clone())
    }
}

/// Проверяет, что alias пригоден как первый паттерн блока `Host`.
///
/// Alias не должен быть пустым, содержать пробелы или wildcard-символы
/// (`*`, `?`, ведущий `!`) — иначе он перестанет быть конкретным хостом.
fn validate_alias(alias: &str) -> Result<(), HostEditError> {
    if alias.is_empty()
        || alias.chars().any(char::is_whitespace)
        || alias.contains(['*', '?'])
        || alias.starts_with('!')
    {
        return Err(HostEditError::InvalidAlias(alias.to_string()));
    }
    Ok(())
}

/// Находит индекс `Host`-блока, первый паттерн которого равен `alias`.
fn find_block_index(doc: &SshConfigDocument, alias: &str) -> Option<usize> {
    doc.items.iter().position(|item| match item {
        Item::Host(block) => block.pattern_list().first() == Some(&alias),
        Item::Free(_) => false,
    })
}

fn directive(key: &str, value: &str) -> Directive {
    Directive {
        indent: DEFAULT_INDENT.to_string(),
        key: key.to_string(),
        value: value.to_string(),
        raw: None,
    }
}

fn draft_directives(draft: &HostDraft) -> Vec<Directive> {
    let mut out = Vec::new();
    if let Some(hostname) = &draft.hostname {
        out.push(directive("HostName", hostname));
    }
    if let Some(user) = &draft.user {
        out.push(directive("User", user));
    }
    if let Some(port) = draft.port {
        if port != DEFAULT_SSH_PORT {
            out.push(directive("Port", &port.to_string()));
        }
    }
    if let Some(identity) = &draft.identity_file {
        out.push(directive("IdentityFile", identity));
    }
    out
}

/// Добавляет новый `Host`-блок в конец документа.
///
/// # Errors
/// [`HostEditError::InvalidAlias`] при некорректном alias,
/// [`HostEditError::AliasExists`] если хост уже есть.
pub fn create_host(
    doc: &mut SshConfigDocument,
    alias: &str,
    draft: &HostDraft,
) -> Result<(), HostEditError> {
    validate_alias(alias)?;
    if find_block_index(doc, alias).is_some() {
        return Err(HostEditError::AliasExists(alias.to_string()));
    }
    let block = HostBlock {
        indent: String::new(),
        patterns: alias.to_string(),
        directives: draft_directives(draft),
    };
    doc.items.push(Item::Host(block));
    Ok(())
}

/// Перезаписывает директивы существующего хоста, сохраняя комментарии внутри
/// блока и его позицию.
///
/// # Errors
/// [`HostEditError::AliasNotFound`] если хост не найден.
pub fn edit_host(
    doc: &mut SshConfigDocument,
    alias: &str,
    draft: &HostDraft,
) -> Result<(), HostEditError> {
    let idx = find_block_index(doc, alias)
        .ok_or_else(|| HostEditError::AliasNotFound(alias.to_string()))?;
    let Item::Host(block) = &mut doc.items[idx] else {
        unreachable!("find_block_index возвращает индекс только для Host-блоков");
    };

    // Сохраняем комментарии/пустые строки внутри блока, заменяем директивы.
    let comments: Vec<Directive> = block
        .directives
        .iter()
        .filter(|d| !d.is_directive())
        .cloned()
        .collect();

    let mut new_directives = draft_directives(draft);
    new_directives.extend(comments);
    block.directives = new_directives;
    Ok(())
}

/// Удаляет `Host`-блок по alias.
///
/// Завершающие блок строки-комментарии и пустые строки (идущие после последней
/// настоящей директивы) не привязаны к самому хосту семантически, поэтому они
/// сохраняются как свободные строки на месте удалённого блока — иначе удаление
/// хоста «съело» бы, например, комментарий-разделитель перед следующим блоком.
///
/// # Errors
/// [`HostEditError::AliasNotFound`] если хост не найден.
pub fn delete_host(doc: &mut SshConfigDocument, alias: &str) -> Result<(), HostEditError> {
    let idx = find_block_index(doc, alias)
        .ok_or_else(|| HostEditError::AliasNotFound(alias.to_string()))?;
    let Item::Host(block) = &doc.items[idx] else {
        unreachable!("find_block_index возвращает индекс только для Host-блоков");
    };

    // Собираем хвостовые не-директивные строки (комментарии/пустые) блока.
    let trailing_free: Vec<String> = block
        .directives
        .iter()
        .rev()
        .take_while(|d| !d.is_directive())
        .filter_map(|d| d.raw.clone())
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect();

    doc.items.remove(idx);
    for (offset, line) in trailing_free.into_iter().enumerate() {
        doc.items.insert(idx + offset, Item::Free(line));
    }
    Ok(())
}

/// Переименовывает хост: меняет первый паттерн блока `Host`, сохраняя все
/// остальные директивы и дополнительные паттерны.
///
/// # Errors
/// [`HostEditError::InvalidAlias`] при некорректном новом alias,
/// [`HostEditError::AliasNotFound`] если старый alias не найден,
/// [`HostEditError::AliasExists`] если новый alias уже занят.
pub fn rename_host(
    doc: &mut SshConfigDocument,
    old_alias: &str,
    new_alias: &str,
) -> Result<(), HostEditError> {
    validate_alias(new_alias)?;
    if old_alias != new_alias && find_block_index(doc, new_alias).is_some() {
        return Err(HostEditError::AliasExists(new_alias.to_string()));
    }
    let idx = find_block_index(doc, old_alias)
        .ok_or_else(|| HostEditError::AliasNotFound(old_alias.to_string()))?;
    let Item::Host(block) = &mut doc.items[idx] else {
        unreachable!("find_block_index возвращает индекс только для Host-блоков");
    };

    // Заменяем только первый паттерн, дополнительные сохраняем.
    let mut patterns: Vec<String> = block
        .pattern_list()
        .into_iter()
        .map(str::to_string)
        .collect();
    if patterns.is_empty() {
        patterns.push(new_alias.to_string());
    } else {
        patterns[0] = new_alias.to_string();
    }
    block.patterns = patterns.join(" ");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::ssh::inventory::hosts_from_document;

    fn draft(hostname: &str, user: &str, port: u16) -> HostDraft {
        HostDraft {
            hostname: Some(hostname.to_string()),
            user: Some(user.to_string()),
            port: Some(port),
            identity_file: None,
        }
    }

    #[test]
    fn create_adds_host() {
        let mut doc = SshConfigDocument::parse("");
        create_host(&mut doc, "web", &draft("10.0.0.1", "deploy", 2222)).unwrap();
        let hosts = hosts_from_document(&doc);
        assert_eq!(hosts.len(), 1);
        assert_eq!(hosts[0].alias, "web");
        assert_eq!(hosts[0].hostname, "10.0.0.1");
        assert_eq!(hosts[0].user.as_deref(), Some("deploy"));
        assert_eq!(hosts[0].port, 2222);
    }

    #[test]
    fn create_omits_default_port() {
        let mut doc = SshConfigDocument::parse("");
        create_host(&mut doc, "web", &draft("10.0.0.1", "deploy", 22)).unwrap();
        assert!(!doc.render().contains("Port"));
    }

    #[test]
    fn create_with_identity_file() {
        let mut doc = SshConfigDocument::parse("");
        let d = HostDraft {
            identity_file: Some("~/.ssh/id_web".into()),
            ..HostDraft::default()
        };
        create_host(&mut doc, "web", &d).unwrap();
        assert!(doc.render().contains("IdentityFile ~/.ssh/id_web"));
    }

    #[test]
    fn create_rejects_duplicate_alias() {
        let mut doc = SshConfigDocument::parse("Host web\n    HostName 10.0.0.1\n");
        let err = create_host(&mut doc, "web", &HostDraft::default()).unwrap_err();
        assert_eq!(err, HostEditError::AliasExists("web".into()));
    }

    #[test]
    fn create_rejects_empty_alias() {
        let mut doc = SshConfigDocument::parse("");
        let err = create_host(&mut doc, "", &HostDraft::default()).unwrap_err();
        assert!(matches!(err, HostEditError::InvalidAlias(_)));
    }

    #[test]
    fn create_rejects_alias_with_space() {
        let mut doc = SshConfigDocument::parse("");
        assert!(matches!(
            create_host(&mut doc, "a b", &HostDraft::default()).unwrap_err(),
            HostEditError::InvalidAlias(_)
        ));
    }

    #[test]
    fn create_rejects_wildcard_alias() {
        let mut doc = SshConfigDocument::parse("");
        assert!(matches!(
            create_host(&mut doc, "web*", &HostDraft::default()).unwrap_err(),
            HostEditError::InvalidAlias(_)
        ));
        assert!(matches!(
            create_host(&mut doc, "!web", &HostDraft::default()).unwrap_err(),
            HostEditError::InvalidAlias(_)
        ));
    }

    #[test]
    fn edit_replaces_directives_keeps_comments() {
        let mut doc = SshConfigDocument::parse(
            "Host web\n    # keep me\n    HostName 10.0.0.1\n    User old\n",
        );
        edit_host(&mut doc, "web", &draft("10.0.0.99", "new", 22)).unwrap();
        let rendered = doc.render();
        assert!(rendered.contains("# keep me"));
        assert!(rendered.contains("HostName 10.0.0.99"));
        assert!(rendered.contains("User new"));
        assert!(!rendered.contains("User old"));
    }

    #[test]
    fn edit_missing_host_errors() {
        let mut doc = SshConfigDocument::parse("");
        let err = edit_host(&mut doc, "ghost", &HostDraft::default()).unwrap_err();
        assert_eq!(err, HostEditError::AliasNotFound("ghost".into()));
    }

    #[test]
    fn delete_removes_only_target() {
        let mut doc = SshConfigDocument::parse(
            "Host web\n    HostName 10.0.0.1\nHost db\n    HostName 10.0.0.2\n",
        );
        delete_host(&mut doc, "web").unwrap();
        let hosts = hosts_from_document(&doc);
        assert_eq!(hosts.len(), 1);
        assert_eq!(hosts[0].alias, "db");
    }

    #[test]
    fn delete_missing_host_errors() {
        let mut doc = SshConfigDocument::parse("");
        assert_eq!(
            delete_host(&mut doc, "ghost").unwrap_err(),
            HostEditError::AliasNotFound("ghost".into())
        );
    }

    #[test]
    fn delete_preserves_surrounding_free_lines() {
        let text = "# header\nHost web\n    HostName 10.0.0.1\n# footer\n";
        let mut doc = SshConfigDocument::parse(text);
        delete_host(&mut doc, "web").unwrap();
        let rendered = doc.render();
        assert!(rendered.contains("# header"));
        assert!(rendered.contains("# footer"));
        assert!(!rendered.contains("HostName"));
    }

    #[test]
    fn delete_middle_host_keeps_separator_comment_before_next() {
        // Регрессия: комментарий-разделитель между блоками не должен теряться
        // при удалении предыдущего блока.
        let text = "Host web\n    HostName 10.0.0.1\n# --- separator ---\nHost db\n    HostName 10.0.0.2\n";
        let mut doc = SshConfigDocument::parse(text);
        delete_host(&mut doc, "web").unwrap();
        let rendered = doc.render();
        assert!(rendered.contains("# --- separator ---"));
        assert!(rendered.contains("Host db"));
        assert!(!rendered.contains("Host web"));
    }

    #[test]
    fn rename_changes_first_pattern_keeps_extra() {
        let mut doc =
            SshConfigDocument::parse("Host web extra.example.com\n    HostName 10.0.0.1\n");
        rename_host(&mut doc, "web", "web2").unwrap();
        let block = doc.host_blocks().next().unwrap();
        assert_eq!(block.patterns, "web2 extra.example.com");
    }

    #[test]
    fn rename_missing_host_errors() {
        let mut doc = SshConfigDocument::parse("");
        assert_eq!(
            rename_host(&mut doc, "ghost", "new").unwrap_err(),
            HostEditError::AliasNotFound("ghost".into())
        );
    }

    #[test]
    fn rename_to_existing_alias_errors() {
        let mut doc = SshConfigDocument::parse(
            "Host web\n    HostName 10.0.0.1\nHost db\n    HostName 10.0.0.2\n",
        );
        assert_eq!(
            rename_host(&mut doc, "web", "db").unwrap_err(),
            HostEditError::AliasExists("db".into())
        );
    }

    #[test]
    fn rename_to_same_alias_is_noop_ok() {
        let mut doc = SshConfigDocument::parse("Host web\n    HostName 10.0.0.1\n");
        rename_host(&mut doc, "web", "web").unwrap();
        assert_eq!(doc.host_blocks().next().unwrap().patterns, "web");
    }

    #[test]
    fn rename_rejects_invalid_new_alias() {
        let mut doc = SshConfigDocument::parse("Host web\n    HostName 10.0.0.1\n");
        assert!(matches!(
            rename_host(&mut doc, "web", "a b").unwrap_err(),
            HostEditError::InvalidAlias(_)
        ));
    }

    #[test]
    fn error_codes_map_per_variant() {
        assert_eq!(
            HostEditError::InvalidAlias("a b".into()).fs_error_code(),
            FsErrorCode::SshInvalidAlias
        );
        assert_eq!(
            HostEditError::AliasExists("web".into()).fs_error_code(),
            FsErrorCode::SshAliasExists
        );
        assert_eq!(
            HostEditError::AliasNotFound("ghost".into()).fs_error_code(),
            FsErrorCode::SshAliasNotFound
        );
    }

    // Без alias в params переведённое «Хост «{alias}» уже существует»
    // потеряло бы конкретику — плейсхолдер остался бы неподставленным.
    #[test]
    fn every_variant_carries_alias_param() {
        for err in [
            HostEditError::InvalidAlias("a b".into()),
            HostEditError::AliasExists("a b".into()),
            HostEditError::AliasNotFound("a b".into()),
        ] {
            assert_eq!(
                err.fs_error_params().get("alias").map(String::as_str),
                Some("a b"),
                "{err:?}"
            );
        }
    }

    #[test]
    fn empty_alias_is_preserved_as_param() {
        // Пустой alias — валидный ввод пользователя: параметр должен дойти
        // (пустой строкой), а не отсутствовать в карте.
        let params = HostEditError::InvalidAlias(String::new()).fs_error_params();
        assert_eq!(params.get("alias").map(String::as_str), Some(""));
    }

    #[test]
    fn error_display_covers_all_variants() {
        assert!(HostEditError::InvalidAlias("x".into())
            .to_string()
            .contains("некорректный"));
        assert!(HostEditError::AliasExists("x".into())
            .to_string()
            .contains("существует"));
        assert!(HostEditError::AliasNotFound("x".into())
            .to_string()
            .contains("не найден"));
        let _: &dyn std::error::Error = &HostEditError::InvalidAlias("x".into());
    }

    #[test]
    fn create_then_delete_round_trips_to_original() {
        let original = "Host db\n    HostName 10.0.0.2\n";
        let mut doc = SshConfigDocument::parse(original);
        create_host(&mut doc, "web", &draft("10.0.0.1", "deploy", 22)).unwrap();
        delete_host(&mut doc, "web").unwrap();
        assert_eq!(doc.render(), original);
    }
}
