//! Чистое сопоставление имён с шаблоном поиска (Фаза 5, задача 12).
//!
//! Поддерживает три режима ([`MatchMode`]):
//! - glob-подстановки `*` (любая последовательность) и `?` (ровно один
//!   символ); если шаблон не содержит `*`/`?`, применяется подстрочное
//!   совпадение (substring) — удобно для быстрого «поиска по части имени»;
//! - regex — полноценное регулярное выражение (синтаксис crate `regex`),
//!   ищется частичное совпадение (`is_match`), без требования привязки к
//!   началу/концу имени (пользователь сам добавляет `^`/`$` при необходимости).
//!
//! Регистрозависимость управляется флагом. Для glob/substring — приведением к
//! нижнему регистру перед сравнением; для regex — инлайн-флагом `(?i)` в самом
//! паттерне (не трогает юникод-семантику сопоставления, в отличие от
//! `to_lowercase()` на тексте). Логика чистая — юнит-тестируется.

use super::{MatchMode, SearchError};

/// Скомпилированный матчер имён файлов.
#[derive(Debug, Clone)]
pub enum NameMatcher {
    /// Glob (`*`/`?`) или, если шаблон не содержит подстановок,
    /// подстрочное совпадение.
    Glob {
        /// Нормализованный (при case-insensitive — в нижнем регистре) шаблон.
        pattern: String,
        /// Содержит ли шаблон glob-подстановки.
        is_glob: bool,
        /// Учитывать ли регистр.
        case_sensitive: bool,
    },
    /// Регулярное выражение.
    Regex(regex::Regex),
}

impl NameMatcher {
    /// Строит матчер из шаблона в заданном режиме. Пустой glob-шаблон
    /// совпадает с любым именем.
    ///
    /// # Errors
    /// [`SearchError::InvalidPattern`], если `mode == Regex` и шаблон не
    /// компилируется как регулярное выражение.
    pub fn new(pattern: &str, case_sensitive: bool, mode: MatchMode) -> Result<Self, SearchError> {
        match mode {
            MatchMode::Glob => {
                let is_glob = pattern.contains('*') || pattern.contains('?');
                let normalized = if case_sensitive {
                    pattern.to_string()
                } else {
                    pattern.to_lowercase()
                };
                Ok(Self::Glob {
                    pattern: normalized,
                    is_glob,
                    case_sensitive,
                })
            }
            MatchMode::Regex => {
                let with_flags = if case_sensitive {
                    pattern.to_string()
                } else {
                    format!("(?i){pattern}")
                };
                let regex = regex::Regex::new(&with_flags)
                    .map_err(|e| SearchError::InvalidPattern(e.to_string()))?;
                Ok(Self::Regex(regex))
            }
        }
    }

    /// Совпадает ли имя с шаблоном.
    #[must_use]
    pub fn matches(&self, name: &str) -> bool {
        match self {
            Self::Glob {
                pattern,
                is_glob,
                case_sensitive,
            } => {
                if pattern.is_empty() {
                    return true;
                }
                let candidate = if *case_sensitive {
                    std::borrow::Cow::Borrowed(name)
                } else {
                    std::borrow::Cow::Owned(name.to_lowercase())
                };
                if *is_glob {
                    glob_match(pattern, &candidate)
                } else {
                    candidate.contains(pattern.as_str())
                }
            }
            Self::Regex(regex) => regex.is_match(name),
        }
    }
}

