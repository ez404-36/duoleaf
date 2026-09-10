//! TLS-материал для канала Phone Link: корневой CA на машину + leaf на запуск.
//!
//! # Зачем CA, а не один self-signed leaf
//!
//! iOS/Android кэшируют сертификаты по SHA-256 fingerprint при первом
//! подтверждении доверия. Если ротировать leaf каждый запуск канала,
//! fingerprint меняется — пользователю придётся подтверждать доверие
//! заново. Один CA на машину, выпускающий новые leaf с актуальными
//! LAN-IP в SAN, даёт стабильный CA-fingerprint → доверие кэшируется.
//!
//! Приватный ключ CA хранится на диске с правами 0600 в
//! `~/.config/duoleaf/phone-link-ca.{crt,key}.pem`. Leaf-ключ в памяти —
//! после остановки канала уходит вместе с процессом.

use std::fs;
use std::io::{BufReader, Cursor, Write};
use std::net::IpAddr;
use std::path::{Path, PathBuf};
use std::time::Duration;

use rcgen::{CertificateParams, DistinguishedName, DnType, IsCa, KeyPair, SanType};
use thiserror::Error;

/// Директория хранения CA относительно home пользователя.
const CA_DIR: &str = ".config/duoleaf";
const CA_CERT: &str = "phone-link-ca.crt.pem";
const CA_KEY: &str = "phone-link-ca.key.pem";

/// CN корневого CA.
const CA_CN: &str = "Duoleaf Phone Link CA";

/// CN leaf-сертификата.
const LEAF_CN: &str = "Duoleaf Phone Link";

/// Срок жизни leaf-сертификата: 1 год.
const LEAF_VALIDITY: Duration = Duration::from_secs(365 * 24 * 60 * 60);

/// Срок жизни корневого CA: 10 лет.
const CA_VALIDITY: Duration = Duration::from_secs(10 * 365 * 24 * 60 * 60);

/// DNS-имя, добавляемое в SAN leaf (на случай подключения по localhost).
const SAN_DNS: &str = "localhost";

/// Ошибка подготовки TLS-материала.
#[derive(Debug, Error)]
pub enum TlsError {
    /// Нет домашней директории — `~/.config/duoleaf/...` построить нельзя.
    #[error("не удалось определить домашнюю директорию")]
    NoHome,
    /// Ошибка ввода-вывода (запись/чтение PEM-файлов CA).
    #[error("TLS: I/O {0}")]
    Io(#[from] std::io::Error),
    /// PEM-файл повреждён (не парсится).
    #[error("TLS: повреждённый PEM-файл {path}: {message}")]
    BadPem { path: String, message: String },
    /// Ошибка сборки X.509 (rcgen).
    #[error("TLS: генерация X.509 не удалась: {0}")]
    Rcgen(String),
}

/// Корневой CA, загруженный из диска (или сгенерированный).
pub struct Ca {
    /// PEM сертификата CA (для QR/UI и для проверки).
    cert_pem: String,
    /// PEM ключа CA (для `signed_by` в rcgen).
    key_pem: String,
}

impl Ca {
    /// SHA-256 fingerprint DER-сертификата CA. Стабилен между выпусками leaf.
    pub fn fingerprint_sha256(&self) -> String {
        let cert_der = pem_to_cert_der(&self.cert_pem).expect("CA cert всегда валиден — мы его создали");
        sha256_hex(&cert_der)
    }

    /// PEM сертификата CA (для экспорта/UI/отладки).
    pub fn cert_pem(&self) -> &str {
        &self.cert_pem
    }

