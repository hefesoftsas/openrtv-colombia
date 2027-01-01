#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{sync::Mutex, time::Duration};
use tauri::{webview::NewWindowResponse, Manager, RunEvent, Url, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_shell::{process::{CommandChild, CommandEvent}, ShellExt};

const HOST: &str = "127.0.0.1";
const PORT: u16 = 42317;

#[derive(Default)]
struct Server(Mutex<Option<CommandChild>>);

fn stop(app: &tauri::AppHandle) {
    if let Ok(mut child) = app.state::<Server>().0.lock() {
        if let Some(process) = child.take() {
            let _ = process.kill();
        }
    }
}

fn show_error(window: &tauri::WebviewWindow) {
    let _ = window.eval(
        "document.getElementById('status').textContent = 'No se pudo iniciar Open RTV Colombia. Cierra la aplicación e inténtalo de nuevo.'"
    );
}

fn start(app: &tauri::AppHandle, window: tauri::WebviewWindow, origin: Url) {
    let mut command = match app.shell().sidecar("openrtv-server") {
        Ok(command) => command,
        Err(_) => return show_error(&window),
    };
    command = command
        .env("OPENRTV_WEB_HOST", HOST)
        .env("PORT", PORT.to_string())
        .env("OPENRTV_WEB_DESKTOP", "1")
        .env("OPENRTV_WEB_TLS_CERT", "")
        .env("OPENRTV_WEB_TLS_KEY", "")
        .env("OPENRTV_WEB_ENV_FILE", "");
    if let Ok(config) = app.path().app_config_dir() {
        let path = config.join("community.env");
        if path.is_file() {
            command = command.env("OPENRTV_WEB_ENV_FILE", path);
        }
    }
    let (mut events, child) = match command.spawn() {
        Ok(spawned) => spawned,
        Err(_) => return show_error(&window),
    };
    *app.state::<Server>().0.lock().expect("server lock") = Some(child);

    tauri::async_runtime::spawn_blocking(move || {
        let deadline = std::time::Instant::now() + Duration::from_secs(15);
        let ready = format!("Open RTV Colombia Web · http://{HOST}:{PORT}");
        while std::time::Instant::now() < deadline {
            match events.try_recv() {
                Ok(CommandEvent::Stdout(line)) if String::from_utf8_lossy(&line).trim() == ready => {
                    if window.navigate(origin).is_err() {
                        show_error(&window);
                    }
                    return;
                }
                Ok(CommandEvent::Error(_) | CommandEvent::Terminated(_)) => break,
                Ok(_) => {}
                Err(_) => std::thread::sleep(Duration::from_millis(30)),
            }
        }
        show_error(&window);
        stop(window.app_handle());
    });
}

fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_opener::init())
        .manage(Server::default())
        .setup(|app| {
            let origin = Url::parse(&format!("http://{HOST}:{PORT}/"))?;
            let allowed = origin.clone();
            let handle = app.handle().clone();
            let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Open RTV Colombia")
                .inner_size(1220.0, 800.0)
                .min_inner_size(480.0, 480.0)
                .on_navigation(move |url| {
                    url.origin() == allowed.origin()
                        || matches!(url.as_str(), "tauri://localhost/" | "tauri://localhost/index.html" | "http://tauri.localhost/" | "http://tauri.localhost/index.html")
                })
                .on_new_window(move |url, _| {
                    if matches!(url.scheme(), "https" | "http") {
                        let _ = handle.opener().open_url(url.as_str(), None::<&str>);
                    }
                    NewWindowResponse::Deny
                })
                .build()?;
            start(app.handle(), window, origin);
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "main" && matches!(event, tauri::WindowEvent::Destroyed) {
                window.app_handle().exit(0);
            }
        })
        .build(tauri::generate_context!())
        .expect("No se pudo crear Open RTV Colombia");

    app.run(|handle, event| {
        if matches!(event, RunEvent::Exit) {
            stop(handle);
        }
    });
}
