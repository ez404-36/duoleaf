//! Интеграционные тесты рекурсивного поиска по SFTP против реального `sshd`
//! (Фаза 5, задача 12). Скипаются, если OpenSSH недоступен.

mod sshd_harness;

use std::sync::{Arc, Mutex};

use duoleaf_lib::core::search::listers::SftpLister;
use duoleaf_lib::core::search::{search, MatchMode, SearchHit, SearchQuery};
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
async fn sftp_search_finds_matches_recursively() {
    let Some(sshd) = TestSshd::try_start() else {
        eprintln!("SKIP: sshd недоступен");
        return;
    };
    let conn = connect(&sshd).await;
    let sftp = SftpClient::open(&conn).await.expect("SFTP open");

    // Готовим дерево: base/{a.rs, sub/{b.rs, c.txt, deep/d.rs}}.
    let base = sshd.dir.join("search_root");
    std::fs::create_dir_all(base.join("sub").join("deep")).unwrap();
    std::fs::write(base.join("a.rs"), b"x").unwrap();
    std::fs::write(base.join("sub").join("b.rs"), b"x").unwrap();
    std::fs::write(base.join("sub").join("c.txt"), b"x").unwrap();
    std::fs::write(base.join("sub").join("deep").join("d.rs"), b"x").unwrap();

    let root = base.to_string_lossy().into_owned();
    let lister = SftpLister::new(&sftp);
    let query = SearchQuery {
        root,
        pattern: "*.rs".into(),
        case_sensitive: false,
        mode: MatchMode::Glob,
        max_depth: None,
        max_results: None,
    };

    let hits = Arc::new(Mutex::new(Vec::<SearchHit>::new()));
    let cl = Arc::clone(&hits);
    let cancel = CancellationToken::new();
    let outcome = search(&lister, &query, 2, &cancel, move |batch| {
        cl.lock().unwrap().extend(batch);
    })
    .await
    .expect("поиск завершился");

    let mut names: Vec<String> = hits
        .lock()
        .unwrap()
        .iter()
        .map(|h| h.name.clone())
        .collect();
    names.sort();
    assert_eq!(names, ["a.rs", "b.rs", "d.rs"]);
    assert_eq!(outcome.matched, 3);
    assert!(!outcome.truncated);

    conn.disconnect().await.ok();
}

#[tokio::test]
async fn sftp_search_respects_depth_and_limit() {
    let Some(sshd) = TestSshd::try_start() else {
        eprintln!("SKIP: sshd недоступен");
        return;
    };
    let conn = connect(&sshd).await;
    let sftp = SftpClient::open(&conn).await.expect("SFTP open");

    let base = sshd.dir.join("search_depth");
    std::fs::create_dir_all(base.join("l1").join("l2")).unwrap();
    std::fs::write(base.join("top.txt"), b"x").unwrap();
    std::fs::write(base.join("l1").join("mid.txt"), b"x").unwrap();
    std::fs::write(base.join("l1").join("l2").join("deep.txt"), b"x").unwrap();

    let root = base.to_string_lossy().into_owned();
    let lister = SftpLister::new(&sftp);

    // Глубина 1: top.txt + mid.txt, но не deep.txt.
    let query = SearchQuery {
        root: root.clone(),
        pattern: "*.txt".into(),
        case_sensitive: false,
        mode: MatchMode::Glob,
        max_depth: Some(1),
        max_results: None,
    };
    let hits = Arc::new(Mutex::new(Vec::<SearchHit>::new()));
    let cl = Arc::clone(&hits);
    let cancel = CancellationToken::new();
    search(&lister, &query, 10, &cancel, move |batch| {
        cl.lock().unwrap().extend(batch);
    })
    .await
    .expect("поиск с лимитом глубины");

    let mut names: Vec<String> = hits
        .lock()
        .unwrap()
        .iter()
        .map(|h| h.name.clone())
        .collect();
    names.sort();
    assert_eq!(names, ["mid.txt", "top.txt"]);

    conn.disconnect().await.ok();
}