    /// Выпустить leaf-сертификат для `sans` (SAN: DNS=localhost, IP=…).
    ///
    /// Возвращает PEM цепочки (leaf+ca) и PEM ключа leaf — готово для
    /// `axum-server` через `rustls_pemfile::certs/private_key`.
    pub fn issue_leaf(&self, sans: &[IpAddr]) -> Result<TlsMaterial, TlsError> {
        let mut params = CertificateParams::new(vec![SAN_DNS.to_string()])
            .map_err(|e| TlsError::Rcgen(e.to_string()))?;
        for ip in sans {
            params.subject_alt_names.push(SanType::IpAddress(*ip));
        }
        let mut dn = DistinguishedName::new();
        dn.push(DnType::CommonName, LEAF_CN);
        params.distinguished_name = dn;
        params.not_before = offset_now();
        params.not_after = offset_plus(LEAF_VALIDITY.as_secs() as i64);

        // Загружаем CA-ключ и подписываем leaf нашим CA.
        let ca_key = KeyPair::from_pem(&self.key_pem)
            .map_err(|e| TlsError::BadPem {
                path: "<CA key>".into(),
                message: format!("key pair parse: {e}"),
            })?;
        // rcgen 0.13: CA-cert в виде `Certificate` получаем через
        // `CertificateParams::from_ca_cert_pem(...).self_signed(&key)` —
        // там же мы делали CA при первой генерации.
        let ca_cert = CertificateParams::from_ca_cert_pem(&self.cert_pem)
            .map_err(|e| TlsError::BadPem {
                path: "<CA cert>".into(),
                message: format!("ca cert parse: {e}"),
            })?
            .self_signed(&ca_key)
            .map_err(|e| TlsError::BadPem {
                path: "<CA cert>".into(),
                message: format!("ca cert re-self-sign: {e}"),
            })?;
        let leaf_key = KeyPair::generate().map_err(|e| TlsError::Rcgen(e.to_string()))?;
        let leaf_cert = params
            .signed_by(&leaf_key, &ca_cert, &ca_key)
            .map_err(|e| TlsError::Rcgen(e.to_string()))?;

        let leaf_pem = leaf_cert.pem();
        let leaf_key_pem = leaf_key.serialize_pem();
        // Цепочка для axum-server: сначала leaf, потом CA.
        let chain_pem = format!("{leaf_pem}{}", self.cert_pem);
        let leaf_der = pem_to_cert_der(&leaf_pem).map_err(TlsError::Rcgen)?;
        Ok(TlsMaterial {
            leaf_chain_pem: chain_pem,
            leaf_key_pem,
            leaf_fingerprint_sha256: sha256_hex(&leaf_der),
        })
    }
}

/// Готовый к `axum_server::tls_rustls` материал: PEM цепочки + PEM ключа.
pub struct TlsMaterial {
    /// PEM с цепочкой [leaf, ca] — для `RustlsConfig::from_pem_chain`.
    pub leaf_chain_pem: String,
    /// PEM приватного ключа leaf — PKCS8.
    pub leaf_key_pem: String,
    /// SHA-256 leaf (для отображения в UI и проверки пользователем).
    pub leaf_fingerprint_sha256: String,
}

impl TlsMaterial {
    /// Пары (сертификат, ключ) для `axum_server::tls_rustls::RustlsConfig::from_config`.
    /// Выдаёт готовые `Vec<CertificateDer<'static>>` и `PrivateKeyDer<'static>`.
    pub fn into_rustls_parts(
        self,
    ) -> Result<(Vec<rustls_pki_types::CertificateDer<'static>>, rustls_pki_types::PrivateKeyDer<'static>), TlsError>
    {
        let mut chain_reader = BufReader::new(Cursor::new(self.leaf_chain_pem.into_bytes()));
        let mut certs = Vec::new();
        for item in rustls_pemfile::certs(&mut chain_reader) {
            certs.push(item.map_err(|e| TlsError::BadPem {
                path: "<leaf chain>".into(),
                message: e.to_string(),
            })?);
        }
        let mut key_reader = BufReader::new(Cursor::new(self.leaf_key_pem.into_bytes()));
        let key = rustls_pemfile::private_key(&mut key_reader)
            .map_err(|e| TlsError::BadPem {
                path: "<leaf key>".into(),
                message: e.to_string(),
            })?
            .ok_or_else(|| TlsError::BadPem {
                path: "<leaf key>".into(),
                message: "no private key found".into(),
            })?;
        Ok((certs, key))
    }
}

/// Загружает существующий CA или генерирует новый и сохраняет на диск.
pub fn load_or_create_ca() -> Result<Ca, TlsError> {
    let base = ca_base_dir()?;
    let cert_path = base.join(CA_CERT);
    let key_path = base.join(CA_KEY);

    if cert_path.exists() && key_path.exists() {
        // Повреждённый CA-файл — НЕ перезаписываем молча: иначе пользователь
        // потеряет доверие устройств. Ошибка вверх.
        return load_ca(&cert_path, &key_path);
    }

    // Генерируем новый.
    fs::create_dir_all(&base)?;
    let mut params = CertificateParams::new(Vec::new())
        .map_err(|e| TlsError::Rcgen(e.to_string()))?;
    let mut dn = DistinguishedName::new();
    dn.push(DnType::CommonName, CA_CN);
    params.distinguished_name = dn;
    params.is_ca = IsCa::Ca(rcgen::BasicConstraints::Unconstrained);
    params.not_before = offset_now();
    params.not_after = offset_plus(CA_VALIDITY.as_secs() as i64);
    let key = KeyPair::generate().map_err(|e| TlsError::Rcgen(e.to_string()))?;
    let cert = params
        .self_signed(&key)
        .map_err(|e| TlsError::Rcgen(e.to_string()))?;
    let cert_pem = cert.pem();
    let key_pem = key.serialize_pem();
    write_secret(&cert_path, cert_pem.as_bytes())?;
    write_secret(&key_path, key_pem.as_bytes())?;
    Ok(Ca { cert_pem, key_pem })
}

fn load_ca(cert_path: &Path, key_path: &Path) -> Result<Ca, TlsError> {
    let cert_pem = fs::read_to_string(cert_path).map_err(|e| TlsError::BadPem {
        path: cert_path.display().to_string(),
        message: e.to_string(),
    })?;
    let key_pem = fs::read_to_string(key_path).map_err(|e| TlsError::BadPem {
        path: key_path.display().to_string(),
        message: e.to_string(),
    })?;
    // Sanity: ключ парсится.
    KeyPair::from_pem(&key_pem).map_err(|e| TlsError::BadPem {
        path: key_path.display().to_string(),
        message: format!("key parse: {e}"),
    })?;
    // Sanity: PEM содержит ровно один сертификат (rustls_pemfile::certs).
    let mut reader = BufReader::new(cert_pem.as_bytes());
    let count = rustls_pemfile::certs(&mut reader)
        .filter_map(|c| c.ok())
        .count();
    if count != 1 {
        return Err(TlsError::BadPem {
            path: cert_path.display().to_string(),
            message: format!("ожидался 1 сертификат в CA-файле, найдено {count}"),
        });
    }
    Ok(Ca { cert_pem, key_pem })
}

fn ca_base_dir() -> Result<PathBuf, TlsError> {
    let home = dirs::home_dir().ok_or(TlsError::NoHome)?;
    Ok(home.join(CA_DIR))
}

/// Пишет файл с правами 0600 на Unix (CA-ключ не должен быть world-readable).
fn write_secret(path: &Path, bytes: &[u8]) -> Result<(), TlsError> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        let mut f = std::fs::OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(true)
            .mode(0o600)
            .open(path)?;
        f.write_all(bytes)?;
    }
    #[cfg(not(unix))]
    {
        fs::write(path, bytes)?;
    }
    Ok(())
}

