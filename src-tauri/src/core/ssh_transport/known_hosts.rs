//! Верификация host-key по `~/.ssh/known_hosts` с TOFU-политикой.
//!
//! Модуль отвечает за *решение* (доверять / спросить пользователя / отклонить),
//! парсинг и запись файла `known_hosts`. Само SSH-подключение — в `connection`.
//! Здесь только чистая логика — полностью юнит-тестируется без сети.

use std::fmt;
use std::path::Path;

use serde::{Deserialize, Serialize};

/// Разобранная строка `known_hosts`: набор host-паттернов, тип ключа и сам ключ
/// (в base64, как в файле).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct KnownHostsEntry {
    /// Список host-паттернов (обычно один, но может быть `host,ip`).
    pub hosts: Vec<String>,
    /// Тип ключа, напр. `ssh-ed25519`, `ecdsa-sha2-nistp256`.
    pub key_type: String,
    /// Ключ в base64 (без типа).
    pub key_base64: String,
}

impl KnownHostsEntry {
    /// Разбирает одну строку `known_hosts`. Возвращает `None` для комментариев,
    /// пустых строк и некорректного формата.
    ///
    /// Формат: `host1,host2 key-type base64[ comment]`. Хэшированные записи
    /// (`|1|...`) не разбираются как совпадающие по имени (возвращается запись
    /// с единственным host-полем «как есть»), т.к. TOFU оперирует plaintext.
    #[must_use]
    pub fn parse_line(line: &str) -> Option<Self> {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            return None;
        }
        // Опциональные маркеры `@revoked` / `@cert-authority` пропускаем.
        let without_marker = trimmed.strip_prefix('@').map_or(trimmed, |rest| {
            rest.split_once(char::is_whitespace)
                .map_or("", |(_, r)| r)
                .trim_start()
        });

        let mut parts = without_marker.split_whitespace();
        let hosts_field = parts.next()?;
        let key_type = parts.next()?;
        let key_base64 = parts.next()?;

        if hosts_field.is_empty() || key_type.is_empty() || key_base64.is_empty() {
            return None;
        }

        let hosts = hosts_field.split(',').map(str::to_string).collect();
        Some(KnownHostsEntry {
            hosts,
            key_type: key_type.to_string(),
            key_base64: key_base64.to_string(),
        })
    }

    /// Совпадает ли запись с указанным host (простое сравнение, без хэшей и
    /// wildcard). `host` может быть alias или адрес.
    #[must_use]
    pub fn matches_host(&self, host: &str) -> bool {
        self.hosts.iter().any(|h| h == host)
    }

    /// Форматирует запись как строку `known_hosts` (без завершающего перевода).
    #[must_use]
    pub fn to_line(&self) -> String {
        format!(
            "{} {} {}",
            self.hosts.join(","),
            self.key_type,
            self.key_base64
        )
    }
}

/// Решение о доверии host-key.
///
/// `rename_all_fields = "camelCase"` — поля структурных вариантов (напр.
/// `known_key_type`) сериализуются в camelCase, как того ожидает зеркальный
/// TS-тип `HostKeyDecision` (`src/types/hostKey.ts`, поле `knownKeyType`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "decision",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase"
)]
pub enum HostKeyDecision {
    /// Ключ известен и совпадает — можно подключаться без вопросов.
    Trusted,
    /// Хост неизвестен — требуется TOFU-подтверждение пользователем.
    Unknown {
        /// Отпечаток для показа пользователю.
        fingerprint: String,
    },
    /// Хост известен, но ключ изменился — потенциальная MITM-атака.
    Changed {
        /// Новый отпечаток.
        fingerprint: String,
        /// Тип ранее известного ключа (для сообщения).
        known_key_type: String,
    },
}

impl HostKeyDecision {
    /// Требуется ли явное подтверждение пользователя (Unknown/Changed).
    #[must_use]
    pub fn needs_confirmation(&self) -> bool {
        !matches!(self, HostKeyDecision::Trusted)
    }
}

