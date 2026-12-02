//! Просмотрщик F3 (read-only): чтение файла с лимитом размера и детектом
//! бинарности (Фаза 4, задача 9b).
//!
//! Логика классификации содержимого — чистая, юнит-тестируемая. Чтение
//! локального файла — здесь; remote-файл скачивается во временный буфер
//! командным слоем и подаётся сюда как байты.

use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::core::fs_error::{FsErrorCode, FsErrorKind};

/// Лимит размера просмотра по умолчанию (8 МиБ).
pub const DEFAULT_VIEW_LIMIT: u64 = 8 * 1024 * 1024;

/// Классифицированное содержимое для просмотрщика.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum ViewContent {
    /// Текстовое содержимое (UTF-8).
    Text { text: String },
    /// Изображение — определено по расширению; передаётся как base64.
    Image { base64: String, mime: String },
    /// Бинарное содержимое (не текст и не картинка) — показываем hex-превью.
    Binary { hex_preview: String, size: u64 },
    /// Файл превышает лимит размера.
    TooLarge { size: u64, limit: u64 },
}

/// Ошибка просмотрщика.
#[derive(Debug)]
pub enum ViewerError {
    /// Ошибка ввода-вывода.
    Io(std::io::Error),
}

impl std::fmt::Display for ViewerError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ViewerError::Io(e) => write!(f, "ошибка ввода-вывода: {e}"),
        }
    }
}

impl std::error::Error for ViewerError {}

impl FsErrorKind for ViewerError {
    fn fs_error_code(&self) -> FsErrorCode {
        match self {
            ViewerError::Io(e) => FsErrorCode::from_io(e),
        }
    }
}

impl From<std::io::Error> for ViewerError {
    fn from(e: std::io::Error) -> Self {
        ViewerError::Io(e)
    }
}

/// Определяет MIME-тип изображения по расширению имени файла.
#[must_use]
pub fn image_mime(name: &str) -> Option<&'static str> {
    let ext = name.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase())?;
    match ext.as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "gif" => Some("image/gif"),
        "webp" => Some("image/webp"),
        "bmp" => Some("image/bmp"),
        "svg" => Some("image/svg+xml"),
        _ => None,
    }
}

/// Эвристика бинарности: содержит ли срез NUL-байт или высокую долю
/// непечатаемых управляющих символов.
#[must_use]
pub fn looks_binary(bytes: &[u8]) -> bool {
    if bytes.contains(&0) {
        return true;
    }
    if bytes.is_empty() {
        return false;
    }
    let sample = &bytes[..bytes.len().min(8192)];
    let non_text = sample
        .iter()
        .filter(|&&b| b < 0x09 || (b > 0x0d && b < 0x20))
        .count();
    // >30% управляющих (кроме tab/newline/cr) → считаем бинарным.
    non_text * 100 / sample.len() > 30
}

/// Простое hex-превью первых `max` байт (для бинарных файлов).
#[must_use]
pub fn hex_preview(bytes: &[u8], max: usize) -> String {
    bytes
        .iter()
        .take(max)
        .map(|b| format!("{b:02x}"))
        .collect::<Vec<_>>()
        .join(" ")
}

/// Классифицирует уже прочитанные байты в [`ViewContent`].
///
/// `name` нужен для определения изображения по расширению. `full_size` —
/// полный размер файла (может быть больше длины `bytes`, если читали с лимитом).
#[must_use]
pub fn classify(name: &str, bytes: &[u8], full_size: u64, limit: u64) -> ViewContent {
    if full_size > limit {
        return ViewContent::TooLarge {
            size: full_size,
            limit,
        };
    }

    if let Some(mime) = image_mime(name) {
        return ViewContent::Image {
            base64: base64_encode(bytes),
            mime: mime.to_string(),
        };
    }

    if looks_binary(bytes) {
        return ViewContent::Binary {
            hex_preview: hex_preview(bytes, 256),
            size: full_size,
        };
    }

    match std::str::from_utf8(bytes) {
        Ok(text) => ViewContent::Text {
            text: text.to_string(),
        },
        Err(_) => ViewContent::Binary {
            hex_preview: hex_preview(bytes, 256),
            size: full_size,
        },
    }
}

/// Читает локальный файл для просмотра, соблюдая лимит размера.
///
/// # Errors
/// [`ViewerError::Io`] при сбое чтения/stat.
pub fn view_local(path: &Path, limit: u64) -> Result<ViewContent, ViewerError> {
    let meta = std::fs::metadata(path)?;
    let size = meta.len();
    if size > limit {
        return Ok(ViewContent::TooLarge { size, limit });
    }
    let bytes = std::fs::read(path)?;
    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or_default();
    Ok(classify(name, &bytes, size, limit))
}

