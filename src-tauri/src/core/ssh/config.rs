//! Парсер и сериализатор `~/.ssh/config` с сохранением исходной структуры
//! (комментарии, порядок, отступы) для безопасного round-trip редактирования.
//!
//! Мы намеренно НЕ используем внешний парсер: инвентарю нужен round-trip
//! (rename/edit/delete переписывают файл, не разрушая пользовательские
//! комментарии и форматирование), а также сохранение неизвестных директив.

use std::fmt;

/// Одна строка внутри `Host`-блока: сохраняется дословно, но с распознанным
/// ключом/значением, если это директива вида `Key value`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Directive {
    /// Ведущие пробелы/табы (отступ), сохраняются дословно.
    pub indent: String,
    /// Ключ директивы в оригинальном регистре (напр. `HostName`). Пусто для
    /// строк-комментариев и пустых строк.
    pub key: String,
    /// Значение директивы (всё после ключа, с обрезкой ведущего пробела).
    pub value: String,
    /// Полная исходная строка (без `\n`) для строк, которые не являются
    /// директивами (комментарии, пустые). Если `Some`, при сериализации
    /// используется дословно.
    pub raw: Option<String>,
}

impl Directive {
    fn render(&self) -> String {
        if let Some(raw) = &self.raw {
            return raw.clone();
        }
        if self.value.is_empty() {
            format!("{}{}", self.indent, self.key)
        } else {
            format!("{}{} {}", self.indent, self.key, self.value)
        }
    }

    /// Является ли строка настоящей директивой (а не комментарием/пустой).
    #[must_use]
    pub fn is_directive(&self) -> bool {
        self.raw.is_none() && !self.key.is_empty()
    }
}

/// Блок `Host <patterns>` со всеми его директивами.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HostBlock {
    /// Отступ строки `Host` (обычно пусто).
    pub indent: String,
    /// Паттерны после `Host` в исходном виде (напр. `web *.example.com`).
    pub patterns: String,
    /// Строки внутри блока (директивы, комментарии, пустые).
    pub directives: Vec<Directive>,
}

impl HostBlock {
    /// Список паттернов, разбитый по пробелам.
    #[must_use]
    pub fn pattern_list(&self) -> Vec<&str> {
        self.patterns.split_whitespace().collect()
    }

    /// Первое значение директивы с указанным ключом (регистронезависимо).
    #[must_use]
    pub fn get(&self, key: &str) -> Option<&str> {
        self.directives
            .iter()
            .find(|d| d.is_directive() && d.key.eq_ignore_ascii_case(key))
            .map(|d| d.value.as_str())
    }

    fn render(&self) -> String {
        let mut out = format!("{}Host {}", self.indent, self.patterns);
        for d in &self.directives {
            out.push('\n');
            out.push_str(&d.render());
        }
        out
    }
}

/// Элемент документа верхнего уровня: либо `Host`-блок, либо «свободная»
/// строка вне блоков (комментарий/пустая/глобальная директива).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Item {
    /// Строка вне какого-либо `Host`-блока (дословно).
    Free(String),
    /// `Host`-блок.
    Host(HostBlock),
}

/// Распарсенный документ `~/.ssh/config` с сохранением структуры.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct SshConfigDocument {
    pub items: Vec<Item>,
    /// Заканчивался ли исходный текст переводом строки.
    trailing_newline: bool,
}

/// Ошибки парсинга конфигурации.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SshConfigError {
    /// Директива вне какого-либо `Host`-блока не поддерживается инвентарём как
    /// хост, но это не ошибка — сохраняется как Free. Ошибок пока нет, но тип
    /// зарезервирован для строгих правил.
    Empty,
}

impl fmt::Display for SshConfigError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            SshConfigError::Empty => write!(f, "пустая конфигурация"),
        }
    }
}

impl std::error::Error for SshConfigError {}

fn split_indent(line: &str) -> (&str, &str) {
    let end = line
        .char_indices()
        .find(|(_, c)| !c.is_whitespace())
        .map_or(line.len(), |(i, _)| i);
    line.split_at(end)
}

fn parse_directive_line(line: &str) -> Directive {
    let (indent, rest) = split_indent(line);
    let trimmed = rest.trim_end();

    // Комментарий или пустая строка — сохраняем дословно.
    if trimmed.is_empty() || trimmed.starts_with('#') {
        return Directive {
            indent: String::new(),
            key: String::new(),
            value: String::new(),
            raw: Some(line.to_string()),
        };
    }

    // Директива `Key value` или `Key=value`.
    let (key, value) = match trimmed.find(|c: char| c.is_whitespace() || c == '=') {
        Some(pos) => {
            let key = &trimmed[..pos];
            let value = trimmed[pos..]
                .trim_start_matches(|c: char| c.is_whitespace() || c == '=')
                .trim();
            (key.to_string(), value.to_string())
        }
        None => (trimmed.to_string(), String::new()),
    };

    Directive {
        indent: indent.to_string(),
        key,
        value,
        raw: None,
    }
}