/// Верификатор host-key поверх коллекции записей `known_hosts`.
#[derive(Debug, Clone, Default)]
pub struct HostKeyVerifier {
    entries: Vec<KnownHostsEntry>,
}

/// Ошибка чтения/записи `known_hosts`.
#[derive(Debug)]
pub enum KnownHostsError {
    /// Ошибка ввода-вывода.
    Io(std::io::Error),
}

impl fmt::Display for KnownHostsError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            KnownHostsError::Io(e) => write!(f, "ошибка known_hosts: {e}"),
        }
    }
}

impl std::error::Error for KnownHostsError {}

impl From<std::io::Error> for KnownHostsError {
    fn from(e: std::io::Error) -> Self {
        KnownHostsError::Io(e)
    }
}

impl HostKeyVerifier {
    /// Создаёт верификатор из готового набора записей.
    #[must_use]
    pub fn new(entries: Vec<KnownHostsEntry>) -> Self {
        Self { entries }
    }

    /// Парсит содержимое файла `known_hosts` в верификатор.
    #[must_use]
    pub fn parse(content: &str) -> Self {
        let entries = content
            .lines()
            .filter_map(KnownHostsEntry::parse_line)
            .collect();
        Self { entries }
    }

    /// Загружает `known_hosts` из файла. Отсутствие файла → пустой верификатор.
    ///
    /// # Errors
    /// [`KnownHostsError::Io`] при ошибке чтения (кроме `NotFound`).
    pub fn load(path: &Path) -> Result<Self, KnownHostsError> {
        match std::fs::read_to_string(path) {
            Ok(content) => Ok(Self::parse(&content)),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Self::default()),
            Err(e) => Err(KnownHostsError::Io(e)),
        }
    }

    /// Количество записей.
    #[must_use]
    pub fn len(&self) -> usize {
        self.entries.len()
    }

    /// Пуст ли набор.
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    /// Принимает решение по предъявленному ключу.
    ///
    /// `presented_key_type` и `presented_key_base64` — то, что прислал сервер;
    /// `fingerprint` — уже посчитанный отпечаток (SHA256) для показа.
    #[must_use]
    pub fn decide(
        &self,
        host: &str,
        presented_key_type: &str,
        presented_key_base64: &str,
        fingerprint: &str,
    ) -> HostKeyDecision {
        let matching: Vec<&KnownHostsEntry> = self
            .entries
            .iter()
            .filter(|e| e.matches_host(host))
            .collect();

        if matching.is_empty() {
            return HostKeyDecision::Unknown {
                fingerprint: fingerprint.to_string(),
            };
        }

        // Есть запись для хоста: точное совпадение типа+ключа → доверяем.
        let exact = matching
            .iter()
            .any(|e| e.key_type == presented_key_type && e.key_base64 == presented_key_base64);
        if exact {
            return HostKeyDecision::Trusted;
        }

        // Есть запись того же типа ключа, но другой ключ → смена ключа.
        // Иначе (другой тип) — тоже трактуем как смену для того же хоста.
        let known_key_type = matching
            .iter()
            .find(|e| e.key_type == presented_key_type)
            .map_or_else(
                || {
                    matching
                        .first()
                        .map_or_else(String::new, |e| e.key_type.clone())
                },
                |e| e.key_type.clone(),
            );

        HostKeyDecision::Changed {
            fingerprint: fingerprint.to_string(),
            known_key_type,
        }
    }

    /// Добавляет новую запись (после TOFU-подтверждения).
    pub fn add_entry(&mut self, entry: KnownHostsEntry) {
        self.entries.push(entry);
    }

    /// Дописывает запись в файл `known_hosts` (создаёт директории и файл).
    ///
    /// Существующие записи не трогаются (append) — как это делает OpenSSH при
    /// первом подключении.
    ///
    /// # Errors
    /// [`KnownHostsError::Io`] при ошибке записи.
    pub fn append_to_file(path: &Path, entry: &KnownHostsEntry) -> Result<(), KnownHostsError> {
        use std::io::Write;
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let mut file = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(path)?;
        writeln!(file, "{}", entry.to_line())?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ED25519: &str = "ssh-ed25519";
    const KEY_A: &str = "AAAAC3NzaC1lZDI1NTE5AAAAIAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
    const KEY_B: &str = "AAAAC3NzaC1lZDI1NTE5BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB";
    const FP: &str = "SHA256:abcdef";

    fn verifier_with(host: &str, key: &str) -> HostKeyVerifier {
        HostKeyVerifier::parse(&format!("{host} {ED25519} {key}\n"))
    }

    #[test]
    fn parse_simple_line() {
        let entry = KnownHostsEntry::parse_line(&format!("web {ED25519} {KEY_A}")).unwrap();
        assert_eq!(entry.hosts, vec!["web"]);
        assert_eq!(entry.key_type, ED25519);
        assert_eq!(entry.key_base64, KEY_A);
    }

    #[test]
    fn parse_multi_host_line() {
        let entry =
            KnownHostsEntry::parse_line(&format!("web,10.0.0.1 {ED25519} {KEY_A}")).unwrap();
        assert_eq!(entry.hosts, vec!["web", "10.0.0.1"]);
        assert!(entry.matches_host("web"));
        assert!(entry.matches_host("10.0.0.1"));
        assert!(!entry.matches_host("db"));
    }

    #[test]
    fn parse_skips_comments_and_blank() {
        assert!(KnownHostsEntry::parse_line("").is_none());
        assert!(KnownHostsEntry::parse_line("   ").is_none());
        assert!(KnownHostsEntry::parse_line("# comment").is_none());
    }

    #[test]
    fn parse_skips_incomplete() {
        assert!(KnownHostsEntry::parse_line("web").is_none());
        assert!(KnownHostsEntry::parse_line("web ssh-ed25519").is_none());
    }

    #[test]
    fn parse_strips_marker() {
        let entry =
            KnownHostsEntry::parse_line(&format!("@cert-authority web {ED25519} {KEY_A}")).unwrap();
        assert_eq!(entry.hosts, vec!["web"]);
        assert_eq!(entry.key_base64, KEY_A);
    }

    #[test]
    fn to_line_round_trips() {
        let line = format!("web,10.0.0.1 {ED25519} {KEY_A}");
        let entry = KnownHostsEntry::parse_line(&line).unwrap();
        assert_eq!(entry.to_line(), line);
    }

    #[test]
    fn decide_trusted_on_exact_match() {
        let v = verifier_with("web", KEY_A);
        assert_eq!(
            v.decide("web", ED25519, KEY_A, FP),
            HostKeyDecision::Trusted
        );
    }

    #[test]
    fn decide_unknown_for_new_host() {
        let v = verifier_with("web", KEY_A);
        let decision = v.decide("db", ED25519, KEY_A, FP);
        assert_eq!(
            decision,
            HostKeyDecision::Unknown {
                fingerprint: FP.to_string()
            }
        );
        assert!(decision.needs_confirmation());
    }

    #[test]
    fn decide_changed_on_key_mismatch() {
        let v = verifier_with("web", KEY_A);
        let decision = v.decide("web", ED25519, KEY_B, FP);
        assert_eq!(
            decision,
            HostKeyDecision::Changed {
                fingerprint: FP.to_string(),
                known_key_type: ED25519.to_string(),
            }
        );
        assert!(decision.needs_confirmation());
    }

    #[test]
    fn decide_changed_on_different_key_type() {
        let v = verifier_with("web", KEY_A);
        let decision = v.decide("web", "ecdsa-sha2-nistp256", KEY_B, FP);
        match decision {
            HostKeyDecision::Changed { known_key_type, .. } => {
                assert_eq!(known_key_type, ED25519);
            }
            other => panic!("ожидался Changed, получено {other:?}"),
        }
    }

    #[test]
    fn trusted_does_not_need_confirmation() {
        assert!(!HostKeyDecision::Trusted.needs_confirmation());
    }

    #[test]
    fn empty_verifier_reports_unknown() {
        let v = HostKeyVerifier::default();
        assert!(v.is_empty());
        assert_eq!(v.len(), 0);
        assert!(matches!(
            v.decide("web", ED25519, KEY_A, FP),
            HostKeyDecision::Unknown { .. }
        ));
    }

    #[test]
    fn parse_multiple_lines_counts_entries() {
        let v = HostKeyVerifier::parse(&format!(
            "web {ED25519} {KEY_A}\n# comment\ndb {ED25519} {KEY_B}\n"
        ));
        assert_eq!(v.len(), 2);
    }

    #[test]
    fn add_entry_makes_host_trusted() {
        let mut v = HostKeyVerifier::default();
        v.add_entry(KnownHostsEntry {
            hosts: vec!["web".into()],
            key_type: ED25519.into(),
            key_base64: KEY_A.into(),
        });
        assert_eq!(
            v.decide("web", ED25519, KEY_A, FP),
            HostKeyDecision::Trusted
        );
    }

    #[test]
    fn load_missing_file_is_empty() {
        let path = std::env::temp_dir().join("duoleaf-nonexistent-known-hosts-xyz");
        let v = HostKeyVerifier::load(&path).unwrap();
        assert!(v.is_empty());
    }

    #[test]
    fn append_then_load_round_trips() {
        let dir = std::env::temp_dir().join(format!("duoleaf-kh-{}", std::process::id()));
        let path = dir.join("known_hosts");
        let entry = KnownHostsEntry {
            hosts: vec!["web".into()],
            key_type: ED25519.into(),
            key_base64: KEY_A.into(),
        };
        HostKeyVerifier::append_to_file(&path, &entry).unwrap();
        let v = HostKeyVerifier::load(&path).unwrap();
        assert_eq!(
            v.decide("web", ED25519, KEY_A, FP),
            HostKeyDecision::Trusted
        );
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn append_accumulates_entries() {
        let dir = std::env::temp_dir().join(format!("duoleaf-kh2-{}", std::process::id()));
        let path = dir.join("known_hosts");
        for (host, key) in [("web", KEY_A), ("db", KEY_B)] {
            HostKeyVerifier::append_to_file(
                &path,
                &KnownHostsEntry {
                    hosts: vec![host.into()],
                    key_type: ED25519.into(),
                    key_base64: key.into(),
                },
            )
            .unwrap();
        }
        let v = HostKeyVerifier::load(&path).unwrap();
        assert_eq!(v.len(), 2);
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn error_display_and_trait() {
        let err = KnownHostsError::Io(std::io::Error::other("boom"));
        assert!(err.to_string().contains("known_hosts"));
        let _: &dyn std::error::Error = &err;
    }

    #[test]
    fn decision_serializes_with_tag() {
        let json = serde_json::to_string(&HostKeyDecision::Trusted).unwrap();
        assert_eq!(json, r#"{"decision":"trusted"}"#);
        let unknown = serde_json::to_string(&HostKeyDecision::Unknown {
            fingerprint: "fp".into(),
        })
        .unwrap();
        assert!(unknown.contains(r#""decision":"unknown""#));
        assert!(unknown.contains(r#""fingerprint":"fp""#));
    }

    #[test]
    fn changed_serializes_known_key_type_as_camel_case() {
        // Регрессия: поле `known_key_type` обязано сериализоваться как
        // `knownKeyType`, иначе фронтенд-тип `HostKeyDecision`
        // (src/types/hostKey.ts) не распарсит ответ backend'а — там ожидается
        // именно camelCase (как везде в проекте, см. `FileEntry`/`SshHost`).
        let json = serde_json::to_string(&HostKeyDecision::Changed {
            fingerprint: "fp".into(),
            known_key_type: "ssh-ed25519".into(),
        })
        .unwrap();
        assert!(json.contains(r#""knownKeyType":"ssh-ed25519""#));
        assert!(!json.contains("known_key_type"));

        // Деserialization в обратную сторону (frontend -> backend, если бы
        // потребовалось) тоже должна работать с camelCase.
        let back: HostKeyDecision = serde_json::from_str(&json).unwrap();
        assert_eq!(
            back,
            HostKeyDecision::Changed {
                fingerprint: "fp".into(),
                known_key_type: "ssh-ed25519".into(),
            }
        );
    }
}
