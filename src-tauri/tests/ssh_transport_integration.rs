//! Интеграционные тесты нативного SSH-транспорта против реального `sshd`.
//!
//! Требуют OpenSSH (`sshd`, `ssh-keygen`). Если окружение недоступно, тесты
//! печатают предупреждение и завершаются успешно (отсутствие предусловия — не
//! провал). При наличии sshd проверяют connect + auth (key-file) + host-key
//! TOFU + SFTP-операции + передачу с прогрессом и отменой.

mod sshd_harness;

use std::sync::Arc;

use duoleaf_lib::core::attrs::AttrChange;
use duoleaf_lib::core::sftp_native::{transfer, SftpClient};
use duoleaf_lib::core::ssh_transport::{
    trust_all_policy, AuthConfig, AuthMethodKind, HostKeyDecision, HostKeyVerifier, SshConnection,
};
use sshd_harness::TestSshd;
use tokio_util::sync::CancellationToken;

/// Открывает соединение к тестовому sshd по ключу с политикой trust-all.
async fn connect(sshd: &TestSshd, verifier: HostKeyVerifier) -> SshConnection {
    let auth = AuthConfig {
        user: sshd.user.clone(),
        methods: vec![AuthMethodKind::KeyFile {
            path: sshd.client_key_path.to_string_lossy().into_owned(),
        }],
    };
    SshConnection::connect(
        "127.0.0.1",
        ("127.0.0.1", sshd.port),
        verifier,
        trust_all_policy(),
        &auth,
        || None,
    )
    .await
    .expect("подключение к тестовому sshd не удалось")
}

#[tokio::test]
async fn connect_authenticates_and_tofu_unknown() {
    let Some(sshd) = TestSshd::try_start() else {
        eprintln!("SKIP: sshd/ssh-keygen недоступны — интеграционный тест пропущен");
        return;
    };

    let conn = connect(&sshd, HostKeyVerifier::default()).await;

    // Первое подключение к неизвестному хосту → решение Unknown, ключ принят.
    match conn.host_key_decision() {
        Some(HostKeyDecision::Unknown { fingerprint }) => {
            assert!(fingerprint.starts_with("SHA256:"));
        }
        other => panic!("ожидался Unknown, получено {other:?}"),
    }
    assert!(conn.accepted_key().is_some());
    conn.disconnect().await.expect("disconnect");
}

#[tokio::test]
async fn trusted_host_key_after_learning() {
    let Some(sshd) = TestSshd::try_start() else {
        eprintln!("SKIP: sshd недоступен");
        return;
    };

    // Учим ключ через первое подключение.
    let first = connect(&sshd, HostKeyVerifier::default()).await;
    let learned = first.accepted_key().expect("ключ принят").clone();
    first.disconnect().await.ok();

    // Второе подключение с известным ключом → Trusted.
    let verifier = HostKeyVerifier::new(vec![learned]);
    let second = connect(&sshd, verifier).await;
    assert_eq!(
        second.host_key_decision(),
        Some(&HostKeyDecision::Trusted)
    );
    second.disconnect().await.ok();
}

#[tokio::test]
async fn sftp_list_mkdir_rename_remove_symlink() {
    let Some(sshd) = TestSshd::try_start() else {
        eprintln!("SKIP: sshd недоступен");
        return;
    };
    let conn = connect(&sshd, HostKeyVerifier::default()).await;
    let sftp = SftpClient::open(&conn).await.expect("SFTP open");

    let base = sshd.dir.to_string_lossy().into_owned();
    let sub = format!("{base}/sftp_test_dir");

    // mkdir
    sftp.mkdir(&sub).await.expect("mkdir");
    let entries = sftp.list_dir(&base).await.expect("list_dir");
    assert!(entries.iter().any(|e| e.name == "sftp_test_dir" && e.is_dir()));

    // rename
    let renamed = format!("{base}/renamed_dir");
    sftp.rename(&sub, &renamed).await.expect("rename");
    let entries = sftp.list_dir(&base).await.expect("list after rename");
    assert!(entries.iter().any(|e| e.name == "renamed_dir"));
    assert!(!entries.iter().any(|e| e.name == "sftp_test_dir"));

    // symlink + read_link
    let link = format!("{base}/link_to_dir");
    sftp.symlink(&renamed, &link).await.expect("symlink");
    let target = sftp.read_link(&link).await.expect("read_link");
    assert_eq!(target, renamed);
    let lst = sftp.lstat(&link).await.expect("lstat");
    assert!(lst.is_symlink());

    // remove
    sftp.remove_file(&link).await.expect("remove symlink");
    sftp.remove_dir(&renamed).await.expect("remove dir");
    let entries = sftp.list_dir(&base).await.expect("list after cleanup");
    assert!(!entries.iter().any(|e| e.name == "renamed_dir"));

    conn.disconnect().await.ok();
}