/// Сопоставляет строку с glob-шаблоном (`*`, `?`) по символам (Unicode-aware).
///
/// Итеративный алгоритм с backtracking по последней `*` — O(n·m) в худшем
/// случае, без рекурсии и без аллокаций регэкспа.
fn glob_match(pattern: &str, text: &str) -> bool {
    let pat: Vec<char> = pattern.chars().collect();
    let txt: Vec<char> = text.chars().collect();

    let mut p = 0usize; // индекс в шаблоне
    let mut t = 0usize; // индекс в тексте
    let mut star_p: Option<usize> = None; // позиция последней '*' в шаблоне
    let mut star_t = 0usize; // позиция в тексте на момент этой '*'

    while t < txt.len() {
        if p < pat.len() && (pat[p] == '?' || pat[p] == txt[t]) {
            p += 1;
            t += 1;
        } else if p < pat.len() && pat[p] == '*' {
            star_p = Some(p);
            star_t = t;
            p += 1;
        } else if let Some(sp) = star_p {
            // Backtrack: '*' поглощает ещё один символ текста.
            p = sp + 1;
            star_t += 1;
            t = star_t;
        } else {
            return false;
        }
    }

    // Остаток шаблона должен состоять только из '*'.
    while p < pat.len() && pat[p] == '*' {
        p += 1;
    }
    p == pat.len()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn glob(pattern: &str, case_sensitive: bool) -> NameMatcher {
        NameMatcher::new(pattern, case_sensitive, MatchMode::Glob).unwrap()
    }

    fn regex_matcher(pattern: &str, case_sensitive: bool) -> Result<NameMatcher, SearchError> {
        NameMatcher::new(pattern, case_sensitive, MatchMode::Regex)
    }

    #[test]
    fn empty_pattern_matches_all() {
        let m = glob("", false);
        assert!(m.matches("anything"));
        assert!(m.matches(""));
    }

    #[test]
    fn substring_match_case_insensitive() {
        let m = glob("Report", false);
        assert!(m.matches("annual_report_2024.pdf"));
        assert!(m.matches("REPORT"));
        assert!(!m.matches("summary.txt"));
    }

    #[test]
    fn substring_match_case_sensitive() {
        let m = glob("Report", true);
        assert!(m.matches("Report.doc"));
        assert!(!m.matches("report.doc"));
    }

    #[test]
    fn glob_star_matches_extension() {
        let m = glob("*.rs", false);
        assert!(m.matches("main.rs"));
        assert!(m.matches("mod.RS"));
        assert!(!m.matches("main.rss"));
        assert!(!m.matches("rs"));
    }

    #[test]
    fn glob_star_matches_prefix() {
        let m = glob("test_*", true);
        assert!(m.matches("test_foo"));
        assert!(m.matches("test_"));
        assert!(!m.matches("footest_"));
    }

    #[test]
    fn glob_question_matches_single_char() {
        let m = glob("file?.txt", true);
        assert!(m.matches("file1.txt"));
        assert!(m.matches("fileA.txt"));
        assert!(!m.matches("file.txt"));
        assert!(!m.matches("file12.txt"));
    }

    #[test]
    fn glob_multiple_stars() {
        let m = glob("*core*test*", true);
        assert!(m.matches("my_core_unit_test_1"));
        assert!(m.matches("coretest"));
        assert!(!m.matches("core_only"));
    }

    #[test]
    fn glob_only_star_matches_all() {
        let m = glob("*", true);
        assert!(m.matches(""));
        assert!(m.matches("whatever"));
    }

    #[test]
    fn glob_exact_no_wildcards_via_star_boundaries() {
        let m = glob("a*c", true);
        assert!(m.matches("ac"));
        assert!(m.matches("abc"));
        assert!(m.matches("aXYZc"));
        assert!(!m.matches("ab"));
        assert!(!m.matches("bc"));
    }

    #[test]
    fn glob_unicode_aware() {
        let m = glob("файл_*.txt", false);
        assert!(m.matches("Файл_отчёт.txt"));
        assert!(!m.matches("file_report.txt"));
    }

    #[test]
    fn glob_backtracking_trailing_mismatch() {
        // '*' должен уметь откатываться, чтобы найти корректное совпадение.
        let m = glob("*abc", true);
        assert!(m.matches("xxabc"));
        assert!(m.matches("abc"));
        assert!(!m.matches("abcx"));
    }

    #[test]
    fn regex_matches_pattern() {
        let m = regex_matcher(r"^lib.*\.rs$", true).unwrap();
        assert!(m.matches("lib.rs"));
        assert!(m.matches("libfoo.rs"));
        assert!(!m.matches("main.rs"));
    }

    #[test]
    fn regex_partial_match_not_anchored() {
        let m = regex_matcher(r"report_\d+", true).unwrap();
        assert!(m.matches("annual_report_2024.pdf"));
        assert!(!m.matches("report.pdf"));
    }

    #[test]
    fn regex_case_sensitive() {
        let m = regex_matcher("Report", true).unwrap();
        assert!(m.matches("Report.doc"));
        assert!(!m.matches("report.doc"));
    }

    #[test]
    fn regex_case_insensitive_uses_inline_flag() {
        let m = regex_matcher("report", false).unwrap();
        assert!(m.matches("REPORT.DOC"));
        assert!(m.matches("Report.doc"));
    }

    #[test]
    fn regex_invalid_pattern_returns_error() {
        let err = regex_matcher("(", true).unwrap_err();
        assert!(matches!(err, SearchError::InvalidPattern(_)));
    }

    #[test]
    fn regex_unicode_aware() {
        let m = regex_matcher(r"^Файл_.*\.txt$", false).unwrap();
        assert!(m.matches("файл_отчёт.txt"));
        assert!(!m.matches("file_report.txt"));
    }
}
