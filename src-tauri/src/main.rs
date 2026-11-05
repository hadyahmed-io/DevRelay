#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::Serialize;
use std::net::TcpStream;
use std::os::windows::process::CommandExt;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{Manager, RunEvent};

const CREATE_NO_WINDOW: u32 = 0x08000000;

struct ManagedBackendProcess {
    child: Mutex<Option<Child>>,
    webview_data_dir: PathBuf,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DesktopShellInfo {
    shell: String,
    version: String,
    platform: String,
    arch: String,
    backend_url: String,
    managed_backend: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FolderDialogResult {
    cancelled: bool,
    path: Option<String>,
}

fn is_backend_reachable() -> bool {
    TcpStream::connect_timeout(
        &"127.0.0.1:3001".parse().unwrap(),
        Duration::from_millis(350),
    )
    .is_ok()
}

fn resolve_node_executable() -> String {
    let candidates = [
        "C:\\Program Files\\nodejs\\node.exe",
        "C:\\Program Files (x86)\\nodejs\\node.exe",
    ];
    for c in candidates {
        if PathBuf::from(c).exists() {
            return c.to_string();
        }
    }
    "node".to_string()
}

fn kill_other_desktop_instances() {
    let my_pid = std::process::id();
    let filter = format!("PID ne {}", my_pid);
    let _ = Command::new("taskkill.exe")
        .args(["/F", "/IM", "devrelay-desktop.exe", "/FI", &filter])
        .creation_flags(CREATE_NO_WINDOW)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status();
}

fn discover_backend_script_candidates() -> Vec<PathBuf> {
    let mut candidates = Vec::new();

    if let Ok(explicit_entry) = std::env::var("DEVRELAY_BACKEND_ENTRY") {
        let p = PathBuf::from(explicit_entry);
        if !p.as_os_str().is_empty() {
            candidates.push(p);
        }
    }

    if let Ok(explicit_root) = std::env::var("DEVRELAY_ROOT") {
        let root = PathBuf::from(explicit_root);
        if !root.as_os_str().is_empty() {
            candidates.push(root.join("apps").join("api").join("dist").join("server.js"));
        }
    }

    if let Ok(cwd) = std::env::current_dir() {
        for ancestor in cwd.ancestors().take(5) {
            candidates.push(
                ancestor
                    .join("apps")
                    .join("api")
                    .join("dist")
                    .join("server.js"),
            );
        }
    }

    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(exe_dir) = exe_path.parent() {
            candidates.push(exe_dir.join("resources").join("server.js"));
            for ancestor in exe_dir.ancestors().take(6) {
                candidates.push(
                    ancestor
                        .join("apps")
                        .join("api")
                        .join("dist")
                        .join("server.js"),
                );
            }
        }
    }

    candidates
}

fn try_spawn_local_backend() -> Option<Child> {
    if is_backend_reachable() {
        return None;
    }

    let fallback_cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    let candidates = discover_backend_script_candidates();
    let node_bin = resolve_node_executable();

    for server_js in candidates {
        if server_js.exists() {
            let work_dir = server_js
                .parent()
                .and_then(|p| p.parent())
                .and_then(|p| p.parent())
                .and_then(|p| p.parent())
                .unwrap_or(&fallback_cwd);

            if let Ok(child) = Command::new(&node_bin)
                .arg(&server_js)
                .current_dir(work_dir)
                .creation_flags(CREATE_NO_WINDOW)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn()
            {
                for _ in 0..14 {
                    if is_backend_reachable() {
                        break;
                    }
                    std::thread::sleep(Duration::from_millis(250));
                }
                return Some(child);
            }
        }
    }

    None
}

#[tauri::command]
fn get_desktop_info(state: tauri::State<'_, ManagedBackendProcess>) -> DesktopShellInfo {
    let has_child = state
        .child
        .lock()
        .map(|guard| guard.is_some())
        .unwrap_or(false);

    DesktopShellInfo {
        shell: "tauri-v2-windows".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        platform: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        backend_url: "http://127.0.0.1:3001".to_string(),
        managed_backend: has_child,
    }
}

#[tauri::command]
fn select_folder_dialog(initial_dir: Option<String>) -> Result<FolderDialogResult, String> {
    let start_dir = initial_dir.unwrap_or_else(|| {
        std::env::current_dir()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_else(|_| "C:\\".to_string())
    });

    let escaped = start_dir.replace('\'', "''");
    let ps_script = format!(
        "Add-Type -AssemblyName System.Windows.Forms; \
         $dlg = New-Object System.Windows.Forms.FolderBrowserDialog; \
         $dlg.Description = 'Select Project Workspace Directory for DevRelay'; \
         $dlg.ShowNewFolderButton = $true; \
         $dlg.SelectedPath = '{}'; \
         $top = New-Object System.Windows.Forms.Form; \
         $top.TopMost = $true; \
         if ($dlg.ShowDialog($top) -eq [System.Windows.Forms.DialogResult]::OK) {{ Write-Output $dlg.SelectedPath }}",
        escaped
    );

    let output = Command::new("powershell.exe")
        .args(["-NoProfile", "-STA", "-Command", &ps_script])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Failed to open Windows folder dialog: {}", e))?;

    let selected = String::from_utf8_lossy(&output.stdout)
        .lines()
        .last()
        .unwrap_or("")
        .trim()
        .to_string();

    if selected.is_empty() {
        Ok(FolderDialogResult {
            cancelled: true,
            path: None,
        })
    } else {
        Ok(FolderDialogResult {
            cancelled: false,
            path: Some(selected),
        })
    }
}

#[tauri::command]
fn open_path_in_explorer(path: String) -> Result<bool, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() || trimmed.chars().any(|c| c.is_control()) {
        return Err("Invalid directory path.".to_string());
    }
    let pb = PathBuf::from(trimmed);
    if !pb.exists() || !pb.is_dir() {
        return Err("Specified directory does not exist.".to_string());
    }
    let canonical = std::fs::canonicalize(&pb).unwrap_or(pb);

