//! Интеграционный тест просмотрщика F3 против реального `sshd`:
//! `SftpClient::view_file` (чтение remote-файла с лимитом и классификацией).
//! Скипается, если OpenSSH недоступен.

mod sshd_harness;

use duoleaf_lib::core::sftp_native::SftpClient;
use duoleaf_lib::core::ssh_transport::{
    trust_all_policy, AuthConfig, AuthMethodKind, HostKeyVerifier, SshConnection,
};
use duoleaf_lib::core::viewer::{ViewContent, DEFAULT_VIEW_LIMIT};
use sshd_harness::TestSshd;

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
async fn view_text_file() {
    let Some(sshd) = TestSshd::try_start() else {
        eprintln!("SKIP: sshd недоступен");
        return;
    };
    let conn = connect(&sshd).await;
    let sftp = SftpClient::open(&conn).await.expect("SFTP open");

    let file = sshd.dir.join("note.txt");
    std::fs::write(&file, "привет, мир\n").unwrap();

    let content = sftp
        .view_file(&file.to_string_lossy(), DEFAULT_VIEW_LIMIT)
        .await
        .expect("view text");
    assert_eq!(
        content,
        ViewContent::Text {
            text: "привет, мир\n".into()
        }
    );
}

#[tokio::test]
async fn view_image_detected_by_extension() {
    let Some(sshd) = TestSshd::try_start() else {
        eprintln!("SKIP: sshd недоступен");
        return;
    };
    let conn = connect(&sshd).await;
    let sftp = SftpClient::open(&conn).await.expect("SFTP open");

    let file = sshd.dir.join("pixel.png");
    std::fs::write(&file, b"not really png bytes").unwrap();

    let content = sftp
        .view_file(&file.to_string_lossy(), DEFAULT_VIEW_LIMIT)
        .await
        .expect("view image");
    match content {
        ViewContent::Image { mime, base64 } => {
            assert_eq!(mime, "image/png");
            assert!(!base64.is_empty());
        }
        other => panic!("ожидалось Image, получено {other:?}"),
    }
}

#[tokio::test]
async fn view_binary_gives_hex_preview() {
    let Some(sshd) = TestSshd::try_start() else {
        eprintln!("SKIP: sshd недоступен");
        return;
    };
    let conn = connect(&sshd).await;
    let sftp = SftpClient::open(&conn).await.expect("SFTP open");

    let file = sshd.dir.join("data.bin");
    std::fs::write(&file, [0x00u8, 0xff, 0x1a]).unwrap();

    let content = sftp
        .view_file(&file.to_string_lossy(), DEFAULT_VIEW_LIMIT)
        .await
        .expect("view binary");
    match content {
        ViewContent::Binary { size, .. } => assert_eq!(size, 3),
        other => panic!("ожидалось Binary, получено {other:?}"),
    }
}

#[tokio::test]
async fn view_too_large_known_size_skips_download() {
    let Some(sshd) = TestSshd::try_start() else {
        eprintln!("SKIP: sshd недоступен");
        return;
    };
    let conn = connect(&sshd).await;
    let sftp = SftpClient::open(&conn).await.expect("SFTP open");

    let file = sshd.dir.join("big.txt");
    std::fs::write(&file, vec![b'a'; 64]).unwrap();

    let content = sftp
        .view_file(&file.to_string_lossy(), 16)
        .await
        .expect("view too large");
    assert_eq!(
        content,
        ViewContent::TooLarge {
            size: 64,
            limit: 16
        }
    );
}

#[tokio::test]
async fn view_at_exact_limit_boundary_is_not_too_large() {
    // Граница лимита: size == limit — файл ещё просматривается, не TooLarge.
    // (Случай «файл вырос между stat и open» детерминированно против живого
    // сервера не воспроизвести; обрезку чтения на limit+1 байтах он покрывает
    // defensively в самой реализации.)
    let Some(sshd) = TestSshd::try_start() else {
        eprintln!("SKIP: sshd недоступен");
        return;
    };
    let conn = connect(&sshd).await;
    let sftp = SftpClient::open(&conn).await.expect("SFTP open");

    let file = sshd.dir.join("boundary.txt");
    std::fs::write(&file, "x".repeat(16)).unwrap();

    let content = sftp
        .view_file(&file.to_string_lossy(), 16)
        .await
        .expect("view boundary");
    match content {
        ViewContent::Text { text } => assert_eq!(text, "x".repeat(16)),
        other => panic!("ожидалось Text на границе лимита, получено {other:?}"),
    }
}

#[tokio::test]
async fn view_directory_errors() {
    let Some(sshd) = TestSshd::try_start() else {
        eprintln!("SKIP: sshd недоступен");
        return;
    };
    let conn = connect(&sshd).await;
    let sftp = SftpClient::open(&conn).await.expect("SFTP open");

    let dir = sshd.dir.join("adir");
    std::fs::create_dir_all(&dir).unwrap();

    let result = sftp
        .view_file(&dir.to_string_lossy(), DEFAULT_VIEW_LIMIT)
        .await;
    assert!(result.is_err(), "просмотр директории должен падать");
}

#[tokio::test]
async fn view_missing_file_errors() {
    let Some(sshd) = TestSshd::try_start() else {
        eprintln!("SKIP: sshd недоступен");
        return;
    };
    let conn = connect(&sshd).await;
    let sftp = SftpClient::open(&conn).await.expect("SFTP open");

    let missing = sshd.dir.join("missing.txt");
    let result = sftp
        .view_file(&missing.to_string_lossy(), DEFAULT_VIEW_LIMIT)
        .await;
    assert!(
        result.is_err(),
        "просмотр отсутствующего файла должен падать"
    );
}
