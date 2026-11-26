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
use duoleaf_lib::core::ssh::InventoryService;
use duoleaf_lib::core::ssh_transport::{
    reject_unknown_policy, trust_all_policy, AuthConfig, AuthMethodKind, ConnectionError,
    HostKeyDecision, HostKeyVerifier, SshConnection,
};
use duoleaf_lib::core::transport_manager::{ManagerError, PasswordProvider, TransportManager};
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
async fn reject_unknown_policy_surfaces_host_key_rejected() {
    // Регрессионный тест: connect с `reject_unknown_policy()` против
    // неизвестного хоста должен вернуть `ConnectionError::HostKeyRejected`
    // (не голую сетевую ошибку russh) — именно так UI отличает «нужен
    // TOFU-запрос пользователю» от прочих сбоев подключения.
    let Some(sshd) = TestSshd::try_start() else {
        eprintln!("SKIP: sshd/ssh-keygen недоступны — интеграционный тест пропущен");
        return;
    };

    let auth = AuthConfig {
        user: sshd.user.clone(),
        methods: vec![AuthMethodKind::KeyFile {
            path: sshd.client_key_path.to_string_lossy().into_owned(),
        }],
    };
    let result = SshConnection::connect(
        "127.0.0.1",
        ("127.0.0.1", sshd.port),
        HostKeyVerifier::default(),
        reject_unknown_policy(),
        &auth,
        || None,
    )
    .await;

    match result {
        Err(ConnectionError::HostKeyRejected(HostKeyDecision::Unknown { fingerprint })) => {
            assert!(fingerprint.starts_with("SHA256:"));
        }
        other => panic!("ожидался HostKeyRejected(Unknown), получено {other:?}"),
    }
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
    assert_eq!(second.host_key_decision(), Some(&HostKeyDecision::Trusted));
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
    assert!(entries
        .iter()
        .any(|e| e.name == "sftp_test_dir" && e.is_dir()));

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
async fn remove_dir_all_deletes_tree_but_not_symlink_target() {
    // Регрессия рекурсивного удаления: симлинк внутри дерева указывает на
    // внешний каталог — снести нужно ссылку, но не содержимое цели. Заодно
    // проверяет rmdir-цепочку снизу вверх и удаление пустого каталога.
    let Some(sshd) = TestSshd::try_start() else {
        eprintln!("SKIP: sshd недоступен");
        return;
    };
    let conn = connect(&sshd, HostKeyVerifier::default()).await;
    let sftp = SftpClient::open(&conn).await.expect("SFTP open");

    let base = sshd.dir.to_string_lossy().into_owned();

    // Внешняя цель симлинка — вне удаляемого дерева.
    let external = format!("{base}/external_target");
    sftp.mkdir(&external).await.expect("mkdir external");
    std::fs::write(format!("{external}/keep.txt"), b"keep").unwrap();

    // Дерево: файл верхнего уровня, вложенный каталог с файлом, симлинк.
    let tree = format!("{base}/tree_to_remove");
    sftp.mkdir(&tree).await.expect("mkdir tree");
    std::fs::write(format!("{tree}/top.txt"), b"top").unwrap();
    sftp.mkdir(&format!("{tree}/nested"))
        .await
        .expect("mkdir nested");
    std::fs::write(format!("{tree}/nested/deep.txt"), b"deep").unwrap();
    sftp.symlink(&external, &format!("{tree}/link_to_external"))
        .await
        .expect("symlink inside tree");

    sftp.remove_dir_all(&tree).await.expect("remove_dir_all");

    // Дерево исчезло целиком, включая ссылку.
    assert!(!std::path::Path::new(&tree).exists());
    // Цель симлинка уцелела вместе с содержимым.
    let kept = std::fs::read(format!("{external}/keep.txt")).expect("target survived");
    assert_eq!(kept, b"keep");

    // Пустой каталог тоже удаляется.
    let empty = format!("{base}/empty_dir");
    sftp.mkdir(&empty).await.expect("mkdir empty");
    sftp.remove_dir_all(&empty).await.expect("remove empty");
    assert!(!std::path::Path::new(&empty).exists());

    conn.disconnect().await.ok();
}

#[tokio::test]
async fn count_entries_counts_children_over_sftp() {
    let Some(sshd) = TestSshd::try_start() else {
        eprintln!("SKIP: sshd недоступен");
        return;
    };
    let conn = connect(&sshd, HostKeyVerifier::default()).await;
    let sftp = SftpClient::open(&conn).await.expect("SFTP open");

    let base = sshd.dir.to_string_lossy().into_owned();
    let sub = format!("{base}/count_test_dir");
    sftp.mkdir(&sub).await.expect("mkdir");
    std::fs::write(sshd.dir.join("count_test_dir/a.txt"), b"x").unwrap();
    std::fs::write(sshd.dir.join("count_test_dir/b.txt"), b"y").unwrap();

    let count = sftp.count_entries(&sub).await.expect("count_entries");
    assert_eq!(count, 2);

    conn.disconnect().await.ok();
}

#[tokio::test]
async fn canonicalize_dot_returns_home_directory() {
    // `internal-sftp` тестового sshd работает от имени текущего ОС-пользователя
    // (без chroot) — `canonicalize(".")` обязан развернуться в его реальную
    // домашнюю директорию, тот же приём, что использует `fs_remote_home_dir`
    // для подстановки стартового пути панели при переключении на remote-хост
    // (regression test: до фикса панель показывала прежний local-путь и
    // получала "No such file" от сервера).
    let Some(sshd) = TestSshd::try_start() else {
        eprintln!("SKIP: sshd недоступен");
        return;
    };
    let conn = connect(&sshd, HostKeyVerifier::default()).await;
    let sftp = SftpClient::open(&conn).await.expect("SFTP open");

    let home = sftp.canonicalize(".").await.expect("canonicalize");
    let expected = dirs::home_dir().expect("локальная home директория для сравнения");
    assert_eq!(home, expected.to_string_lossy());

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

    let uploaded = transfer::upload(&sftp, &local_src, &remote, Some(0o644), &cancel, move |p| {
        progress_cl.lock().unwrap().push(p.transferred)
    })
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

/// Строит `~/.ssh/config`-подобный файл, описывающий тестовый sshd как хост
/// `alias`, во временной директории `dir`.
fn write_inventory_config(
    dir: &std::path::Path,
    alias: &str,
    sshd: &TestSshd,
) -> std::path::PathBuf {
    let config_path = dir.join("ssh_config");
    let content = format!(
        "Host {alias}\n    HostName 127.0.0.1\n    Port {port}\n    User {user}\n    IdentityFile {key}\n",
        port = sshd.port,
        user = sshd.user,
        key = sshd.client_key_path.display(),
    );
    std::fs::write(&config_path, content).unwrap();
    config_path
}

#[tokio::test]
async fn transport_manager_connect_persists_tofu_key_to_known_hosts() {
    // Регрессионный тест: после первого connect к неизвестному хосту (TOFU
    // Unknown, принято политикой) TransportManager должен дописать ключ в
    // known_hosts — иначе следующий connect снова покажет Unknown вместо
    // Trusted (запись должна быть постоянной, а не только для текущей сессии).
    let Some(sshd) = TestSshd::try_start() else {
        eprintln!("SKIP: sshd/ssh-keygen недоступны — интеграционный тест пропущен");
        return;
    };

    let dir = std::env::temp_dir().join(format!(
        "duoleaf-mgr-tofu-{}-{}",
        std::process::id(),
        sshd.port
    ));
    std::fs::create_dir_all(&dir).unwrap();
    let config_path = write_inventory_config(&dir, "testhost", &sshd);
    let known_hosts_path = dir.join("known_hosts");

    let mgr = TransportManager::new(
        InventoryService::new(config_path),
        Some(known_hosts_path.clone()),
    );
    let provider: PasswordProvider = Arc::new(|_| None);

    // known_hosts ещё не существует.
    assert!(!known_hosts_path.exists());

    let session = mgr
        .connect("testhost", None, trust_all_policy(), &provider)
        .await
        .expect("первый connect (TOFU Unknown, принят) должен пройти");
    assert!(matches!(
        session.connection().host_key_decision(),
        Some(HostKeyDecision::Unknown { .. })
    ));

    // Ключ должен быть записан в known_hosts после успешного TOFU-подтверждения.
    let content =
        std::fs::read_to_string(&known_hosts_path).expect("known_hosts должен быть создан");
    assert!(content.contains("testhost"));

    // Второй connect на новом менеджере (свежий verifier из файла) с
    // reject_unknown_policy() должен теперь пройти без вопроса — ключ уже
    // trusted, а не unknown.
    mgr.disconnect("testhost").await;
    let mgr2 = TransportManager::new(
        InventoryService::new(dir.join("ssh_config")),
        Some(known_hosts_path.clone()),
    );
    let session2 = mgr2
        .connect("testhost", None, reject_unknown_policy(), &provider)
        .await
        .expect("второй connect должен пройти без вопроса (ключ уже trusted)");
    assert_eq!(
        session2.connection().host_key_decision(),
        Some(&HostKeyDecision::Trusted)
    );

    std::fs::remove_dir_all(&dir).ok();
}

#[tokio::test]
async fn transport_manager_connect_cancellable() {
    // Кнопка «Отмена» в бейдже подключения: токен до старта попытки не даёт
    // connect'у даже начать handshake и не оставляет сессию в пуле; после
    // сброса токена подключение проходит как обычно.
    let Some(sshd) = TestSshd::try_start() else {
        eprintln!("SKIP: sshd недоступен");
        return;
    };

    let dir = std::env::temp_dir().join(format!(
        "duoleaf-mgr-cancel-{}-{}",
        std::process::id(),
        sshd.port
    ));
    std::fs::create_dir_all(&dir).unwrap();
    let config_path = write_inventory_config(&dir, "testhost", &sshd);

    let mgr = TransportManager::new(InventoryService::new(config_path), None);
    let provider: PasswordProvider = Arc::new(|_| None);

    // 1. Отмена до старта: cancelled() уже готов — biased-ветка выбирается
    // сразу, handshake не начинается, сессия в пул не попадает.
    let cancel = CancellationToken::new();
    cancel.cancel();
    let result = mgr
        .connect_cancellable("testhost", None, trust_all_policy(), &provider, &cancel)
        .await;
    assert!(matches!(result, Err(ManagerError::Cancelled)));
    assert_eq!(mgr.session_count().await, 0);

    // 2. Без отмены подключение проходит и кладёт сессию в пул (регрессия:
    // обёртка не ломает обычный путь).
    let session = mgr
        .connect_cancellable(
            "testhost",
            None,
            trust_all_policy(),
            &provider,
            &CancellationToken::new(),
        )
        .await
        .expect("connect без отмены должен пройти");
    assert_eq!(mgr.session_count().await, 1);
    drop(session);

    std::fs::remove_dir_all(&dir).ok();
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
    assert!(matches!(result, Err(transfer::TransferError::Cancelled)));

    conn.disconnect().await.ok();
}