    Command::new("explorer.exe")
        .arg(&canonical)
        .spawn()
        .map_err(|e| format!("Failed to open Windows Explorer: {}", e))?;
    Ok(true)
}

#[tauri::command]
fn send_windows_notification(title: String, body: String) -> Result<bool, String> {
    let safe_title = title.replace('\'', "''");
    let safe_body = body.replace('\'', "''");
    let ps_script = format!(
        "[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null; \
         [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null; \
         $template = \"<toast><visual><binding template='ToastGeneric'><text>{}</text><text>{}</text></binding></visual></toast>\"; \
         $xml = New-Object Windows.Data.Xml.Dom.XmlDocument; \
         $xml.LoadXml($template); \
         $toast = [Windows.UI.Notifications.ToastNotification]::new($xml); \
         [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('DevRelay').Show($toast);",
        safe_title, safe_body
    );

    let _ = Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-Command", &ps_script])
        .creation_flags(CREATE_NO_WINDOW)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn();

    Ok(true)
}

fn main() {
    kill_other_desktop_instances();

    // Use a per-process WebView2 user-data directory so a stale or sandboxed process
    // can never lock the profile folder and block launching from the Desktop shortcut.
    let webview_data_dir =
        std::env::temp_dir().join(format!("devrelay-wv2-{}", std::process::id()));
    let _ = std::fs::create_dir_all(&webview_data_dir);
    std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", &webview_data_dir);

    if std::env::var_os("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").is_none() {
        std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", "--no-sandbox");
    }

    let spawned_backend = try_spawn_local_backend();

    let app = tauri::Builder::default()
        .manage(ManagedBackendProcess {
            child: Mutex::new(spawned_backend),
            webview_data_dir: webview_data_dir.clone(),
        })
        .setup(|app| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_desktop_info,
            select_folder_dialog,
            open_path_in_explorer,
            send_windows_notification
        ])
        .build(tauri::generate_context!())
        .expect("error while building DevRelay Tauri application");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            if let Some(state) = app_handle.try_state::<ManagedBackendProcess>() {
                if let Ok(mut guard) = state.child.lock() {
                    if let Some(mut child) = guard.take() {
                        let pid = child.id();
                        let _ = Command::new("taskkill.exe")
                            .args(["/PID", &pid.to_string(), "/T", "/F"])
                            .creation_flags(CREATE_NO_WINDOW)
                            .stdin(Stdio::null())
                            .stdout(Stdio::null())
                            .stderr(Stdio::null())
                            .status();
                        let _ = child.kill();
                    }
                }
                let _ = std::fs::remove_dir_all(&state.webview_data_dir);
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_discover_backend_script_candidates_is_portable() {
        let candidates = discover_backend_script_candidates();
        assert!(!candidates.is_empty());
        assert!(candidates
            .iter()
            .any(|p| p.ends_with("apps\\api\\dist\\server.js") || p.ends_with("apps/api/dist/server.js")));
    }

    #[test]
    fn test_open_path_in_explorer_rejects_invalid_paths() {
        assert!(open_path_in_explorer("".to_string()).is_err());
        assert!(open_path_in_explorer("nonexistent_dir_12345_xyz".to_string()).is_err());
    }
}

