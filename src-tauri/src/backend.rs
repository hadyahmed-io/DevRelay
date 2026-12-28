//! Starting, checking and stopping DevRelay's Node server.

use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::time::{Duration, Instant};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const DEFAULT_PORT: u16 = 3001;
const OLDEST_NODE: (u32, u32) = (22, 5);

pub struct Launch {
    pub data_dir: PathBuf,
    pub resources: Option<PathBuf>,
    pub token: String,
    pub port: u16,
}

pub struct Backend {
    child: Child,
    /// The server stops by itself when this pipe closes, so a crash of the window leaves nothing running.
    _alive: Option<ChildStdin>,
    port: u16,
    token: String,
    log: PathBuf,
}

#[derive(Debug, PartialEq)]
pub enum ShutdownReply {
    Closing,
    Ask(u64),
}

fn local(port: u16) -> SocketAddr {
    SocketAddr::from(([127, 0, 0, 1], port))
}

pub fn is_listening(port: u16) -> bool {
    TcpStream::connect_timeout(&local(port), Duration::from_millis(200)).is_ok()
}

/// The usual port, so the MCP address stays the same, or a free one when another program has it.
pub fn choose_port() -> u16 {
    if TcpListener::bind(local(DEFAULT_PORT)).is_ok() {
        return DEFAULT_PORT;
    }
    TcpListener::bind(local(0)).and_then(|free| free.local_addr()).map_or(DEFAULT_PORT, |address| address.port())
}

/// The secret this window signs in with. The server reads the same file.
pub fn desktop_token(data_dir: &Path) -> io::Result<String> {
    let file = data_dir.join("desktop-token");
    let usable = |text: &str| text.len() >= 32 && text.bytes().all(|byte| byte.is_ascii_alphanumeric());
    if let Ok(text) = fs::read_to_string(&file) {
        if usable(text.trim()) {
            return Ok(text.trim().to_string());
        }
    }
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|err| io::Error::other(err.to_string()))?;
    let token: String = bytes.iter().map(|byte| format!("{byte:02x}")).collect();
    fs::write(&file, &token)?;
    Ok(token)
}

struct Entry {
    script: PathBuf,
    /// Folder that holds the migrations, the interface and the docs.
    root: PathBuf,
}

fn find_entry(resources: Option<&Path>) -> Option<Entry> {
    let in_project = |root: PathBuf| Entry { script: root.join("apps/api/dist/server.js"), root };
    let mut places = Vec::new();
    if let Some(root) = std::env::var_os("DEVRELAY_ROOT") {
        places.push(in_project(PathBuf::from(root)));
    }
    if cfg!(debug_assertions) {
        places.push(in_project(Path::new(env!("CARGO_MANIFEST_DIR")).join("..")));
    }
    if let Some(resources) = resources {
        let root = resources.join("backend");
        places.push(Entry { script: root.join("server.js"), root });
    }
    places.into_iter().find(|entry| entry.script.is_file())
}

