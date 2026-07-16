//! Общая модель изменения атрибутов файла (Фаза 3): chmod/chown/utimes.
//!
//! Чистая структура-описание изменений — без ввода-вывода. Применяется как к
//! local (`local_fs`), так и к remote (`sftp_native::attrs`). Каждое поле
//! опционально: `None` = «не менять».

use serde::{Deserialize, Serialize};

/// Набор изменений атрибутов файла. Поля с `None` не трогаются.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AttrChange {
    /// Новые mode-биты (0o0000..=0o7777).
    pub mode: Option<u32>,
    /// Новый uid владельца.
    pub uid: Option<u32>,
    /// Новый gid группы.
    pub gid: Option<u32>,
    /// Новое время последнего доступа (unix, секунды).
    pub atime: Option<u32>,
    /// Новое время последней модификации (unix, секунды).
    pub mtime: Option<u32>,
}

impl AttrChange {
    /// Есть ли хоть одно изменение.
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.mode.is_none()
            && self.uid.is_none()
            && self.gid.is_none()
            && self.atime.is_none()
            && self.mtime.is_none()
    }

    /// Нормализует mode, оставляя только младшие 12 бит (rwx + setuid/gid/sticky).
    #[must_use]
    pub fn with_normalized_mode(mut self) -> Self {
        self.mode = self.mode.map(|m| m & 0o7777);
        self
    }
}

/// Биты прав для одной триады (owner/group/other): чтение/запись/исполнение.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RwxTriad {
    pub read: bool,
    pub write: bool,
    pub execute: bool,
}

impl RwxTriad {
    /// Извлекает триаду из 3-битного значения (0..=7).
    #[must_use]
    pub fn from_bits(bits: u32) -> Self {
        Self {
            read: bits & 0b100 != 0,
            write: bits & 0b010 != 0,
            execute: bits & 0b001 != 0,
        }
    }

    /// Собирает 3-битное значение из триады.
    #[must_use]
    pub fn to_bits(self) -> u32 {
        (u32::from(self.read) << 2) | (u32::from(self.write) << 1) | u32::from(self.execute)
    }

    /// Строковое представление `rwx` / `r-x` и т.п.
    #[must_use]
    pub fn to_rwx(self) -> String {
        format!(
            "{}{}{}",
            if self.read { 'r' } else { '-' },
            if self.write { 'w' } else { '-' },
            if self.execute { 'x' } else { '-' }
        )
    }
}

/// Раскладывает mode (младшие 9 бит) на триады owner/group/other.
#[must_use]
pub fn mode_to_triads(mode: u32) -> (RwxTriad, RwxTriad, RwxTriad) {
    (
        RwxTriad::from_bits((mode >> 6) & 0b111),
        RwxTriad::from_bits((mode >> 3) & 0b111),
        RwxTriad::from_bits(mode & 0b111),
    )
}

/// Собирает mode (9 бит) из триад owner/group/other.
#[must_use]
pub fn triads_to_mode(owner: RwxTriad, group: RwxTriad, other: RwxTriad) -> u32 {
    (owner.to_bits() << 6) | (group.to_bits() << 3) | other.to_bits()
}

/// Форматирует mode в строку `rwxr-xr-x` (без спец-битов).
#[must_use]
pub fn format_mode(mode: u32) -> String {
    let (o, g, x) = mode_to_triads(mode);
    format!("{}{}{}", o.to_rwx(), g.to_rwx(), x.to_rwx())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn attr_change_empty_by_default() {
        assert!(AttrChange::default().is_empty());
    }

    #[test]
    fn attr_change_not_empty_with_any_field() {
        let c = AttrChange {
            mode: Some(0o644),
            ..AttrChange::default()
        };
        assert!(!c.is_empty());
    }

    #[test]
    fn normalize_mode_masks_high_bits() {
        let c = AttrChange {
            mode: Some(0o100_644),
            ..AttrChange::default()
        }
        .with_normalized_mode();
        assert_eq!(c.mode, Some(0o644));
    }

    #[test]
    fn normalize_mode_none_stays_none() {
        let c = AttrChange::default().with_normalized_mode();
        assert_eq!(c.mode, None);
    }

    #[test]
    fn triad_from_bits_full() {
        let t = RwxTriad::from_bits(0b111);
        assert!(t.read && t.write && t.execute);
        assert_eq!(t.to_rwx(), "rwx");
        assert_eq!(t.to_bits(), 0b111);
    }

    #[test]
    fn triad_from_bits_partial() {
        let t = RwxTriad::from_bits(0b101);
        assert!(t.read && !t.write && t.execute);
        assert_eq!(t.to_rwx(), "r-x");
        assert_eq!(t.to_bits(), 0b101);
    }

    #[test]
    fn triad_none() {
        let t = RwxTriad::from_bits(0);
        assert_eq!(t.to_rwx(), "---");
        assert_eq!(t.to_bits(), 0);
    }

    #[test]
    fn mode_round_trips_through_triads() {
        for mode in [0o000, 0o644, 0o755, 0o777, 0o750, 0o600] {
            let (o, g, x) = mode_to_triads(mode);
            assert_eq!(triads_to_mode(o, g, x), mode, "mode {mode:o}");
        }
    }

    #[test]
    fn format_mode_known_values() {
        assert_eq!(format_mode(0o755), "rwxr-xr-x");
        assert_eq!(format_mode(0o644), "rw-r--r--");
        assert_eq!(format_mode(0o000), "---------");
        assert_eq!(format_mode(0o777), "rwxrwxrwx");
    }

    #[test]
    fn attr_change_serde_camel_case() {
        let c = AttrChange {
            mode: Some(0o644),
            atime: Some(100),
            ..AttrChange::default()
        };
        let json = serde_json::to_string(&c).unwrap();
        let back: AttrChange = serde_json::from_str(&json).unwrap();
        assert_eq!(c, back);
    }
}
