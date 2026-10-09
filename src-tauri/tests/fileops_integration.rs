//! Интеграционные тесты файловых операций против реального `sshd`.
//!
//! Проверяют remote-направления копирования (задача 10): remote↔remote транзит
//! через локаль и local↔remote. Скипаются, если OpenSSH недоступен.

mod sshd_harness;

use std::path::PathBuf;

use duoleaf_lib::core::fileops;
use duoleaf_lib::core::sftp_native::SftpClient;
use duoleaf_lib::core::ssh_transport::{
    trust_all_policy, AuthConfig, AuthMethodKind, HostKeyVerifier, SshConnection,
};
use sshd_harness::TestSshd;
use tokio_util::sync::CancellationToken;

async fn connect(sshd: &TestSshd) -> SshConnection {
    let auth = AuthConfig {
        user: sshd.user.clone(),
        methods: vec![AuthMethodKind::KeyFile {
            path: sshd.client_key_path.to_string_lossy().into_owned(),
        }],
    };
    SshConnection::connect(
        "127.0.0.1",
        ("127.0.0.1", sshd.port),
        HostKeyVerifier::default(),
        trust_all_policy(),
        &auth,
        || None,
    )
    .await
    .expect("подключение к тестовому sshd")
}

#[tokio::test]
async fn remote_to_remote_transit_copies_bytes() {
    let Some(sshd) = TestSshd::try_start() else {
        eprintln!("SKIP: sshd недоступен");
        return;
    };
    let conn = connect(&sshd).await;
    let sftp = SftpClient::open(&conn).await.expect("SFTP open");

    let base = sshd.dir.to_string_lossy().into_owned();
    let src = format!("{base}/r2r_src.bin");
    let dst = format!("{base}/r2r_dst.bin");
    let payload = vec![55u8; 150_000];
    std::fs::write(&src, &payload).unwrap();

    let cancel = CancellationToken::new();
    // remote↔remote на одной сессии (транзит через локаль без записи на диск).
    let n = fileops::copy_remote_to_remote(&sftp, &src, &sftp, &dst, Some(0o644), &cancel, |_| {})
        .await
        .expect("remote→remote copy");
    assert_eq!(n, payload.len() as u64);
    assert_eq!(std::fs::read(&dst).unwrap(), payload);

    conn.disconnect().await.ok();
}

#[tokio::test]
async fn local_to_remote_and_back() {
    let Some(sshd) = TestSshd::try_start() else {
        eprintln!("SKIP: sshd недоступен");
        return;
    };
    let conn = connect(&sshd).await;
    let sftp = SftpClient::open(&conn).await.expect("SFTP open");

    let base = sshd.dir.to_string_lossy().into_owned();
    let local_src: PathBuf = sshd.dir.join("l2r_src.bin");
    let payload = vec![9u8; 100_000];
    std::fs::write(&local_src, &payload).unwrap();
    let remote = format!("{base}/l2r_remote.bin");

    let cancel = CancellationToken::new();
    // local → remote
    fileops::copy_local_to_remote(&sftp, &local_src, &remote, Some(0o644), &cancel, |_| {})
        .await
        .expect("local→remote");

    // remote → local (в новый файл)
    let local_dst = sshd.dir.join("l2r_back.bin");
    fileops::copy_remote_to_local(&sftp, &remote, &local_dst, &cancel, |_| {})
        .await
        .expect("remote→local");

    assert_eq!(std::fs::read(&local_dst).unwrap(), payload);
    conn.disconnect().await.ok();
}

#[tokio::test]
async fn remote_to_mtp_and_back_transfers_bytes() {
    let Some(sshd) = TestSshd::try_start() else {
        eprintln!("SKIP: sshd недоступен");
        return;
    };
    let backing = tempfile::TempDir::new().expect("MTP backing dir");
    let config = mtp_rs::transport::virtual_device::config::VirtualDeviceConfig {
        manufacturer: "Test Labs".into(),
        model: "Virtual Phone".into(),
        serial: format!("duoleaf-fileops-{}", std::process::id()),
        storages: vec![
            mtp_rs::transport::virtual_device::config::VirtualStorageConfig {
                description: "Internal".into(),
                capacity: 1 << 30,
                backing_dir: backing.path().to_path_buf(),
                read_only: false,
            },
        ],
        supports_rename: true,
        event_poll_interval: std::time::Duration::ZERO,
        watch_backing_dirs: false,
    };
    let registered = mtp_rs::transport::virtual_device::registry::register_virtual_device(&config);

    let conn = connect(&sshd).await;
    let sftp = SftpClient::open(&conn).await.expect("SFTP open");
    let service = duoleaf_lib::core::mtp::MtpService::new(std::sync::Arc::new(
        duoleaf_lib::core::mtp::MtpPool::new(),
    ));
    let listing = service.list_devices().await.expect("MTP devices");
    // Только доступные устройства; выбираем именно виртуальное, чтобы тест
    // не трогал реальный телефон пользователя (см. core::mtp::service::tests).
    let device = listing
        .devices
        .iter()
        .find(|device| device.model.as_deref() == Some("Virtual Phone"))
        .expect("virtual MTP device");
    let device_id = device.id.clone();
    let storage_id = device.storages[0].id;

    let base = sshd.dir.to_string_lossy().into_owned();
    let remote_src = format!("{base}/mtp_src.bin");
    let payload = vec![77u8; 80_000];
    std::fs::write(&remote_src, &payload).unwrap();

    let cancel = CancellationToken::new();
    let bytes = fileops::read_remote_to_bytes(&sftp, &remote_src, &cancel, |_| {})
        .await
        .expect("remote→bytes");
    assert_eq!(bytes, payload);

    let mtp_path = "/transfer.bin";
    let mut progress: Vec<(u64, Option<u64>)> = Vec::new();
    {
        let mut reader = bytes.as_slice();
        let mut collect = |transferred: u64, total: Option<u64>| {
            progress.push((transferred, total));
        };
        service
            .upload_file_from(
                &device_id,
                storage_id,
                mtp_path,
                bytes.len() as u64,
                &mut reader,
                &cancel,
                &mut collect,
            )
            .await
            .expect("stream→MTP");
    }
    assert!(progress.contains(&(bytes.len() as u64, Some(bytes.len() as u64))));

    let mut transferred = Vec::new();
    let mut transferred_progress = Vec::new();
    let mut collect = |chunk_transferred: u64, total: Option<u64>| {
        transferred_progress.push((chunk_transferred, total));
    };
    service
        .download_file_to(
            &device_id,
            storage_id,
            mtp_path,
            &mut transferred,
            &cancel,
            &mut collect,
        )
        .await
        .expect("MTP→stream");
    assert_eq!(transferred, payload);
    assert!(transferred_progress.contains(&(payload.len() as u64, Some(payload.len() as u64))));

    let remote_dst = format!("{base}/mtp_dst.bin");
    fileops::write_remote_from_bytes(
        &sftp,
        &remote_dst,
        &transferred,
        Some(0o644),
        &cancel,
        |_| {},
    )
    .await
    .expect("bytes→remote");
    assert_eq!(std::fs::read(&remote_dst).unwrap(), payload);

    // Токен, отменённый до операции, прекращает передачу до первой записи.
    let cancelled_token = CancellationToken::new();
    cancelled_token.cancel();
    let error = fileops::read_remote_to_bytes(&sftp, &remote_src, &cancelled_token, |_| {})
        .await
        .expect_err("cancelled transfer");
    assert!(error.to_string().contains("отменена"));

    mtp_rs::transport::virtual_device::registry::unregister_virtual_device(registered.location_id);
    conn.disconnect().await.ok();
}