impl SshConfigDocument {
    /// Парсит текст конфигурации, сохраняя структуру.
    #[must_use]
    pub fn parse(text: &str) -> Self {
        let trailing_newline = text.ends_with('\n');
        let mut items: Vec<Item> = Vec::new();
        let mut current: Option<HostBlock> = None;

        for line in text.lines() {
            let (indent, rest) = split_indent(line);
            let trimmed = rest.trim_end();
            let is_host = trimmed
                .split_whitespace()
                .next()
                .is_some_and(|w| w.eq_ignore_ascii_case("host"));

            if is_host {
                if let Some(block) = current.take() {
                    items.push(Item::Host(block));
                }
                // Паттерны — всё после первого слова `Host`.
                let patterns = trimmed
                    .trim_start()
                    .split_once(char::is_whitespace)
                    .map_or("", |(_, r)| r)
                    .trim();
                current = Some(HostBlock {
                    indent: indent.to_string(),
                    patterns: patterns.to_string(),
                    directives: Vec::new(),
                });
            } else if let Some(block) = current.as_mut() {
                block.directives.push(parse_directive_line(line));
            } else {
                items.push(Item::Free(line.to_string()));
            }
        }

        if let Some(block) = current.take() {
            items.push(Item::Host(block));
        }

        SshConfigDocument {
            items,
            trailing_newline,
        }
    }

    /// Все `Host`-блоки в порядке следования.
    pub fn host_blocks(&self) -> impl Iterator<Item = &HostBlock> {
        self.items.iter().filter_map(|item| match item {
            Item::Host(block) => Some(block),
            Item::Free(_) => None,
        })
    }

    /// Все `Host`-блоки (мутабельно).
    pub fn host_blocks_mut(&mut self) -> impl Iterator<Item = &mut HostBlock> {
        self.items.iter_mut().filter_map(|item| match item {
            Item::Host(block) => Some(block),
            Item::Free(_) => None,
        })
    }

    /// Сериализует документ обратно в текст, сохраняя исходное форматирование.
    #[must_use]
    pub fn render(&self) -> String {
        let mut out = String::new();
        for (i, item) in self.items.iter().enumerate() {
            if i > 0 {
                out.push('\n');
            }
            match item {
                Item::Free(line) => out.push_str(line),
                Item::Host(block) => out.push_str(&block.render()),
            }
        }
        if self.trailing_newline && !self.items.is_empty() {
            out.push('\n');
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_empty_config() {
        let doc = SshConfigDocument::parse("");
        assert!(doc.items.is_empty());
        assert_eq!(doc.render(), "");
    }

    #[test]
    fn round_trips_simple_host() {
        let text = "Host web\n    HostName 10.0.0.1\n    User deploy\n";
        let doc = SshConfigDocument::parse(text);
        assert_eq!(doc.render(), text);
    }

    #[test]
    fn preserves_comments_and_blank_lines() {
        let text = "# global\n\nHost web\n    # inline comment\n    HostName 10.0.0.1\n\nHost db\n    HostName 10.0.0.2\n";
        let doc = SshConfigDocument::parse(text);
        assert_eq!(doc.render(), text);
    }

    #[test]
    fn parses_host_patterns() {
        let doc = SshConfigDocument::parse("Host web *.example.com\n    HostName 10.0.0.1\n");
        let block = doc.host_blocks().next().unwrap();
        assert_eq!(block.pattern_list(), vec!["web", "*.example.com"]);
    }

    #[test]
    fn get_is_case_insensitive() {
        let doc = SshConfigDocument::parse("Host web\n    hostname 10.0.0.1\n    USER deploy\n");
        let block = doc.host_blocks().next().unwrap();
        assert_eq!(block.get("HostName"), Some("10.0.0.1"));
        assert_eq!(block.get("user"), Some("deploy"));
        assert_eq!(block.get("Port"), None);
    }

    #[test]
    fn handles_equals_separator() {
        let doc = SshConfigDocument::parse("Host web\n    HostName=10.0.0.1\n");
        let block = doc.host_blocks().next().unwrap();
        assert_eq!(block.get("HostName"), Some("10.0.0.1"));
    }

    #[test]
    fn handles_case_insensitive_host_keyword() {
        let doc = SshConfigDocument::parse("HOST web\n    HostName 10.0.0.1\n");
        assert_eq!(doc.host_blocks().count(), 1);
        assert_eq!(doc.host_blocks().next().unwrap().patterns, "web");
    }

    #[test]
    fn free_lines_before_first_host_are_preserved() {
        let text = "# header\nHost web\n    HostName 10.0.0.1\n";
        let doc = SshConfigDocument::parse(text);
        assert!(matches!(doc.items.first(), Some(Item::Free(_))));
        assert_eq!(doc.render(), text);
    }

    #[test]
    fn round_trips_without_trailing_newline() {
        let text = "Host web\n    HostName 10.0.0.1";
        let doc = SshConfigDocument::parse(text);
        assert_eq!(doc.render(), text);
    }

    #[test]
    fn preserves_indentation_style_tabs() {
        let text = "Host web\n\tHostName 10.0.0.1\n";
        let doc = SshConfigDocument::parse(text);
        assert_eq!(doc.render(), text);
        let block = doc.host_blocks().next().unwrap();
        assert_eq!(block.directives[0].indent, "\t");
    }

    #[test]
    fn directive_without_value() {
        let doc = SshConfigDocument::parse("Host web\n    ForwardAgent\n");
        let block = doc.host_blocks().next().unwrap();
        assert!(block.directives[0].is_directive());
        assert_eq!(block.directives[0].key, "ForwardAgent");
        assert_eq!(block.directives[0].value, "");
    }

    #[test]
    fn multiple_hosts_counted() {
        let doc = SshConfigDocument::parse(
            "Host a\n  HostName 1\nHost b\n  HostName 2\nHost c\n  HostName 3\n",
        );
        assert_eq!(doc.host_blocks().count(), 3);
    }

    #[test]
    fn error_display_and_trait() {
        let err = SshConfigError::Empty;
        assert_eq!(err.to_string(), "пустая конфигурация");
        let _: &dyn std::error::Error = &err;
    }
}
