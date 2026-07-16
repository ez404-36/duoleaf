//! Чистое сопоставление имён с шаблоном поиска (Фаза 5, задача 12).
//!
//! Поддерживает glob-подстановки `*` (любая последовательность) и `?` (ровно
//! один символ). Если шаблон не содержит `*`/`?`, применяется подстрочное
//! совпадение (substring) — удобно для быстрого «поиска по части имени».
//! Регистрозависимость управляется флагом. Логика чистая — юнит-тестируется.

/// Скомпилированный матчер имён файлов.
#[derive(Debug, Clone)]
pub struct NameMatcher {
    /// Нормализованный (при case-insensitive — в нижнем регистре) шаблон.
    pattern: String,
    /// Содержит ли шаблон glob-подстановки.
    is_glob: bool,
    /// Учитывать ли регистр.
    case_sensitive: bool,
}

impl NameMatcher {
    /// Строит матчер из шаблона. Пустой шаблон совпадает с любым именем.
    #[must_use]
    pub fn new(pattern: &str, case_sensitive: bool) -> Self {
        let is_glob = pattern.contains('*') || pattern.contains('?');
        let normalized = if case_sensitive {
            pattern.to_string()
        } else {
            pattern.to_lowercase()
        };
        Self {
            pattern: normalized,
            is_glob,
            case_sensitive,
        }
    }

    /// Совпадает ли имя с шаблоном.
    #[must_use]
    pub fn matches(&self, name: &str) -> bool {
        if self.pattern.is_empty() {
            return true;
        }
        let candidate = if self.case_sensitive {
            std::borrow::Cow::Borrowed(name)
        } else {
            std::borrow::Cow::Owned(name.to_lowercase())
        };
        if self.is_glob {
            glob_match(&self.pattern, &candidate)
        } else {
            candidate.contains(self.pattern.as_str())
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

    #[test]
    fn empty_pattern_matches_all() {
        let m = NameMatcher::new("", false);
        assert!(m.matches("anything"));
        assert!(m.matches(""));
    }

    #[test]
    fn substring_match_case_insensitive() {
        let m = NameMatcher::new("Report", false);
        assert!(m.matches("annual_report_2024.pdf"));
        assert!(m.matches("REPORT"));
        assert!(!m.matches("summary.txt"));
    }

    #[test]
    fn substring_match_case_sensitive() {
        let m = NameMatcher::new("Report", true);
        assert!(m.matches("Report.doc"));
        assert!(!m.matches("report.doc"));
    }

    #[test]
    fn glob_star_matches_extension() {
        let m = NameMatcher::new("*.rs", false);
        assert!(m.matches("main.rs"));
        assert!(m.matches("mod.RS"));
        assert!(!m.matches("main.rss"));
        assert!(!m.matches("rs"));
    }

    #[test]
    fn glob_star_matches_prefix() {
        let m = NameMatcher::new("test_*", true);
        assert!(m.matches("test_foo"));
        assert!(m.matches("test_"));
        assert!(!m.matches("footest_"));
    }

    #[test]
    fn glob_question_matches_single_char() {
        let m = NameMatcher::new("file?.txt", true);
        assert!(m.matches("file1.txt"));
        assert!(m.matches("fileA.txt"));
        assert!(!m.matches("file.txt"));
        assert!(!m.matches("file12.txt"));
    }

    #[test]
    fn glob_multiple_stars() {
        let m = NameMatcher::new("*core*test*", true);
        assert!(m.matches("my_core_unit_test_1"));
        assert!(m.matches("coretest"));
        assert!(!m.matches("core_only"));
    }

    #[test]
    fn glob_only_star_matches_all() {
        let m = NameMatcher::new("*", true);
        assert!(m.matches(""));
        assert!(m.matches("whatever"));
    }

    #[test]
    fn glob_exact_no_wildcards_via_star_boundaries() {
        let m = NameMatcher::new("a*c", true);
        assert!(m.matches("ac"));
        assert!(m.matches("abc"));
        assert!(m.matches("aXYZc"));
        assert!(!m.matches("ab"));
        assert!(!m.matches("bc"));
    }

    #[test]
    fn glob_unicode_aware() {
        let m = NameMatcher::new("файл_*.txt", false);
        assert!(m.matches("Файл_отчёт.txt"));
        assert!(!m.matches("file_report.txt"));
    }

    #[test]
    fn glob_backtracking_trailing_mismatch() {
        // '*' должен уметь откатываться, чтобы найти корректное совпадение.
        let m = NameMatcher::new("*abc", true);
        assert!(m.matches("xxabc"));
        assert!(m.matches("abc"));
        assert!(!m.matches("abcx"));
    }
}