/// Node does not understand the `\\?\` form Windows gives to resolved paths.
fn plain(path: &Path) -> PathBuf {
    let text = path.to_string_lossy();
    PathBuf::from(text.strip_prefix(r"\\?\").unwrap_or(&text))
}

fn find_node() -> Result<PathBuf, String> {
    let from_path = std::env::var_os("PATH")
        .map(|path| std::env::split_paths(&path).map(|dir| dir.join("node.exe")).collect::<Vec<_>>())
        .unwrap_or_default();
    let installed = std::env::var_os("ProgramFiles").map(|dir| PathBuf::from(dir).join("nodejs").join("node.exe"));
    let mut oldest_seen = None;
    for node in from_path.into_iter().chain(installed).filter(|file| file.is_file()) {
        let Ok(output) = Command::new(&node).arg("--version").creation_flags(CREATE_NO_WINDOW).output() else {
            continue;
        };
        let version = String::from_utf8_lossy(&output.stdout).trim().to_string();
        if parse_version(&version).is_some_and(|found| found >= OLDEST_NODE) {
            return Ok(node);
        }
        oldest_seen = Some(version);
    }
    let needed = format!("{}.{}", OLDEST_NODE.0, OLDEST_NODE.1);
    Err(match oldest_seen {
        Some(version) => format!("DevRelay needs Node.js {needed} or newer, and this computer has {version}. Update it from nodejs.org, then open DevRelay again."),
        None => format!("DevRelay needs Node.js {needed} or newer. Install it from nodejs.org, then open DevRelay again."),
    })
}

fn parse_version(text: &str) -> Option<(u32, u32)> {
    let mut parts = text.trim_start_matches('v').split('.');
    Some((parts.next()?.parse().ok()?, parts.next()?.parse().ok()?))
}

/// Projects that were used from source keep their database; everything else lives in the data folder.
fn database_path(root: &Path, data_dir: &Path) -> PathBuf {
    let existing = root.join("database").join("devrelay.db");
    if existing.is_file() { existing } else { data_dir.join("devrelay.db") }
}

impl Backend {
    pub fn start(launch: &Launch) -> Result<Self, String> {
        let entry = find_entry(launch.resources.as_deref())
            .ok_or("DevRelay's server is missing from this installation. Install DevRelay again.")?;
        let node = find_node()?;
        let root = plain(&entry.root);
        let log = launch.data_dir.join("server.log");
        let output = File::create(&log).map_err(|err| format!("DevRelay cannot write to {}: {err}", log.display()))?;
        let errors = output.try_clone().map_err(|err| err.to_string())?;

        let mut command = Command::new(node);
        command
            .arg(plain(&entry.script))
            .current_dir(&launch.data_dir)
            .env("PORT", launch.port.to_string())
            .env("HOST", "127.0.0.1")
            .env("DEVRELAY_RESOURCES", &root)
            .env("DEVRELAY_DATA_DIR", &launch.data_dir)
            .env("DEVRELAY_DESKTOP_TOKEN", &launch.token)
            .env("DEVRELAY_STOP_WITH_STDIN", "1")
            .creation_flags(CREATE_NO_WINDOW)
            .stdin(Stdio::piped())
            .stdout(output)
            .stderr(errors);
        if std::env::var_os("DATABASE_PATH").is_none() {
            command.env("DATABASE_PATH", database_path(&root, &launch.data_dir));
        }
        let mut child = command.spawn().map_err(|err| format!("Node.js could not be started: {err}"))?;
        Ok(Self { _alive: child.stdin.take(), child, port: launch.port, token: launch.token.clone(), log })
    }

    pub fn wait_until_ready(&mut self, limit: Duration) -> Result<(), String> {
        let started = Instant::now();
        while started.elapsed() < limit {
            if self.has_ended() {
                return Err(format!("DevRelay's server could not start. {}", self.last_log_line()));
            }
            if self.send("GET", "/api/health", "").is_ok_and(|reply| reply.contains("devrelay-api")) {
                return Ok(());
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        Err(format!("DevRelay's server is taking too long to start. Details are in {}.", self.log.display()))
    }

    pub fn has_ended(&mut self) -> bool {
        !matches!(self.child.try_wait(), Ok(None))
    }

    pub fn request_shutdown(&self, mode: &str) -> Result<ShutdownReply, String> {
        let reply = self
            .send("POST", "/api/desktop/shutdown", &serde_json::json!({ "mode": mode }).to_string())
            .map_err(|err| err.to_string())?;
        parse_shutdown_reply(&reply).ok_or(reply)
    }

    pub fn kill(&mut self) {
        let _ = Command::new("taskkill.exe")
            .args(["/PID", &self.child.id().to_string(), "/T", "/F"])
            .creation_flags(CREATE_NO_WINDOW)
            .status();
    }

    fn send(&self, method: &str, path: &str, body: &str) -> io::Result<String> {
        let mut stream = TcpStream::connect_timeout(&local(self.port), Duration::from_secs(2))?;
        stream.set_read_timeout(Some(Duration::from_secs(5)))?;
        write!(
            stream,
            "{method} {path} HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nConnection: close\r\nX-DevRelay-Desktop: {}\r\n\
             Content-Type: application/json\r\nContent-Length: {}\r\n\r\n{body}",
            self.port,
            self.token,
            body.len()
        )?;
        let mut reply = String::new();
        stream.read_to_string(&mut reply)?;
        Ok(reply)
    }

    fn last_log_line(&self) -> String {
        let text = fs::read_to_string(&self.log).unwrap_or_default();
        let line = text.lines().rev().find(|line| !line.trim().is_empty()).unwrap_or("").trim();
        // The server logs JSON lines; the message is the useful part.
        serde_json::from_str::<serde_json::Value>(line)
            .ok()
            .and_then(|value| value["message"].as_str().map(str::to_string))
            .unwrap_or_else(|| line.to_string())
    }
}

fn parse_shutdown_reply(reply: &str) -> Option<ShutdownReply> {
    let body = reply.split_once("\r\n\r\n")?.1;
    let json = body.get(body.find('{')?..=body.rfind('}')?)?;
    let value: serde_json::Value = serde_json::from_str(json).ok()?;
    match value["state"].as_str()? {
        "closing" => Some(ShutdownReply::Closing),
        "ask" => Some(ShutdownReply::Ask(value["activeRuns"].as_u64()?)),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_node_versions() {
        assert_eq!(parse_version("v24.16.0"), Some((24, 16)));
        assert!(parse_version("v20.11.1").unwrap() < OLDEST_NODE);
        assert_eq!(parse_version("nonsense"), None);
    }

    #[test]
    fn understands_the_shutdown_answers() {
        let http = |body: &str| format!("HTTP/1.1 200 OK\r\nX: y\r\n\r\n{body}");
        assert_eq!(parse_shutdown_reply(&http(r#"{"state":"ask","activeRuns":2}"#)), Some(ShutdownReply::Ask(2)));
        assert_eq!(parse_shutdown_reply(&http("e\r\n{\"state\":\"closing\"}\r\n0")), Some(ShutdownReply::Closing));
        assert_eq!(parse_shutdown_reply(&http(r#"{"error":{"code":"FORBIDDEN"}}"#)), None);
    }

    #[test]
    fn keeps_the_same_token_and_replaces_a_broken_one() {
        let dir = std::env::temp_dir().join(format!("devrelay-token-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let first = desktop_token(&dir).unwrap();
        assert_eq!(first.len(), 64);
        assert_eq!(desktop_token(&dir).unwrap(), first);
        fs::write(dir.join("desktop-token"), "\"; alert(1)").unwrap();
        assert_ne!(desktop_token(&dir).unwrap(), "\"; alert(1)");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn removes_the_long_path_prefix() {
        assert_eq!(plain(Path::new(r"\\?\C:\app\server.js")), PathBuf::from(r"C:\app\server.js"));
    }
}
