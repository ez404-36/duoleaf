//! Определение формата архива по имени файла (Фаза 5, задача 13).
//!
//! Чистая логика — юнит-тестируется. Поддерживаются zip, tar, tar.gz (tgz).

/// Поддерживаемый формат архива.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ArchiveFormat {
    /// ZIP (deflate).
    Zip,
    /// Несжатый TAR.
    Tar,
    /// TAR + gzip (`.tar.gz` / `.tgz`).
    TarGz,
}

impl ArchiveFormat {
    /// Определяет формат по расширению имени файла (регистронезависимо).
    /// Возвращает `None`, если расширение не распознано.
    #[must_use]
    pub fn from_filename(name: &str) -> Option<Self> {
        let lower = name.to_lowercase();
        if lower.ends_with(".tar.gz") || lower.ends_with(".tgz") {
            Some(ArchiveFormat::TarGz)
        } else if lower.ends_with(".tar") {
            Some(ArchiveFormat::Tar)
        } else if lower.ends_with(".zip") {
            Some(ArchiveFormat::Zip)
        } else {
            None
        }
    }

    /// Каноническое расширение формата (без ведущей точки).
    #[must_use]
    pub fn extension(self) -> &'static str {
        match self {
            ArchiveFormat::Zip => "zip",
            ArchiveFormat::Tar => "tar",
            ArchiveFormat::TarGz => "tar.gz",
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_zip() {
        assert_eq!(
            ArchiveFormat::from_filename("data.zip"),
            Some(ArchiveFormat::Zip)
        );
        assert_eq!(
            ArchiveFormat::from_filename("DATA.ZIP"),
            Some(ArchiveFormat::Zip)
        );
    }

    #[test]
    fn detects_tar() {
        assert_eq!(
            ArchiveFormat::from_filename("backup.tar"),
            Some(ArchiveFormat::Tar)
        );
    }

    #[test]
    fn detects_tar_gz_and_tgz() {
        assert_eq!(
            ArchiveFormat::from_filename("backup.tar.gz"),
            Some(ArchiveFormat::TarGz)
        );
        assert_eq!(
            ArchiveFormat::from_filename("backup.tgz"),
            Some(ArchiveFormat::TarGz)
        );
    }

    #[test]
    fn tar_gz_takes_precedence_over_tar() {
        // `.tar.gz` не должен определяться как `.tar`.
        assert_eq!(
            ArchiveFormat::from_filename("x.tar.gz"),
            Some(ArchiveFormat::TarGz)
        );
    }

    #[test]
    fn unknown_extension_is_none() {
        assert_eq!(ArchiveFormat::from_filename("file.txt"), None);
        assert_eq!(ArchiveFormat::from_filename("noext"), None);
        assert_eq!(ArchiveFormat::from_filename("archive.rar"), None);
    }

    #[test]
    fn extension_roundtrips() {
        assert_eq!(ArchiveFormat::Zip.extension(), "zip");
        assert_eq!(ArchiveFormat::Tar.extension(), "tar");
        assert_eq!(ArchiveFormat::TarGz.extension(), "tar.gz");
    }
}
