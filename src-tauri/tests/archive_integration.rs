//! Интеграционный тест архивации remote-дерева против реального `sshd`
//! (Фаза 5, задача 13). Проверяет транзит download → архив → upload и обратно
//! download → extract → upload. Скипается, если OpenSSH недоступен.

mod sshd_harness;

use duoleaf_lib::core::archive::{self, ArchiveEntry};
use duoleaf_lib::core::sftp_native::{transfer, SftpClient};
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

/// Полный цикл: remote-дерево → download во temp → local архив → upload архива
/// на remote; затем download архива → extract → сверка содержимого.
#[tokio::test]
async fn remote_tree_archive_transit_roundtrip() {
    let Some(sshd) = TestSshd::try_start() else {
        eprintln!("SKIP: sshd недоступен");
        return;
    };
    let conn = connect(&sshd).await;
    let sftp = SftpClient::open(&conn).await.expect("SFTP open");
    let cancel = CancellationToken::new();

    // Готовим remote-дерево внутри sshd.dir: data/{a.txt, sub/b.txt}.
    let remote_data = sshd.dir.join("data");
    std::fs::create_dir_all(remote_data.join("sub")).unwrap();
    std::fs::write(remote_data.join("a.txt"), b"alpha").unwrap();
    std::fs::write(remote_data.join("sub").join("b.txt"), b"beta").unwrap();
    let remote_data_str = remote_data.to_string_lossy().into_owned();

    // 1. Скачиваем дерево во временную локальную директорию.
    let work = std::env::temp_dir().join(format!(
        "duoleaf-arch-it-{}-{:?}",
        std::process::id(),
        std::thread::current().id()
    ));
    let local_data = work.join("data");
    std::fs::create_dir_all(local_data.join("sub")).unwrap();
    transfer::download(
        &sftp,
        &format!("{remote_data_str}/a.txt"),
        &local_data.join("a.txt"),
        &cancel,
        |_| {},
    )
    .await
    .expect("download a.txt");
    transfer::download(
        &sftp,
        &format!("{remote_data_str}/sub/b.txt"),
        &local_data.join("sub").join("b.txt"),
        &cancel,
        |_| {},
    )
    .await
    .expect("download b.txt");

    // 2. Пакуем локально.
    let archive = work.join("bundle.tar.gz");
    archive::create_local(
        &archive,
        &[ArchiveEntry {
            name: "data".into(),
            path: local_data.clone(),
        }],
    )
    .expect("create archive");

    // 3. Загружаем архив на remote.
    let remote_archive = format!("{}/bundle.tar.gz", sshd.dir.to_string_lossy());
    transfer::upload(&sftp, &archive, &remote_archive, None, &cancel, |_| {})
        .await
        .expect("upload archive");
    assert!(std::path::Path::new(&remote_archive).exists());

    // 4. Обратно: скачиваем архив, распаковываем, сверяем.
    let back = work.join("back.tar.gz");
    transfer::download(&sftp, &remote_archive, &back, &cancel, |_| {})
        .await
        .expect("download archive");
    let out = work.join("out");
    archive::extract_local(&back, &out).expect("extract archive");

    assert_eq!(
        std::fs::read(out.join("data").join("a.txt")).unwrap(),
        b"alpha"
    );
    assert_eq!(
        std::fs::read(out.join("data").join("sub").join("b.txt")).unwrap(),
        b"beta"
    );

    std::fs::remove_dir_all(&work).ok();
    conn.disconnect().await.ok();
}
