//! Рекурсивный поиск файлов по SFTP/локальной ФС без remote exec
//! (Фаза 5, задача 12).
//!
//! Поиск = обход дерева через абстрактный [`DirLister`]. Результаты стримятся
//! батчами через колбэк; поддерживаются hard-отмена ([`CancellationToken`]),
//! лимит глубины и лимит числа результатов. Алгоритм обхода не зависит от
//! источника (local/remote) — конкретные адаптеры реализуют [`DirLister`].
//!
//! Сопоставление имён — в [`matcher`] (чистая логика). Обход — здесь; тестируется
//! на in-memory-листере, реальный SFTP покрывается интеграционным тестом.

pub mod listers;
pub mod matcher;

use std::collections::VecDeque;
use std::fmt;

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use tokio_util::sync::CancellationToken;

use matcher::NameMatcher;

use crate::core::fs_error::{CommandError, FsErrorCode, FsErrorKind};

/// Режим сопоставления имени с шаблоном поиска.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MatchMode {
    /// Glob (`*`/`?`) или подстрока, если шаблон без подстановок.
    #[default]
    Glob,
    /// Регулярное выражение (синтаксис crate `regex`).
    Regex,
}

/// Параметры поискового запроса.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchQuery {
    /// Корневой путь для обхода.
    pub root: String,
    /// Шаблон имени — трактуется согласно [`SearchQuery::mode`].
    pub pattern: String,
    /// Учитывать ли регистр.
    #[serde(default)]
    pub case_sensitive: bool,
    /// Режим сопоставления шаблона (glob по умолчанию — обратная
    /// совместимость со старыми вызовами без этого поля).
    #[serde(default)]
    pub mode: MatchMode,
    /// Максимальная глубина обхода (0 = только корень). `None` = без лимита.
    #[serde(default)]
    pub max_depth: Option<usize>,
    /// Максимальное число результатов. `None` = без лимита.
    #[serde(default)]
    pub max_results: Option<usize>,
}

/// Одно найденное совпадение.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    /// Полный путь к найденной записи.
    pub path: String,
    /// Имя записи (последний компонент).
    pub name: String,
    /// Является ли запись директорией.
    pub is_dir: bool,
}

/// Одна запись при листинге директории (минимум для обхода).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ListedEntry {
    /// Имя записи (без пути).
    pub name: String,
    /// Является ли директорией (для рекурсии).
    pub is_dir: bool,
    /// Является ли симлинком (симлинки не следуются во избежание циклов).
    pub is_symlink: bool,
}

/// Ошибка поиска.
#[derive(Debug)]
pub enum SearchError {
    /// Поиск отменён пользователем. Не ошибка для UI — сообщается отдельным
    /// флагом `cancelled`, поэтому переводимого кода у варианта нет.
    Cancelled,
    /// Шаблон поиска не скомпилировался (невалидный regex).
    InvalidPattern(String),
}

impl fmt::Display for SearchError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            SearchError::Cancelled => write!(f, "поиск отменён"),
            SearchError::InvalidPattern(msg) => write!(f, "неверный шаблон поиска: {msg}"),
        }
    }
}

impl std::error::Error for SearchError {}

impl FsErrorKind for SearchError {
    fn fs_error_code(&self) -> FsErrorCode {
        match self {
            SearchError::InvalidPattern(_) => FsErrorCode::SearchInvalidPattern,
            // Отмена обрабатывается веткой `cancelled: true` и до перевода не
            // доходит; код `Other` — честный фолбэк, а не маскировка.
            SearchError::Cancelled => FsErrorCode::Other,
        }
    }
}

/// Абстрактный листер директорий для обхода (local/remote).
#[async_trait]
pub trait DirLister: Send + Sync {
    /// Соединяет путь директории с именем дочерней записи (POSIX или native).
    fn join(&self, base: &str, name: &str) -> String;

    /// Возвращает записи директории (без `.`/`..`). Ошибки листинга отдельных
    /// поддиректорий не должны прерывать весь поиск (обрабатываются вызывающим).
    ///
    /// Ошибка структурная ([`CommandError`]), а не строка: при обходе системных
    /// каталогов `Permission denied` возникает массово, и UI должен показать
    /// «Нет доступа», а не дамп `os error 13` в локали ОС.
    ///
    /// # Errors
    /// [`CommandError`] с кодом ФС при сбое листинга директории.
    async fn list(&self, path: &str) -> Result<Vec<ListedEntry>, CommandError>;
}

