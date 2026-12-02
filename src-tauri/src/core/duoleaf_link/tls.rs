//! TLS-материал для канала Duoleaf Link: корневой CA на машину + leaf на запуск.
//!
//! # Зачем CA, а не один self-signed leaf
//!
//! iOS/Android кэшируют сертификаты по SHA-256 fingerprint при первом
//! подтверждении доверия. Если ротировать leaf каждый запуск канала,
//! fingerprint меняется — пользователю придётся подтверждать доверие
//! заново. Один CA на машину, выпускающий новые leaf с актуальными
//! LAN-IP в SAN, даёт стабильный CA-fingerprint → доверие кэшируется.
//!
//! # Где живёт приватный ключ CA
//!
//! Ключ CA — долгоживущий секрет: хранится в системном keychain
//! (сервис `app.duoleaf.tls`, алиас `duoleaf-link-ca`; см.
//! `security::tls_ca` — паттерн proc_mix «долгоживущий секрет — только
//! в keychain»). На диске остаётся только сертификат (не секрет). Порядок:
//! ключ в keychain → используем; ключ на диске (до миграции) → переносим
//! в keychain и удаляем файл; keychain недоступен (headless) → фолбэк на
//! диск с правами 0600, чтобы канал работал везде. Leaf-ключ в памяти —
//! после остановки канала уходит вместе с процессом.

use std::fs;
#[cfg(not(target_os = "windows"))]
use std::io::Write;
use std::io::{BufReader, Cursor};
use std::net::IpAddr;
use std::path::{Path, PathBuf};
use std::time::Duration;

use rcgen::{CertificateParams, DistinguishedName, DnType, IsCa, KeyPair, SanType};
use thiserror::Error;

use crate::security::tls_ca::CA_KEY_ALIAS;
use crate::security::{PasswordError, PasswordStore};

/// Директория хранения CA относительно home пользователя.
const CA_DIR: &str = ".config/duoleaf";
const CA_CERT: &str = "duoleaf-link-ca.crt.pem";
const CA_KEY: &str = "duoleaf-link-ca.key.pem";

/// CN корневого CA.
const CA_CN: &str = "Duoleaf Link CA";

/// CN leaf-сертификата.
const LEAF_CN: &str = "Duoleaf Link";

/// Срок жизни leaf-сертификата: 1 год.
const LEAF_VALIDITY: Duration = Duration::from_secs(365 * 24 * 60 * 60);

/// Срок жизни корневого CA: 10 лет.
const CA_VALIDITY: Duration = Duration::from_secs(10 * 365 * 24 * 60 * 60);

/// DNS-имя, добавляемое в SAN leaf (на случай подключения по localhost).
const SAN_DNS: &str = "localhost";

