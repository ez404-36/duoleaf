//! Свободное/общее место на файловой системе источника панели (Задача C
//! «TC parity»).
//!
//! Единый сериализуемый тип [`DiskUsage`] для local- и remote-путей + чистый
//! расчёт из полей `statvfs` (размер фрагмента × число блоков). Расчёт вынесен
//! в [`DiskUsage::from_statvfs_parts`], чтобы тестировать переполнение без ФС.
//!
//! Различие «нет данных» и «ошибка» проводится вызывающими: `Option::None` =
//! файловая система/сервер не предоставляют статистику (Windows-деградация,
//! отсутствие `statvfs@openssh.com`), `Err` = реальная ошибка обращения к пути.

/// Свободное и общее место на файловой системе (в байтах). Сериализуется для
/// frontend в camelCase (`freeBytes`/`totalBytes`), как прочие DTO команд.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskUsage {
    /// Свободно байт (для непривилегированного пользователя — `blocks_avail`).
    pub free_bytes: u64,
    /// Всего байт на файловой системе.
    pub total_bytes: u64,
}

impl DiskUsage {
    /// Строит [`DiskUsage`] из полей `statvfs`: размер фрагмента (`frag`),
    /// общее число блоков (`blocks`) и доступное непривилегированному
    /// пользователю (`blocks_avail`).
    ///
    /// Умножение — насыщающее (`saturating_mul`): произведение
    /// `frag * blocks` теоретически может переполнить `u64` на экзотических
    /// значениях — насыщаем до `u64::MAX`, а не паникуем (root cause: расчёт
    /// не должен ронять команду).
    #[must_use]
    pub fn from_statvfs_parts(frag: u64, blocks: u64, blocks_avail: u64) -> Self {
        Self {
            total_bytes: frag.saturating_mul(blocks),
            free_bytes: frag.saturating_mul(blocks_avail),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn from_parts_computes_bytes() {
        let u = DiskUsage::from_statvfs_parts(4096, 100, 40);
        assert_eq!(u.total_bytes, 4096 * 100);
        assert_eq!(u.free_bytes, 4096 * 40);
    }

    #[test]
    fn free_never_exceeds_total_for_sane_input() {
        let u = DiskUsage::from_statvfs_parts(512, 1_000, 250);
        assert!(u.free_bytes <= u.total_bytes);
    }

    #[test]
    fn zero_blocks_is_zero() {
        let u = DiskUsage::from_statvfs_parts(4096, 0, 0);
        assert_eq!(u.total_bytes, 0);
        assert_eq!(u.free_bytes, 0);
    }

    #[test]
    fn multiplication_saturates_on_overflow() {
        // frag * blocks заведомо переполняет u64 — насыщаем, не паникуем.
        let u = DiskUsage::from_statvfs_parts(u64::MAX, 2, 2);
        assert_eq!(u.total_bytes, u64::MAX);
        assert_eq!(u.free_bytes, u64::MAX);
    }

    #[test]
    fn serializes_camel_case() {
        let json = serde_json::to_string(&DiskUsage {
            free_bytes: 10,
            total_bytes: 20,
        })
        .unwrap();
        assert!(json.contains(r#""freeBytes":10"#));
        assert!(json.contains(r#""totalBytes":20"#));
    }
}
