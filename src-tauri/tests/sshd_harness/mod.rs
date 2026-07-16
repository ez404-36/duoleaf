//! Тестовый харнесс: поднимает эфемерный `sshd` с ключевой аутентификацией
//! и `internal-sftp`, чтобы интеграционные тесты работали против реального
//! SSH-сервера (см. AGENTS.md — интеграционные тесты транспорта).
//!
//! Требует установленных `sshd` и `ssh-keygen` (OpenSSH). Если их нет —
//! [`TestSshd::try_start`] вернёт `None`, и тест корректно скипнется как
//! «окружение недоступно» (это не подгонка, а отсутствие предусловия).

use std::io::Write;
use std::net::TcpListener;
use std::path::PathBuf;
use std::process::{Child, Command};

/// Запущенный тестовый sshd со всеми артефактами.
pub struct TestSshd {
    child: Child,
    pub port: u16,
    pub dir: PathBuf,
    pub client_key_path: PathBuf,
    pub user: String,
}

fn free_port() -> u16 {
    TcpListener::bind("127.0.0.1:0")
        .expect("bind")
        .local_addr()
        .expect("local_addr")
        .port()
}

fn sshd_path() -> Option<PathBuf> {
    for candidate in ["/usr/sbin/sshd", "/usr/bin/sshd", "/sbin/sshd"] {
        let p = PathBuf::from(candidate);
        if p.exists() {
            return Some(p);
        }
    }
    None
}

fn keygen(dir: &std::path::Path, name: &str) -> Option<PathBuf> {
    let path = dir.join(name);
    let status = Command::new("ssh-keygen")
        .args(["-t", "ed25519", "-N", "", "-q", "-f"])
        .arg(&path)
        .status()
        .ok()?;
    status.success().then_some(path)
}

impl TestSshd {
    /// Пытается запустить sshd. Возвращает `None`, если инструменты OpenSSH
    /// недоступны или сервер не удалось поднять после нескольких попыток.
    ///
    /// `free_port()` подвержен TOCTOU-гонке: между выбором порта и `bind` внутри
    /// sshd другой параллельный тестовый бинарь может занять тот же порт. Поэтому
    /// делаем несколько попыток с новым портом.
    pub fn try_start() -> Option<Self> {
        let sshd = sshd_path()?;
        for _ in 0..5 {
            if let Some(instance) = Self::try_start_once(&sshd) {
                return Some(instance);
            }
        }
        None
    }

    fn try_start_once(sshd: &std::path::Path) -> Option<Self> {
        let dir = std::env::temp_dir().join(format!(
            "duoleaf-sshd-{}-{}",
            std::process::id(),
            free_port()
        ));
        std::fs::create_dir_all(&dir).ok()?;

        // Ключ хоста и клиентский ключ.
        let host_key = keygen(&dir, "host_ed25519")?;
        let client_key = keygen(&dir, "client_ed25519")?;
        let client_pub = std::fs::read_to_string(dir.join("client_ed25519.pub")).ok()?;

        // authorized_keys для текущего пользователя.
        let auth_keys = dir.join("authorized_keys");
        std::fs::write(&auth_keys, &client_pub).ok()?;
        set_permissions(&auth_keys, 0o600);
        set_permissions(&dir, 0o700);

        let user = whoami();
        let port = free_port();

        // Минимальный sshd_config: только ключи, internal-sftp.
        let config_path = dir.join("sshd_config");
        let config = format!(
            "Port {port}\n\
             ListenAddress 127.0.0.1\n\
             HostKey {host_key}\n\
             PidFile {pid}\n\
             LogLevel QUIET\n\
             UsePAM no\n\
             PasswordAuthentication no\n\
             PubkeyAuthentication yes\n\
             AuthorizedKeysFile {auth}\n\
             StrictModes no\n\
             Subsystem sftp internal-sftp\n",
            host_key = host_key.display(),
            pid = dir.join("sshd.pid").display(),
            auth = auth_keys.display(),
        );
        let mut f = std::fs::File::create(&config_path).ok()?;
        f.write_all(config.as_bytes()).ok()?;

        let mut child = Command::new(sshd)
            .arg("-D") // foreground
            .arg("-f")
            .arg(&config_path)
            .spawn()
            .ok()?;

        // Ждём, пока порт начнёт принимать соединения. Если процесс sshd умер
        // (например, порт занят гонкой) — прекращаем ждать и сигналим о неудаче.
        for _ in 0..50 {
            if matches!(child.try_wait(), Ok(Some(_))) {
                break; // sshd завершился (не смог занять порт и т.п.)
            }
            if std::net::TcpStream::connect(("127.0.0.1", port)).is_ok() {
                return Some(TestSshd {
                    child,
                    port,
                    dir,
                    client_key_path: client_key,
                    user,
                });
            }
            std::thread::sleep(std::time::Duration::from_millis(100));
        }

        // Не поднялся — прибираем и сообщаем о неудаче (вызывающий повторит).
        child.kill().ok();
        child.wait().ok();
        std::fs::remove_dir_all(&dir).ok();
        None
    }
}

impl Drop for TestSshd {
    fn drop(&mut self) {
        self.child.kill().ok();
        self.child.wait().ok();
        std::fs::remove_dir_all(&self.dir).ok();
    }
}

fn whoami() -> String {
    std::env::var("USER")
        .or_else(|_| std::env::var("LOGNAME"))
        .unwrap_or_else(|_| "root".to_string())
}

#[cfg(unix)]
fn set_permissions(path: &std::path::Path, mode: u32) {
    use std::os::unix::fs::PermissionsExt;
    if let Ok(meta) = std::fs::metadata(path) {
        let mut perms = meta.permissions();
        perms.set_mode(mode);
        std::fs::set_permissions(path, perms).ok();
    }
}

#[cfg(not(unix))]
fn set_permissions(_path: &std::path::Path, _mode: u32) {}
