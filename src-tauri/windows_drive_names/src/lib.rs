//! Отображаемые имена Windows-дисков в формате Проводника.
//!
//! `SHGetFileInfoW(SHGFI_DISPLAYNAME)` возвращает локализованную подпись
//! диска: «Локальный диск (C:)», «Games (D:)» и т.п. Низкоуровневый вызов
//! WinAPI изолирован в этом helper-крейте; основной backend остаётся
//! под `unsafe_code = "forbid"`.

use windows::core::PCWSTR;
use windows::Win32::Storage::FileSystem::FILE_FLAGS_AND_ATTRIBUTES;
use windows::Win32::UI::Shell::{SHGetFileInfoW, SHFILEINFOW, SHGFI_DISPLAYNAME};

/// Читает отображаемое имя диска так, как его показывает Проводник Windows.
///
/// `None` означает, что Shell не вернул пригодную подпись — вызывающий код
/// деградирует к букве диска, а не показывает пользователю пустую кнопку.
#[must_use]
pub fn explorer_display_name(root: &str) -> Option<String> {
    let mut root_wide: Vec<u16> = root.encode_utf16().collect();
    root_wide.push(0);
    let mut info = SHFILEINFOW::default();
    let info_size = u32::try_from(std::mem::size_of::<SHFILEINFOW>())
        .expect("размер SHFILEINFOW всегда помещается в u32");
    let succeeded = unsafe {
        SHGetFileInfoW(
            PCWSTR::from_raw(root_wide.as_ptr()),
            FILE_FLAGS_AND_ATTRIBUTES::default(),
            Some(&mut info),
            info_size,
            SHGFI_DISPLAYNAME,
        ) != 0
    };

    if succeeded {
        display_name_from_wide(&info.szDisplayName)
    } else {
        None
    }
}

/// Преобразует UTF-16 буфер Shell API в строку до первого `NUL`.
///
/// Пустой/состоящий из пробелов результат — отсутствие имени, чтобы
/// вызывающий код мог применить понятный fallback.
#[must_use]
fn display_name_from_wide(buffer: &[u16]) -> Option<String> {
    let length = buffer
        .iter()
        .position(|&code_unit| code_unit == 0)
        .unwrap_or(buffer.len());
    let name = String::from_utf16_lossy(&buffer[..length]);
    if name.trim().is_empty() {
        None
    } else {
        Some(name)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn display_name_reads_until_nul() {
        let buffer = [71, 97, 109, 101, 115, 0, 120, 0];
        assert_eq!(display_name_from_wide(&buffer), Some(String::from("Games")));
    }

    #[test]
    fn display_name_without_nul_uses_buffer_tail() {
        let buffer = [0x41D, 0x430, 0x43C, 0x435];
        assert_eq!(display_name_from_wide(&buffer), Some(String::from("Наме")));
    }

    #[test]
    fn empty_display_name_is_fallback_marker() {
        let mut buffer = [0_u16; 16];
        assert_eq!(display_name_from_wide(&buffer), None);

        buffer[0] = 32;
        buffer[1] = 9;
        buffer[2] = 0;
        assert_eq!(display_name_from_wide(&buffer), None);
    }
}
