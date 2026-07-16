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
    let n = fileops::copy_remote_to_remote(
        &sftp, &src, &sftp, &dst, Some(0o644), &cancel, |_| {},
    )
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