#[tokio::test]
async fn stat_reports_accurate_metadata() {
    let Some(sshd) = TestSshd::try_start() else {
        eprintln!("SKIP: sshd недоступен");
        return;
    };
    let conn = connect(&sshd, HostKeyVerifier::default()).await;
    let sftp = SftpClient::open(&conn).await.expect("SFTP open");

    let base = sshd.dir.to_string_lossy().into_owned();
    let file = format!("{base}/meta_test.txt");
    std::fs::write(&file, b"hello metadata").unwrap();

    let entry = sftp.stat(&file).await.expect("stat");
    assert_eq!(entry.size, Some(14));
    assert!(entry.permissions.is_some());
    assert!(entry.mtime.is_some());

    std::fs::remove_file(&file).ok();
    conn.disconnect().await.ok();
}

#[tokio::test]
async fn set_attributes_chmod_and_utimes() {
    let Some(sshd) = TestSshd::try_start() else {
        eprintln!("SKIP: sshd недоступен");
        return;
    };
    let conn = connect(&sshd, HostKeyVerifier::default()).await;
    let sftp = SftpClient::open(&conn).await.expect("SFTP open");

    let base = sshd.dir.to_string_lossy().into_owned();
    let file = format!("{base}/attr_test.txt");
    std::fs::write(&file, b"data").unwrap();

    // chmod 0o600 + mtime.
    let change = AttrChange {
        mode: Some(0o600),
        mtime: Some(1_600_000_000),
        ..AttrChange::default()
    };
    sftp.set_attributes(&file, &change).await.expect("setstat");

    let entry = sftp.stat(&file).await.expect("stat after setstat");
    assert_eq!(entry.permissions, Some(0o600));
    assert_eq!(entry.mtime, Some(1_600_000_000));

    std::fs::remove_file(&file).ok();
    conn.disconnect().await.ok();
}

#[tokio::test]
async fn set_attributes_empty_is_noop() {
    let Some(sshd) = TestSshd::try_start() else {
        eprintln!("SKIP: sshd недоступен");
        return;
    };
    let conn = connect(&sshd, HostKeyVerifier::default()).await;
    let sftp = SftpClient::open(&conn).await.expect("SFTP open");

    let base = sshd.dir.to_string_lossy().into_owned();
    let file = format!("{base}/noop_attr.txt");
    std::fs::write(&file, b"data").unwrap();

    // Пустое изменение — не должно ничего сломать.
    sftp.set_attributes(&file, &AttrChange::default())
        .await
        .expect("noop setstat");

    std::fs::remove_file(&file).ok();
    conn.disconnect().await.ok();
}

#[tokio::test]
async fn upload_and_download_round_trip_with_progress() {
    let Some(sshd) = TestSshd::try_start() else {
        eprintln!("SKIP: sshd недоступен");
        return;
    };
    let conn = connect(&sshd, HostKeyVerifier::default()).await;
    let sftp = SftpClient::open(&conn).await.expect("SFTP open");

    let base = sshd.dir.to_string_lossy().into_owned();
    let local_src = sshd.dir.join("upload_src.bin");
    let payload = vec![42u8; 200_000];
    std::fs::write(&local_src, &payload).unwrap();

    let remote = format!("{base}/uploaded.bin");
    let progress_seen = Arc::new(std::sync::Mutex::new(Vec::new()));
    let progress_cl = Arc::clone(&progress_seen);
    let cancel = CancellationToken::new();

    let uploaded = transfer::upload(
        &sftp,
        &local_src,
        &remote,
        Some(0o644),
        &cancel,
        move |p| progress_cl.lock().unwrap().push(p.transferred),
    )
    .await
    .expect("upload");
    assert_eq!(uploaded, payload.len() as u64);
    assert!(progress_seen.lock().unwrap().last() == Some(&(payload.len() as u64)));

    // Download обратно и сверяем байты.
    let local_dst = sshd.dir.join("download_dst.bin");
    let downloaded = transfer::download(&sftp, &remote, &local_dst, &cancel, |_| {})
        .await
        .expect("download");
    assert_eq!(downloaded, payload.len() as u64);
    assert_eq!(std::fs::read(&local_dst).unwrap(), payload);

    conn.disconnect().await.ok();
}

#[tokio::test]
async fn download_is_cancellable() {
    let Some(sshd) = TestSshd::try_start() else {
        eprintln!("SKIP: sshd недоступен");
        return;
    };
    let conn = connect(&sshd, HostKeyVerifier::default()).await;
    let sftp = SftpClient::open(&conn).await.expect("SFTP open");

    let base = sshd.dir.to_string_lossy().into_owned();
    let remote = format!("{base}/cancel_src.bin");
    std::fs::write(&remote, vec![1u8; 500_000]).unwrap();

    let local_dst = sshd.dir.join("cancel_dst.bin");
    let cancel = CancellationToken::new();
    cancel.cancel(); // отменяем заранее

    let result = transfer::download(&sftp, &remote, &local_dst, &cancel, |_| {}).await;
    assert!(matches!(
        result,
        Err(transfer::TransferError::Cancelled)
    ));

    conn.disconnect().await.ok();
}
