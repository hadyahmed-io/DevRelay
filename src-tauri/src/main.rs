#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! The desktop window. It starts DevRelay's server, shows the interface the server serves, and
//! stops the server again when the window closes.

mod backend;

use backend::{Backend, Launch, ShutdownReply};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;
use std::time::Duration;
use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

/// The page `npm run dev:web` serves, used in development builds when it is running.
const DEV_PAGE: &str = "http://localhost:5173/";

#[derive(Default)]
struct Shell {
    backend: Mutex<Option<Backend>>,
    closing: Mutex<bool>,
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .manage(Shell::default())
        .setup(|app| {
            let data_dir = match std::env::var_os("DEVRELAY_DATA_DIR") {
                Some(dir) => PathBuf::from(dir),
                None => app.path().app_local_data_dir()?,
            };
            std::fs::create_dir_all(&data_dir)?;
            let token = backend::desktop_token(&data_dir)?;
            let port = backend::choose_port();
            let page = page_url(port);
            open_window(app.handle(), &page, &token, &data_dir)?;

            let resources = app.path().resource_dir().ok();
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                let launch = Launch { data_dir, resources, token, port };
                start(&handle, launch, page);
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let handle = window.app_handle().clone();
                std::thread::spawn(move || close(&handle, "auto"));
            }
        })
        .run(tauri::generate_context!())
        .expect("DevRelay could not open its window");
}

fn page_url(port: u16) -> Url {
    let dev = cfg!(debug_assertions) && backend::is_listening(5173);
    let address = if dev { DEV_PAGE.to_string() } else { format!("http://127.0.0.1:{port}/") };
    address.parse().expect("a fixed address is valid")
}

fn open_window(app: &AppHandle, page: &Url, token: &str, data_dir: &Path) -> tauri::Result<WebviewWindow> {
    let origin = page.origin().ascii_serialization();
    // Only DevRelay's own page gets the sign-in token.
    let hand_over = format!(
        "if (location.origin === {origin:?}) Object.defineProperty(window, '__DEVRELAY_DESKTOP__', {{ value: {token:?} }});"
    );
    let allowed = origin.clone();
    WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("DevRelay")
        .data_directory(data_dir.to_path_buf())
        .inner_size(1360.0, 860.0)
        .min_inner_size(420.0, 560.0)
        .center()
        .initialization_script(hand_over)
        .on_navigation(move |url| {
            let own = url.origin().ascii_serialization() == allowed
                || url.scheme() == "tauri"
                || url.host_str() == Some("tauri.localhost");
            if !own {
                open_in_browser(url);
            }
            own
        })
        .on_new_window(|url, _features| {
            open_in_browser(&url);
            NewWindowResponse::Deny
        })
        .build()
}

/// Opens a link in the user's normal browser.
fn open_in_browser(url: &Url) {
    if matches!(url.scheme(), "http" | "https") {
        // The address is one argument and no shell is involved, so it cannot run anything.
        let _ = Command::new("rundll32.exe").args(["url.dll,FileProtocolHandler", url.as_str()]).spawn();
    }
}

fn start(app: &AppHandle, launch: Launch, page: Url) {
    let shell = app.state::<Shell>();
    let mut backend = match Backend::start(&launch) {
        Ok(backend) => backend,
        Err(problem) => return show_problem(app, &problem),
    };
    let ready = backend.wait_until_ready(Duration::from_secs(30));
    *shell.backend.lock().unwrap() = Some(backend);
    if let Err(problem) = ready {
        return show_problem(app, &problem);
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.navigate(page);
    }

    // Notices when the server ends, whether that was asked for or not.
    loop {
        std::thread::sleep(Duration::from_millis(200));
        let ended = shell.backend.lock().unwrap().as_mut().is_none_or(Backend::has_ended);
        if !ended {
            continue;
        }
        if *shell.closing.lock().unwrap() {
            app.exit(0);
        } else {
            shell.backend.lock().unwrap().take();
            show_problem(app, "DevRelay's server stopped unexpectedly. Close this window and open DevRelay again.");
        }
        return;
    }
}

/// Asks the server to stop. It answers "ask" when runs are in progress and the user wants to be asked.
fn close(app: &AppHandle, mode: &str) {
    let shell = app.state::<Shell>();
    let reply = shell.backend.lock().unwrap().as_ref().map(|backend| backend.request_shutdown(mode));
    match reply {
        None => app.exit(0),
        Some(Ok(ShutdownReply::Closing)) => {
            *shell.closing.lock().unwrap() = true;
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.set_title("DevRelay (closing)");
            }
        }
        Some(Ok(ShutdownReply::Ask(runs))) => {
            let handle = app.clone();
            let text = if runs == 1 {
                "A run is still in progress. Closing DevRelay stops it.".to_string()
            } else {
                format!("{runs} runs are still in progress. Closing DevRelay stops them.")
            };
            app.dialog()
                .message(text)
                .title("Close DevRelay?")
                .kind(MessageDialogKind::Warning)
                .buttons(MessageDialogButtons::OkCancelCustom("Stop and close".into(), "Keep open".into()))
                .show(move |stop| {
                    if stop {
                        std::thread::spawn(move || close(&handle, "cancel"));
                    }
                });
        }
        Some(Err(_)) => {
            // The server does not answer, so there is nothing left to wait for.
            if let Some(mut backend) = shell.backend.lock().unwrap().take() {
                backend.kill();
            }
            app.exit(0);
        }
    }
}

fn show_problem(app: &AppHandle, problem: &str) {
    if let Some(window) = app.get_webview_window("main") {
        let text = serde_json::to_string(problem).unwrap_or_default();
        let on_start_page = window
            .url()
            .is_ok_and(|url| url.scheme() == "tauri" || url.host_str() == Some("tauri.localhost"));
        if on_start_page {
            let _ = window.eval(format!("window.showProblem({text})"));
        } else {
            app.dialog().message(problem).title("DevRelay").kind(MessageDialogKind::Error).show(|_| {});
        }
    }
}