fn offset_now() -> time::OffsetDateTime {
    time::OffsetDateTime::from_unix_timestamp(now_unix_secs())
        .unwrap_or(time::OffsetDateTime::UNIX_EPOCH)
}

fn offset_plus(secs: i64) -> time::OffsetDateTime {
    time::OffsetDateTime::from_unix_timestamp(now_unix_secs() + secs)
        .unwrap_or(time::OffsetDateTime::UNIX_EPOCH)
}

fn now_unix_secs() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

/// Вытаскивает DER-байты первого сертификата из PEM-строки.
fn pem_to_cert_der(pem: &str) -> Result<Vec<u8>, String> {
    let mut reader = BufReader::new(Cursor::new(pem.as_bytes()));
    let first = rustls_pemfile::certs(&mut reader).next();
    match first {
        Some(Ok(cert)) => Ok(cert.as_ref().to_vec()),
        Some(Err(e)) => Err(format!("pem parse: {e}")),
        // Не должно случиться, т.к. мы сами генерируем PEM в этом модуле.
        None => Err("no certificate in PEM".into()),
    }
}

fn sha256_hex(bytes: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let out = hasher.finalize();
    let mut s = String::with_capacity(out.len() * 2);
    for b in out {
        s.push_str(&format!("{b:02x}"));
    }
    s
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Тесты, которые не пишут в `~/.config/duoleaf`, гоняют CA в памяти.
    /// `load_or_create_ca` зависит от `dirs::home_dir` и тестируется
    /// только в интеграционных тестах на живой ФС.

    #[test]
    fn issue_leaf_produces_valid_pem_chain_and_fingerprint() {
        let ca = build_test_ca();
        let material = ca
            .issue_leaf(&[IpAddr::V4(std::net::Ipv4Addr::new(127, 0, 0, 1))])
            .expect("leaf");
        assert_eq!(material.leaf_fingerprint_sha256.len(), 64);
        assert!(
            material.leaf_fingerprint_sha256.chars().all(|c| c.is_ascii_hexdigit()),
            "fingerprint должен быть hex"
        );
        // Цепочка: leaf + ca.
        let count = material
            .leaf_chain_pem
            .matches("BEGIN CERTIFICATE")
            .count();
        assert_eq!(count, 2, "цепочка должна содержать [leaf, ca]");
    }

    #[test]
    fn issue_leaf_supports_ipv4_and_ipv6() {
        let ca = build_test_ca();
        let sans = vec![
            IpAddr::V4(std::net::Ipv4Addr::new(192, 168, 1, 42)),
            IpAddr::V6("fe80::1".parse().unwrap()),
        ];
        let material = ca.issue_leaf(&sans).expect("leaf с двумя IP");
        assert_eq!(material.leaf_chain_pem.matches("BEGIN CERTIFICATE").count(), 2);
    }

    #[test]
    fn ca_fingerprint_stable_across_leaf_issues() {
        let ca = build_test_ca();
        let fp1 = ca.fingerprint_sha256();
        let _ = ca
            .issue_leaf(&[IpAddr::V4(std::net::Ipv4Addr::new(10, 0, 0, 1))])
            .unwrap();
        let fp2 = ca.fingerprint_sha256();
        assert_eq!(fp1, fp2, "CA fingerprint не должен меняться при выпуске leaf");
    }

    #[test]
    fn distinct_leaves_have_distinct_fingerprints() {
        let ca = build_test_ca();
        let m1 = ca
            .issue_leaf(&[IpAddr::V4(std::net::Ipv4Addr::new(10, 0, 0, 1))])
            .unwrap();
        let m2 = ca
            .issue_leaf(&[IpAddr::V4(std::net::Ipv4Addr::new(10, 0, 0, 2))])
            .unwrap();
        assert_ne!(m1.leaf_fingerprint_sha256, m2.leaf_fingerprint_sha256);
    }

    #[test]
    fn into_rustls_parts_yields_chain_with_two_certs() {
        let ca = build_test_ca();
        let material = ca
            .issue_leaf(&[IpAddr::V4(std::net::Ipv4Addr::new(127, 0, 0, 1))])
            .unwrap();
        let (chain, _key) = material.into_rustls_parts().expect("rustls parts");
        assert_eq!(chain.len(), 2, "chain = [leaf, ca]");
    }

    /// Строит CA в памяти (без записи на диск) для тестов.
    fn build_test_ca() -> Ca {
        let mut params = CertificateParams::new(Vec::new()).unwrap();
        let mut dn = DistinguishedName::new();
        dn.push(DnType::CommonName, CA_CN);
        params.distinguished_name = dn;
        params.is_ca = IsCa::Ca(rcgen::BasicConstraints::Unconstrained);
        params.not_before = offset_now();
        params.not_after = offset_plus(CA_VALIDITY.as_secs() as i64);
        let key = KeyPair::generate().unwrap();
        let cert = params.self_signed(&key).unwrap();
        Ca {
            cert_pem: cert.pem(),
            key_pem: key.serialize_pem(),
        }
    }
}