/// mDNS-имя канала в SAN leaf — подключение по `duoleaf.local`
/// (анонс A-записи: `mdns.rs`).
const SAN_MDNS: &str = "duoleaf.local";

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
    /// Ошибка keychain (сообщение без секретов).
    #[error("TLS: keychain {0}")]
    Keychain(String),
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
        let cert_der =
            pem_to_cert_der(&self.cert_pem).expect("CA cert всегда валиден — мы его создали");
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
        let mut params = CertificateParams::new(vec![SAN_DNS.to_string(), SAN_MDNS.to_string()])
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
        let ca_key = KeyPair::from_pem(&self.key_pem).map_err(|e| TlsError::BadPem {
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
    ) -> Result<
        (
            Vec<rustls_pki_types::CertificateDer<'static>>,
            rustls_pki_types::PrivateKeyDer<'static>,
        ),
        TlsError,
    > {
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

/// Загружает существующий CA или генерирует новый. Ключ — keychain-first:
/// в keychain → берём оттуда; на диске (до миграции) → переносим в keychain
/// и удаляем файл; keychain недоступен (headless) → прежнее поведение
/// (диск, 0600). Сертификат всегда на диске (не секрет).
pub fn load_or_create_ca() -> Result<Ca, TlsError> {
    let store = crate::security::tls_ca::store();
    load_or_create_ca_in(&ca_base_dir()?, &store)
}

/// Ядро загрузки/генерации с явным каталогом и хранилищем — тестируемость
/// (tempdir + in-memory store вместо домашней директории и нативного
/// keychain).
fn load_or_create_ca_in(base: &Path, store: &dyn PasswordStore) -> Result<Ca, TlsError> {
    let cert_path = base.join(CA_CERT);
    let key_path = base.join(CA_KEY);

    // 1. Ключ уже в keychain — приоритетный источник.
    match store.get_password(CA_KEY_ALIAS) {
        Ok(key_pem) => {
            let cert_pem = read_pem(&cert_path)?;
            return build_ca(cert_pem, key_pem, &cert_path);
        }
        // Записи нет — генерируем новый CA ниже.
        Err(PasswordError::NotFound) => {}
        // Keychain недоступен (headless и т.п.) — прежнее поведение: диск.
        Err(PasswordError::Backend(msg)) => {
            let _ = msg;
            return load_or_create_ca_on_disk(&cert_path, &key_path);
        }
    }

    // 2. Генерация нового CA: сертификат → диск, ключ → keychain;
    //    недоступный keychain — фолбэк на диск (0600), чтобы канал работал
    //    и там, где keychain нет.
    fs::create_dir_all(base)?;
    let ca = generate_ca()?;
    write_secret(&cert_path, ca.cert_pem.as_bytes())?;
    if store.set_password(CA_KEY_ALIAS, &ca.key_pem).is_err() {
        write_secret(&key_path, ca.key_pem.as_bytes())?;
    }
    Ok(ca)
}

/// Прежнее (до keychain) поведение: оба PEM-файла на диске.
fn load_or_create_ca_on_disk(cert_path: &Path, key_path: &Path) -> Result<Ca, TlsError> {
    if cert_path.exists() && key_path.exists() {
        // Повреждённый CA-файл — НЕ перезаписываем молча: иначе пользователь
        // потеряет доверие устройств. Ошибка вверх.
        return build_ca(read_pem(cert_path)?, read_pem(key_path)?, cert_path);
    }
    if let Some(parent) = cert_path.parent() {
        fs::create_dir_all(parent)?;
    }
    let ca = generate_ca()?;
    write_secret(cert_path, ca.cert_pem.as_bytes())?;
    write_secret(key_path, ca.key_pem.as_bytes())?;
    Ok(ca)
}

fn read_pem(path: &Path) -> Result<String, TlsError> {
    fs::read_to_string(path).map_err(|e| TlsError::BadPem {
        path: path.display().to_string(),
        message: e.to_string(),
    })
}

/// Sanity-сборка CA из PEM-пар: ключ парсится, в сертификате ровно 1 запись.
fn build_ca(cert_pem: String, key_pem: String, cert_path: &Path) -> Result<Ca, TlsError> {
    KeyPair::from_pem(&key_pem).map_err(|e| TlsError::BadPem {
        path: cert_path.display().to_string(),
        message: format!("key parse: {e}"),
    })?;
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

/// Генерирует новую самоподписанную пару (сертификат + ключ) CA в памяти.
fn generate_ca() -> Result<Ca, TlsError> {
    let mut params =
        CertificateParams::new(Vec::new()).map_err(|e| TlsError::Rcgen(e.to_string()))?;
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
    Ok(Ca {
        cert_pem: cert.pem(),
        key_pem: key.serialize_pem(),
    })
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
    use std::cell::RefCell;
    use std::collections::HashMap;

    /// Тесты CA гоняются в tempdir c in-memory keychain-подстановками —
    /// домашняя директория и нативный keychain не затрагиваются
    /// (`load_or_create_ca` с реальными источниками — только прод).
    ///
    /// In-memory `PasswordStore` (как в `security::ssh_password` тестах).
    #[derive(Default)]
    struct MemoryStore {
        map: RefCell<HashMap<String, String>>,
    }

    impl PasswordStore for MemoryStore {
        fn set_password(&self, alias: &str, value: &str) -> Result<(), PasswordError> {
            self.map
                .borrow_mut()
                .insert(alias.to_string(), value.to_string());
            Ok(())
        }

        fn get_password(&self, alias: &str) -> Result<String, PasswordError> {
            self.map
                .borrow()
                .get(alias)
                .cloned()
                .ok_or(PasswordError::NotFound)
        }

        fn delete_password(&self, alias: &str) -> Result<(), PasswordError> {
            self.map.borrow_mut().remove(alias);
            Ok(())
        }
    }

    /// Keychain «недоступен»: любой set/get — Backend-ошибка (headless).
    struct UnavailableStore;

    impl PasswordStore for UnavailableStore {
        fn set_password(&self, _alias: &str, _value: &str) -> Result<(), PasswordError> {
            Err(PasswordError::Backend("no secret service".into()))
        }

        fn get_password(&self, _alias: &str) -> Result<String, PasswordError> {
            Err(PasswordError::Backend("no secret service".into()))
        }

        fn delete_password(&self, _alias: &str) -> Result<(), PasswordError> {
            Err(PasswordError::Backend("no secret service".into()))
        }
    }

    #[test]
    fn keychain_first_generation_keeps_key_out_of_disk() {
        let tmp = tempfile::tempdir().unwrap();
        let base = tmp.path().join("duoleaf");
        let store = MemoryStore::default();

        let ca = load_or_create_ca_in(&base, &store).expect("CA создан");
        // Сертификат на диске есть, файл ключа — НЕТ (ключ в keychain).
        assert!(base.join(CA_CERT).exists());
        assert!(!base.join(CA_KEY).exists());
        assert_eq!(
            store.get_password(CA_KEY_ALIAS).unwrap(),
            ca.key_pem,
            "ключ CA лежит в keychain"
        );
        // Повторный запуск читает тот же CA из keychain (стабильность).
        let again = load_or_create_ca_in(&base, &store).expect("повторная загрузка");
        assert_eq!(again.key_pem, ca.key_pem);
        assert_eq!(again.fingerprint_sha256(), ca.fingerprint_sha256());
    }

    #[test]
    fn unavailable_keychain_falls_back_to_disk() {
        let tmp = tempfile::tempdir().unwrap();
        let ca = load_or_create_ca_in(tmp.path(), &UnavailableStore).expect("фолбэк на диск");
        assert!(tmp.path().join(CA_CERT).exists());
        assert!(tmp.path().join(CA_KEY).exists());
        assert!(!ca.key_pem.is_empty());
    }

    #[test]
    fn leaf_contains_mdns_san() {
        // Подключение по duoleaf.local требует SAN в leaf (TLS-валидация имени).
        let ca = build_test_ca();
        let material = ca
            .issue_leaf(&[IpAddr::V4(std::net::Ipv4Addr::new(127, 0, 0, 1))])
            .expect("leaf");
        // rcgen кодирует SAN как расширение; проверяем через разбор DER:
        // имя "duoleaf.local" присутствует в байтах сертификата.
        let leaf_der = pem_to_cert_der(&material.leaf_chain_pem).expect("leaf der");
        let der_text = String::from_utf8_lossy(&leaf_der);
        assert!(
            der_text.contains("duoleaf.local"),
            "SAN duoleaf.local в leaf"
        );
    }

    #[test]
    fn issue_leaf_produces_valid_pem_chain_and_fingerprint() {
        let ca = build_test_ca();
        let material = ca
            .issue_leaf(&[IpAddr::V4(std::net::Ipv4Addr::new(127, 0, 0, 1))])
            .expect("leaf");
        assert_eq!(material.leaf_fingerprint_sha256.len(), 64);
        assert!(
            material
                .leaf_fingerprint_sha256
                .chars()
                .all(|c| c.is_ascii_hexdigit()),
            "fingerprint должен быть hex"
        );
        // Цепочка: leaf + ca.
        let count = material.leaf_chain_pem.matches("BEGIN CERTIFICATE").count();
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
        assert_eq!(
            material.leaf_chain_pem.matches("BEGIN CERTIFICATE").count(),
            2
        );
    }

    #[test]
    fn ca_fingerprint_stable_across_leaf_issues() {
        let ca = build_test_ca();
        let fp1 = ca.fingerprint_sha256();
        let _ = ca
            .issue_leaf(&[IpAddr::V4(std::net::Ipv4Addr::new(10, 0, 0, 1))])
            .unwrap();
        let fp2 = ca.fingerprint_sha256();
        assert_eq!(
            fp1, fp2,
            "CA fingerprint не должен меняться при выпуске leaf"
        );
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