/// Минимальная base64-кодировка (стандартный алфавит, с паддингом).
///
/// Собственная реализация, чтобы не тянуть зависимость ради одной функции.
pub(crate) fn base64_encode(input: &[u8]) -> String {
    const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0];
        let b1 = chunk.get(1).copied().unwrap_or(0);
        let b2 = chunk.get(2).copied().unwrap_or(0);
        let n = (u32::from(b0) << 16) | (u32::from(b1) << 8) | u32::from(b2);
        out.push(ALPHABET[((n >> 18) & 0x3f) as usize] as char);
        out.push(ALPHABET[((n >> 12) & 0x3f) as usize] as char);
        if chunk.len() > 1 {
            out.push(ALPHABET[((n >> 6) & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(ALPHABET[(n & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn image_mime_by_extension() {
        assert_eq!(image_mime("pic.png"), Some("image/png"));
        assert_eq!(image_mime("PIC.JPG"), Some("image/jpeg"));
        assert_eq!(image_mime("a.jpeg"), Some("image/jpeg"));
        assert_eq!(image_mime("i.gif"), Some("image/gif"));
        assert_eq!(image_mime("i.webp"), Some("image/webp"));
        assert_eq!(image_mime("i.bmp"), Some("image/bmp"));
        assert_eq!(image_mime("i.svg"), Some("image/svg+xml"));
        assert_eq!(image_mime("readme.txt"), None);
        assert_eq!(image_mime("noext"), None);
    }

    #[test]
    fn detects_nul_as_binary() {
        assert!(looks_binary(b"abc\0def"));
    }

    #[test]
    fn plain_text_is_not_binary() {
        assert!(!looks_binary(b"hello world\nsecond line\ttab"));
    }

    #[test]
    fn empty_is_not_binary() {
        assert!(!looks_binary(b""));
    }

    #[test]
    fn many_control_chars_is_binary() {
        let data: Vec<u8> = (0..100).map(|_| 0x01).collect();
        assert!(looks_binary(&data));
    }

    #[test]
    fn utf8_cyrillic_is_text() {
        assert!(!looks_binary("Привет, мир!".as_bytes()));
    }

    #[test]
    fn hex_preview_formats_bytes() {
        assert_eq!(hex_preview(&[0x00, 0xff, 0x1a], 10), "00 ff 1a");
        assert_eq!(hex_preview(&[0x00, 0xff, 0x1a], 2), "00 ff");
    }

    #[test]
    fn classify_text() {
        let c = classify("f.txt", b"hello", 5, DEFAULT_VIEW_LIMIT);
        assert_eq!(
            c,
            ViewContent::Text {
                text: "hello".into()
            }
        );
    }

    #[test]
    fn classify_image() {
        let c = classify("p.png", &[1, 2, 3], 3, DEFAULT_VIEW_LIMIT);
        match c {
            ViewContent::Image { mime, base64 } => {
                assert_eq!(mime, "image/png");
                assert!(!base64.is_empty());
            }
            other => panic!("ожидалось Image, получено {other:?}"),
        }
    }

    #[test]
    fn classify_binary() {
        let c = classify("f.bin", b"\0\0\0", 3, DEFAULT_VIEW_LIMIT);
        assert!(matches!(c, ViewContent::Binary { .. }));
    }

    #[test]
    fn classify_invalid_utf8_is_binary() {
        // Невалидный UTF-8 без NUL и без обилия управляющих.
        let c = classify("f.txt", &[0xff, 0xfe, 0x41, 0x42], 4, DEFAULT_VIEW_LIMIT);
        assert!(matches!(c, ViewContent::Binary { .. }));
    }

    #[test]
    fn classify_too_large() {
        let c = classify("f.txt", b"", 100, 50);
        assert_eq!(
            c,
            ViewContent::TooLarge {
                size: 100,
                limit: 50
            }
        );
    }

    #[test]
    fn base64_known_vectors() {
        assert_eq!(base64_encode(b""), "");
        assert_eq!(base64_encode(b"f"), "Zg==");
        assert_eq!(base64_encode(b"fo"), "Zm8=");
        assert_eq!(base64_encode(b"foo"), "Zm9v");
        assert_eq!(base64_encode(b"foob"), "Zm9vYg==");
        assert_eq!(base64_encode(b"fooba"), "Zm9vYmE=");
        assert_eq!(base64_encode(b"foobar"), "Zm9vYmFy");
    }

    #[test]
    fn view_local_reads_text_file() {
        let dir = std::env::temp_dir().join(format!("duoleaf-viewer-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("note.txt");
        std::fs::write(&file, b"content here").unwrap();

        let content = view_local(&file, DEFAULT_VIEW_LIMIT).unwrap();
        assert_eq!(
            content,
            ViewContent::Text {
                text: "content here".into()
            }
        );
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn view_local_respects_limit() {
        let dir = std::env::temp_dir().join(format!("duoleaf-viewer-lim-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("big.txt");
        std::fs::write(&file, vec![b'a'; 1000]).unwrap();

        let content = view_local(&file, 100).unwrap();
        assert!(matches!(content, ViewContent::TooLarge { .. }));
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn view_local_missing_errors() {
        let missing = std::env::temp_dir().join("duoleaf-viewer-missing-xyz");
        assert!(view_local(&missing, DEFAULT_VIEW_LIMIT).is_err());
    }

    #[test]
    fn content_serializes_with_kind_tag() {
        let json = serde_json::to_string(&ViewContent::Text { text: "x".into() }).unwrap();
        assert!(json.contains(r#""kind":"text""#));
    }

    #[test]
    fn error_display_and_trait() {
        let err: ViewerError = std::io::Error::other("x").into();
        assert!(err.to_string().contains("ввода-вывода"));
        let _: &dyn std::error::Error = &err;
    }
}