/// Результат завершённого обхода.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SearchOutcome {
    /// Сколько совпадений найдено.
    pub matched: usize,
    /// Достигнут ли лимит результатов (обход остановлен досрочно).
    pub truncated: bool,
    /// Директории, которые не удалось прочитать (путь + структурная причина).
    pub errors: Vec<(String, CommandError)>,
}

/// Выполняет рекурсивный поиск (BFS) с батчевым стримингом результатов.
///
/// `on_batch` вызывается по мере накопления совпадений (батчами размера
/// `batch_size`, а также финальным неполным батчем). Отмена проверяется перед
/// листингом каждой директории и перед выдачей каждого батча.
///
/// Ошибки листинга отдельных директорий не прерывают обход — накапливаются в
/// [`SearchOutcome::errors`] (напр. `Permission denied` на поддиректории).
///
/// # Errors
/// [`SearchError::Cancelled`], если поиск отменён до завершения.
/// [`SearchError::InvalidPattern`], если шаблон не скомпилировался (напр.
/// невалидный regex) — возвращается сразу, до начала обхода.
pub async fn search<L>(
    lister: &L,
    query: &SearchQuery,
    batch_size: usize,
    cancel: &CancellationToken,
    mut on_batch: impl FnMut(Vec<SearchHit>),
) -> Result<SearchOutcome, SearchError>
where
    L: DirLister + ?Sized,
{
    let matcher = NameMatcher::new(&query.pattern, query.case_sensitive, query.mode)?;
    let batch_size = batch_size.max(1);

    let mut queue: VecDeque<(String, usize)> = VecDeque::new();
    queue.push_back((query.root.clone(), 0));

    let mut batch: Vec<SearchHit> = Vec::with_capacity(batch_size);
    let mut matched = 0usize;
    let mut truncated = false;
    let mut errors: Vec<(String, CommandError)> = Vec::new();

    'outer: while let Some((dir, depth)) = queue.pop_front() {
        if cancel.is_cancelled() {
            return Err(SearchError::Cancelled);
        }

        let entries = match lister.list(&dir).await {
            Ok(entries) => entries,
            Err(e) => {
                errors.push((dir.clone(), e));
                continue;
            }
        };

        for entry in entries {
            let full = lister.join(&dir, &entry.name);
            if matcher.matches(&entry.name) {
                batch.push(SearchHit {
                    path: full.clone(),
                    name: entry.name.clone(),
                    is_dir: entry.is_dir,
                });
                matched += 1;

                if batch.len() >= batch_size {
                    if cancel.is_cancelled() {
                        return Err(SearchError::Cancelled);
                    }
                    on_batch(std::mem::take(&mut batch));
                    batch = Vec::with_capacity(batch_size);
                }

                if let Some(limit) = query.max_results {
                    if matched >= limit {
                        truncated = true;
                        break 'outer;
                    }
                }
            }

            // Рекурсия в поддиректории (симлинки не следуются — защита от циклов).
            if entry.is_dir && !entry.is_symlink {
                let within_depth = query.max_depth.is_none_or(|max| depth < max);
                if within_depth {
                    queue.push_back((full, depth + 1));
                }
            }
        }
    }

    if !batch.is_empty() {
        on_batch(batch);
    }

    Ok(SearchOutcome {
        matched,
        truncated,
        errors,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;
    use std::sync::{Arc, Mutex};

    /// In-memory листер: карта путь → записи. Для отдельных путей можно задать
    /// ошибку листинга.
    struct MemLister {
        dirs: HashMap<String, Vec<ListedEntry>>,
        errors: HashMap<String, CommandError>,
    }

    impl MemLister {
        fn new() -> Self {
            Self {
                dirs: HashMap::new(),
                errors: HashMap::new(),
            }
        }

        fn dir(mut self, path: &str, entries: &[(&str, bool)]) -> Self {
            let list = entries
                .iter()
                .map(|(name, is_dir)| ListedEntry {
                    name: (*name).to_string(),
                    is_dir: *is_dir,
                    is_symlink: false,
                })
                .collect();
            self.dirs.insert(path.to_string(), list);
            self
        }

        fn symlink_dir(mut self, path: &str, name: &str) -> Self {
            self.dirs
                .entry(path.to_string())
                .or_default()
                .push(ListedEntry {
                    name: name.to_string(),
                    is_dir: true,
                    is_symlink: true,
                });
            self
        }

        fn fail(mut self, path: &str, code: FsErrorCode, msg: &str) -> Self {
            self.errors
                .insert(path.to_string(), CommandError::new(code, msg));
            self
        }
    }

    #[async_trait]
    impl DirLister for MemLister {
        fn join(&self, base: &str, name: &str) -> String {
            if base == "/" {
                format!("/{name}")
            } else {
                format!("{base}/{name}")
            }
        }

        async fn list(&self, path: &str) -> Result<Vec<ListedEntry>, CommandError> {
            if let Some(err) = self.errors.get(path) {
                return Err(err.clone());
            }
            Ok(self.dirs.get(path).cloned().unwrap_or_default())
        }
    }

    fn query(root: &str, pattern: &str) -> SearchQuery {
        SearchQuery {
            root: root.to_string(),
            pattern: pattern.to_string(),
            case_sensitive: false,
            mode: MatchMode::Glob,
            max_depth: None,
            max_results: None,
        }
    }

    type HitSink = Arc<Mutex<Vec<SearchHit>>>;

    fn collect() -> (HitSink, impl FnMut(Vec<SearchHit>)) {
        let hits: HitSink = Arc::new(Mutex::new(Vec::new()));
        let cl = Arc::clone(&hits);
        (hits, move |batch| cl.lock().unwrap().extend(batch))
    }

    #[tokio::test]
    async fn finds_matches_recursively() {
        let lister = MemLister::new()
            .dir("/", &[("src", true), ("readme.md", false)])
            .dir(
                "/src",
                &[("main.rs", false), ("lib.rs", false), ("sub", true)],
            )
            .dir("/src/sub", &[("mod.rs", false)]);
        let (hits, on_batch) = collect();
        let cancel = CancellationToken::new();

        let outcome = search(&lister, &query("/", "*.rs"), 10, &cancel, on_batch)
            .await
            .unwrap();

        let mut names: Vec<String> = hits
            .lock()
            .unwrap()
            .iter()
            .map(|h| h.name.clone())
            .collect();
        names.sort();
        assert_eq!(names, ["lib.rs", "main.rs", "mod.rs"]);
        assert_eq!(outcome.matched, 3);
        assert!(!outcome.truncated);
        assert!(outcome.errors.is_empty());
    }

    #[tokio::test]
    async fn streams_in_batches() {
        let lister = MemLister::new().dir(
            "/",
            &[
                ("a.txt", false),
                ("b.txt", false),
                ("c.txt", false),
                ("d.txt", false),
            ],
        );
        let batches = Arc::new(Mutex::new(Vec::<usize>::new()));
        let cl = Arc::clone(&batches);
        let cancel = CancellationToken::new();

        search(&lister, &query("/", "*.txt"), 2, &cancel, |b| {
            cl.lock().unwrap().push(b.len());
        })
        .await
        .unwrap();

        // 4 совпадения при batch_size=2 → батчи [2, 2].
        assert_eq!(*batches.lock().unwrap(), vec![2, 2]);
    }

    #[tokio::test]
    async fn emits_final_partial_batch() {
        let lister =
            MemLister::new().dir("/", &[("a.txt", false), ("b.txt", false), ("c.txt", false)]);
        let batches = Arc::new(Mutex::new(Vec::<usize>::new()));
        let cl = Arc::clone(&batches);
        let cancel = CancellationToken::new();

        search(&lister, &query("/", "*.txt"), 2, &cancel, |b| {
            cl.lock().unwrap().push(b.len());
        })
        .await
        .unwrap();

        // 3 совпадения при batch_size=2 → [2, 1].
        assert_eq!(*batches.lock().unwrap(), vec![2, 1]);
    }

    #[tokio::test]
    async fn respects_depth_limit() {
        let lister = MemLister::new()
            .dir("/", &[("top.txt", false), ("d1", true)])
            .dir("/d1", &[("mid.txt", false), ("d2", true)])
            .dir("/d1/d2", &[("deep.txt", false)]);
        let (hits, on_batch) = collect();
        let cancel = CancellationToken::new();

        // max_depth=1: корень (0) + d1 (1); /d1/d2 не листается.
        let mut q = query("/", "*.txt");
        q.max_depth = Some(1);
        search(&lister, &q, 10, &cancel, on_batch).await.unwrap();

        let mut names: Vec<String> = hits
            .lock()
            .unwrap()
            .iter()
            .map(|h| h.name.clone())
            .collect();
        names.sort();
        assert_eq!(names, ["mid.txt", "top.txt"]);
    }

    #[tokio::test]
    async fn depth_zero_lists_only_root() {
        let lister = MemLister::new()
            .dir("/", &[("top.txt", false), ("d1", true)])
            .dir("/d1", &[("mid.txt", false)]);
        let (hits, on_batch) = collect();
        let cancel = CancellationToken::new();

        let mut q = query("/", "*.txt");
        q.max_depth = Some(0);
        search(&lister, &q, 10, &cancel, on_batch).await.unwrap();

        let names: Vec<String> = hits
            .lock()
            .unwrap()
            .iter()
            .map(|h| h.name.clone())
            .collect();
        assert_eq!(names, ["top.txt"]);
    }

    #[tokio::test]
    async fn respects_result_limit_and_truncates() {
        let lister = MemLister::new().dir(
            "/",
            &[
                ("a.txt", false),
                ("b.txt", false),
                ("c.txt", false),
                ("d.txt", false),
            ],
        );
        let (hits, on_batch) = collect();
        let cancel = CancellationToken::new();

        let mut q = query("/", "*.txt");
        q.max_results = Some(2);
        let outcome = search(&lister, &q, 10, &cancel, on_batch).await.unwrap();

        assert_eq!(outcome.matched, 2);
        assert!(outcome.truncated);
        assert_eq!(hits.lock().unwrap().len(), 2);
    }

    #[tokio::test]
    async fn cancel_before_start_returns_cancelled() {
        let lister = MemLister::new().dir("/", &[("a.txt", false)]);
        let (_hits, on_batch) = collect();
        let cancel = CancellationToken::new();
        cancel.cancel();

        let result = search(&lister, &query("/", "*"), 10, &cancel, on_batch).await;
        assert!(matches!(result, Err(SearchError::Cancelled)));
    }

    #[tokio::test]
    async fn lister_error_does_not_abort_search() {
        let lister = MemLister::new()
            .dir("/", &[("ok.txt", false), ("locked", true)])
            .fail(
                "/locked",
                FsErrorCode::PermissionDenied,
                "ошибка ввода-вывода: Отказано в доступе (os error 13)",
            );
        let (hits, on_batch) = collect();
        let cancel = CancellationToken::new();

        let outcome = search(&lister, &query("/", "*.txt"), 10, &cancel, on_batch)
            .await
            .unwrap();

        assert_eq!(hits.lock().unwrap().len(), 1);
        assert_eq!(outcome.errors.len(), 1);
        assert_eq!(outcome.errors[0].0, "/locked");
        // Ошибка обхода несёт код, а не только строку: UI покажет «Нет
        // доступа», а не дамп `os error 13` в локали ОС.
        assert_eq!(outcome.errors[0].1.code, FsErrorCode::PermissionDenied);
        assert!(
            outcome.errors[0].1.message.contains("os error 13"),
            "техническая деталь сохранена для диагностики"
        );
    }

    #[tokio::test]
    async fn lister_errors_keep_distinct_codes_per_directory() {
        // Разные причины отказа не схлопываются в одну категорию.
        let lister = MemLister::new()
            .dir("/", &[("locked", true), ("gone", true)])
            .fail("/locked", FsErrorCode::PermissionDenied, "denied")
            .fail("/gone", FsErrorCode::NotFound, "no such file");
        let cancel = CancellationToken::new();

        let outcome = search(&lister, &query("/", "*.txt"), 10, &cancel, |_| {})
            .await
            .unwrap();

        let mut codes: Vec<(String, FsErrorCode)> = outcome
            .errors
            .iter()
            .map(|(path, e)| (path.clone(), e.code))
            .collect();
        codes.sort_by(|a, b| a.0.cmp(&b.0));
        assert_eq!(
            codes,
            vec![
                ("/gone".to_string(), FsErrorCode::NotFound),
                ("/locked".to_string(), FsErrorCode::PermissionDenied),
            ]
        );
    }

    #[tokio::test]
    async fn does_not_follow_symlink_dirs() {
        let lister = MemLister::new()
            .dir("/", &[("real", true)])
            .symlink_dir("/", "loop")
            .dir("/real", &[("f.txt", false)])
            .dir("/loop", &[("should_not_visit.txt", false)]);
        let (hits, on_batch) = collect();
        let cancel = CancellationToken::new();

        search(&lister, &query("/", "*.txt"), 10, &cancel, on_batch)
            .await
            .unwrap();

        let names: Vec<String> = hits
            .lock()
            .unwrap()
            .iter()
            .map(|h| h.name.clone())
            .collect();
        assert_eq!(names, ["f.txt"]);
    }

    #[tokio::test]
    async fn batch_size_zero_is_clamped() {
        let lister = MemLister::new().dir("/", &[("a", false), ("b", false)]);
        let (hits, on_batch) = collect();
        let cancel = CancellationToken::new();
        // batch_size 0 → клампится к 1; поиск завершается.
        search(&lister, &query("/", "*"), 0, &cancel, on_batch)
            .await
            .unwrap();
        assert_eq!(hits.lock().unwrap().len(), 2);
    }

    #[test]
    fn error_display_and_std_error() {
        assert!(SearchError::Cancelled.to_string().contains("отменён"));
        assert!(SearchError::InvalidPattern("x".into())
            .to_string()
            .contains("шаблон"));
        let _: &dyn std::error::Error = &SearchError::Cancelled;
    }

    #[test]
    fn error_codes_map_per_variant() {
        assert_eq!(
            SearchError::InvalidPattern("(".into()).fs_error_code(),
            FsErrorCode::SearchInvalidPattern
        );
        assert_eq!(SearchError::Cancelled.fs_error_code(), FsErrorCode::Other);
    }

    #[test]
    fn invalid_pattern_keeps_regex_detail_in_message() {
        // Текст regex-крейта («unclosed group») — единственная подсказка, что
        // именно не так с шаблоном: он обязан дойти до диагностики.
        let err = CommandError::from_err(SearchError::InvalidPattern(
            "regex parse error: unclosed group".into(),
        ));
        assert_eq!(err.code, FsErrorCode::SearchInvalidPattern);
        assert!(err.message.contains("unclosed group"));
    }

    #[test]
    fn query_and_hit_serialize_camel_case() {
        let q = SearchQuery {
            root: "/".into(),
            pattern: "*.rs".into(),
            case_sensitive: true,
            mode: MatchMode::Glob,
            max_depth: Some(3),
            max_results: Some(100),
        };
        let json = serde_json::to_string(&q).unwrap();
        assert!(json.contains(r#""caseSensitive":true"#));
        assert!(json.contains(r#""maxDepth":3"#));
        assert!(json.contains(r#""mode":"glob""#));
        let back: SearchQuery = serde_json::from_str(&json).unwrap();
        assert_eq!(q, back);

        let hit = SearchHit {
            path: "/a/b".into(),
            name: "b".into(),
            is_dir: false,
        };
        let json = serde_json::to_string(&hit).unwrap();
        assert!(json.contains(r#""isDir":false"#));
    }

    #[test]
    fn query_without_mode_field_defaults_to_glob() {
        // Обратная совместимость: старый JSON без поля `mode` парсится как glob.
        let json = r#"{"root":"/","pattern":"*.rs"}"#;
        let q: SearchQuery = serde_json::from_str(json).unwrap();
        assert_eq!(q.mode, MatchMode::Glob);
    }

    #[test]
    fn mode_serializes_lowercase() {
        let json = serde_json::to_string(&MatchMode::Regex).unwrap();
        assert_eq!(json, r#""regex""#);
        let json = serde_json::to_string(&MatchMode::Glob).unwrap();
        assert_eq!(json, r#""glob""#);
    }

    #[tokio::test]
    async fn regex_mode_finds_matches_recursively() {
        let lister = MemLister::new()
            .dir("/", &[("src", true), ("readme.md", false)])
            .dir(
                "/src",
                &[("main.rs", false), ("lib.rs", false), ("sub", true)],
            )
            .dir("/src/sub", &[("mod.rs", false)]);
        let (hits, on_batch) = collect();
        let cancel = CancellationToken::new();

        let mut q = query("/", r"^lib.*\.rs$|^mod\.rs$");
        q.mode = MatchMode::Regex;
        search(&lister, &q, 10, &cancel, on_batch).await.unwrap();

        let mut names: Vec<String> = hits
            .lock()
            .unwrap()
            .iter()
            .map(|h| h.name.clone())
            .collect();
        names.sort();
        assert_eq!(names, ["lib.rs", "mod.rs"]);
    }

    #[tokio::test]
    async fn regex_mode_invalid_pattern_returns_error_before_traversal() {
        let lister = MemLister::new().dir("/", &[("a.txt", false)]);
        let cancel = CancellationToken::new();

        let mut q = query("/", "(");
        q.mode = MatchMode::Regex;
        let result = search(&lister, &q, 10, &cancel, |_| {}).await;

        assert!(matches!(result, Err(SearchError::InvalidPattern(_))));
    }
}
