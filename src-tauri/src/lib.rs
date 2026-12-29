mod elevate;
mod files;
mod pty;
mod shell;
mod wallpaper;
#[cfg(windows)]
mod memory;

use serde::Serialize;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_updater::UpdaterExt;

// ---------- start folder ----------

/// The folder asked for on the command line: `--dir=X`, `--dir X` or a bare
/// folder path (as File Explorer's "Open in Winky" passes it).
fn dir_arg(args: &[String]) -> Option<String> {
    let mut it = args.iter().skip(1);
    while let Some(a) = it.next() {
        if let Some(d) = a.strip_prefix("--dir=") {
            return Some(clean_dir(d));
        }
        if a == "--dir" || a == "-d" {
            return it.next().map(|d| clean_dir(d));
        }
        if !a.starts_with('-') && std::path::Path::new(a).is_dir() {
            return Some(clean_dir(a));
        }
    }
    None
}

/// Explorer gives `C:\"` for a drive root's `"%V"`; a lone quote is dropped.
fn clean_dir(d: &str) -> String {
    d.trim().trim_matches('"').to_string()
}

#[derive(Default)]
struct StartDir(Mutex<Option<String>>);

/// How this copy was started (see elevate.rs): as administrator, with a profile.
struct Launch {
    elevated: bool,
    profile: Option<String>,
}

#[derive(Serialize)]
struct Start {
    dir: String,
    /// A folder was asked for (Explorer's "Open in Winky"), not just home.
    asked: bool,
    /// This window runs as administrator.
    elevated: bool,
    /// The shell to open first (the elevated copy's).
    profile: Option<String>,
    /// The settings of the window that asked for this elevated one.
    settings: Option<String>,
}

/// The settings handed to an elevated copy: it has its own web storage.
fn admin_settings_file(app: &AppHandle) -> Option<std::path::PathBuf> {
    app.path().app_local_data_dir().ok().map(|d| d.join("admin-settings.json"))
}

/// The folder for the first tab: the one asked for, once.
#[tauri::command]
fn take_start_dir(app: AppHandle, start: State<'_, StartDir>, launch: State<'_, Launch>) -> Start {
    let asked = start.0.lock().unwrap().take();
    let settings = if launch.elevated { admin_settings_file(&app).and_then(|f| std::fs::read_to_string(f).ok()) } else { None };
    Start {
        dir: pty::start_dir(asked.as_deref()).to_string_lossy().to_string(),
        asked: asked.is_some(),
        elevated: launch.elevated,
        profile: launch.profile.clone(),
        settings,
    }
}

/// Opens `profile` in `dir` in a new window as administrator (Windows asks).
#[tauri::command]
async fn open_elevated(app: AppHandle, profile: String, dir: Option<String>, settings: String) -> Result<(), String> {
    if elevate::profile_arg(&["".into(), format!("--profile={profile}")]).is_none() {
        return Err("unknown profile".into());
    }
    if let Some(f) = admin_settings_file(&app) {
        let _ = std::fs::create_dir_all(f.parent().unwrap());
        let _ = std::fs::write(f, settings);
    }
    tauri::async_runtime::spawn_blocking(move || elevate::relaunch(&profile, dir.as_deref())).await.map_err(|e| e.to_string())?
}

#[derive(Serialize)]
struct AppInfo {
    version: String,
    os: &'static str,
    /// Windows build number, for xterm.js's ConPTY handling; 0 elsewhere.
    windows_build: u32,
}

#[cfg(windows)]
fn windows_build() -> u32 {
    // "Microsoft Windows [Version 10.0.22631.4317]"
    std::process::Command::new("cmd")
        .args(["/c", "ver"])
        .creation_flags_no_window()
        .output()
        .ok()
        .and_then(|o| {
            let s = String::from_utf8_lossy(&o.stdout).to_string();
            s.split('.').nth(2).and_then(|b| b.trim_matches(|c: char| !c.is_ascii_digit()).parse().ok())
        })
        .unwrap_or(0)
}
#[cfg(not(windows))]
fn windows_build() -> u32 {
    0
}

#[cfg(windows)]
trait NoWindow {
    fn creation_flags_no_window(&mut self) -> &mut Self;
}
#[cfg(windows)]
impl NoWindow for std::process::Command {
    fn creation_flags_no_window(&mut self) -> &mut Self {
        use std::os::windows::process::CommandExt;
        self.creation_flags(0x0800_0000) // CREATE_NO_WINDOW
    }
}

#[tauri::command]
fn app_info(app: AppHandle) -> AppInfo {
    AppInfo { version: app.package_info().version.to_string(), os: std::env::consts::OS, windows_build: windows_build() }
}

// ---------- terminal sessions (see pty.rs) ----------

#[tauri::command]
fn profiles() -> Vec<pty::Profile> {
    pty::profiles()
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn pty_open(app: AppHandle, sessions: State<'_, pty::Sessions>, id: u32, profile: String, launcher: Option<pty::Launcher>, cwd: Option<String>, cols: u16, rows: u16) -> Result<(), String> {
    sessions.open(app, id, &profile, launcher, cwd.as_deref(), cols, rows)
}

#[derive(Serialize)]
struct Assistant {
    id: pty::Launcher,
    installed: bool,
}

/// Claude Code and Codex CLI, and whether each is installed.
#[tauri::command]
async fn assistants() -> Vec<Assistant> {
    tauri::async_runtime::spawn_blocking(|| pty::Launcher::ALL.iter().map(|&id| Assistant { id, installed: id.installed() }).collect())
        .await
        .unwrap_or_default()
}

/// A Windows notification (when an assistant finishes or asks for something).
#[tauri::command]
fn notify(app: AppHandle, title: String, body: String) -> Result<(), String> {
    use tauri_plugin_notification::NotificationExt;
    app.notification().builder().title(title).body(body).show().map_err(|e| e.to_string())
}

#[tauri::command]
fn pty_write(sessions: State<'_, pty::Sessions>, id: u32, data: String) -> Result<(), String> {
    sessions.write(id, &data)
}

#[tauri::command]
fn pty_resize(sessions: State<'_, pty::Sessions>, id: u32, cols: u16, rows: u16) -> Result<(), String> {
    sessions.resize(id, cols, rows)
}

#[tauri::command]
async fn pty_close(sessions: State<'_, pty::Sessions>, id: u32) -> Result<(), String> {
    sessions.close(id);
    Ok(())
}

/// The window's backdrop: Windows 11's Mica, Acrylic (blurred desktop), or
/// none. The window is transparent (tauri.conf.json); the page paints an
/// opaque background unless one of these is on.
#[tauri::command]
fn set_backdrop(window: tauri::WebviewWindow, kind: String) -> Result<(), String> {
    use tauri::window::{Effect, EffectsBuilder};
    let effect = match kind.as_str() {
        "mica" => Some(Effect::Mica),
        "acrylic" => Some(Effect::Acrylic),
        _ => None,
    };
    window.set_effects(effect.map(|e| EffectsBuilder::new().effect(e).build())).map_err(|e| e.to_string())
}

/// The current desktop wallpaper (see wallpaper.rs): which file, then its bytes.
#[tauri::command]
async fn wallpaper_info() -> Result<wallpaper::Info, String> {
    tauri::async_runtime::spawn_blocking(wallpaper::info).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn read_wallpaper() -> Result<tauri::ipc::Response, String> {
    let bytes = tauri::async_runtime::spawn_blocking(wallpaper::read).await.map_err(|e| e.to_string())??;
    Ok(tauri::ipc::Response::new(bytes))
}

// ---------- clipboard ----------
// The system clipboard, read and written natively: the page's own clipboard
// API drops writes that don't follow a click or key (a terminal app's OSC 52).

#[tauri::command]
async fn clipboard_write(text: String) -> Result<(), String> {
    #[cfg(windows)]
    return tauri::async_runtime::spawn_blocking(move || arboard::Clipboard::new().and_then(|mut c| c.set_text(text)).map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?;
    #[cfg(not(windows))]
    {
        let _ = text;
        Err("unsupported".into())
    }
}

#[tauri::command]
async fn clipboard_read() -> Result<String, String> {
    #[cfg(windows)]
    return tauri::async_runtime::spawn_blocking(|| arboard::Clipboard::new().and_then(|mut c| c.get_text()).map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?;
    #[cfg(not(windows))]
    Err("unsupported".into())
}

// ---------- Markdown preview ----------

/// Files the preview may read: Markdown and plain text, and the pictures a
/// Markdown file shows. Nothing else, and nothing larger than 20 MB.
const PREVIEW_EXTS: &[&str] = &["md", "markdown", "mdx", "txt", "png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "ico"];
const PREVIEW_MAX: u64 = 20 << 20;

fn preview_path(path: &str) -> Result<std::path::PathBuf, String> {
    let p = std::path::PathBuf::from(path);
    let ext = p.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()).unwrap_or_default();
    if !p.is_absolute() || !PREVIEW_EXTS.contains(&ext.as_str()) {
        return Err("無法預覽這種檔案".into());
    }
    Ok(p)
}

#[tauri::command]
async fn read_file(path: String) -> Result<tauri::ipc::Response, String> {
    let p = preview_path(&path)?;
    let bytes = tauri::async_runtime::spawn_blocking(move || {
        let len = std::fs::metadata(&p).map_err(|e| e.to_string())?.len();
        if len > PREVIEW_MAX {
            return Err("檔案太大，無法預覽".to_string());
        }
        std::fs::read(&p).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(tauri::ipc::Response::new(bytes))
}

/// When a previewed file last changed (ms), so the preview can follow edits.
#[tauri::command]
fn file_mtime(path: String) -> Option<u64> {
    let p = preview_path(&path).ok()?;
    let t = std::fs::metadata(p).ok()?.modified().ok()?;
    Some(t.duration_since(std::time::UNIX_EPOCH).ok()?.as_millis() as u64)
}

// ---------- file sidebar (see files.rs) ----------

#[tauri::command]
async fn list_dir(path: String, show_hidden: bool) -> Result<Vec<files::Entry>, String> {
    tauri::async_runtime::spawn_blocking(move || files::list(std::path::Path::new(&path), show_hidden))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn places() -> shell::Places {
    tauri::async_runtime::spawn_blocking(shell::places).await.unwrap()
}

/// The icon Windows shows for a file, folder or drive (PNG data URL).
#[tauri::command]
async fn shell_icon(path: String, size: i32) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || shell::icon(&path, size)).await.ok().flatten()
}

#[tauri::command]
fn parent_dir(path: String) -> Option<String> {
    files::parent(&path)
}

#[tauri::command]
async fn fonts() -> Vec<files::Font> {
    tauri::async_runtime::spawn_blocking(files::fonts).await.unwrap_or_default()
}

/// Opens a file or folder with its default app, or a web address in the browser.
#[tauri::command]
fn open_path(path: String) -> Result<(), String> {
    let lower = path.to_ascii_lowercase();
    // A web link, a file or folder, or a shell place such as the Recycle Bin.
    if !(lower.starts_with("http://") || lower.starts_with("https://") || shell::is_shell_place(&path) || std::path::Path::new(&path).exists()) {
        return Err("not found".into());
    }
    #[cfg(windows)]
    let mut cmd = {
        let mut c = std::process::Command::new("explorer.exe");
        c.arg(&path);
        c
    };
    #[cfg(target_os = "macos")]
    let mut cmd = {
        let mut c = std::process::Command::new("open");
        c.arg(&path);
        c
    };
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut cmd = {
        let mut c = std::process::Command::new("xdg-open");
        c.arg(&path);
        c
    };
    cmd.spawn().map(|_| ()).map_err(|e| e.to_string())
}

/// Shows a file selected in File Explorer (its folder elsewhere).
#[tauri::command]
fn reveal(path: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("explorer.exe")
            .raw_arg(format!("/select,\"{}\"", path.replace('"', "")))
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
    #[cfg(not(windows))]
    {
        let dir = std::path::Path::new(&path).parent().map(|p| p.to_string_lossy().to_string()).unwrap_or(path);
        open_path(dir)
    }
}

// ---------- updates ----------

/// The update found by check_update, kept until the user chooses to install it.
#[derive(Default)]
struct PendingUpdate(Mutex<Option<tauri_plugin_updater::Update>>);

#[derive(Serialize)]
struct UpdateInfo {
    version: String,
    current: String,
    notes: Option<String>,
}

#[tauri::command]
async fn check_update(app: AppHandle, pending: State<'_, PendingUpdate>) -> Result<Option<UpdateInfo>, String> {
    let update = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())?;
    let Some(update) = update else { return Ok(None) };
    let info = UpdateInfo { version: update.version.clone(), current: update.current_version.clone(), notes: update.body.clone() };
    *pending.0.lock().unwrap() = Some(update);
    Ok(Some(info))
}

#[tauri::command]
async fn install_update(app: AppHandle, pending: State<'_, PendingUpdate>) -> Result<(), String> {
    let update = pending.0.lock().unwrap().take().ok_or("NO_UPDATE")?;
    let progress = app.clone();
    let mut received = 0u64;
    update
        .download_and_install(
            move |chunk, total| {
                received += chunk as u64;
                let _ = progress.emit("update-progress", (received, total));
            },
            || {},
        )
        .await
        .map_err(|e| e.to_string())?;
    // On Windows the installer usually closes the app itself; restart covers the rest.
    app.restart();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let args: Vec<String> = std::env::args().collect();
    // An administrator window is a copy of its own (see elevate.rs).
    let elevated = elevate::is_elevated();
    let mut builder = tauri::Builder::default();
    if !elevated {
        // Must come first: a second launch opens a tab here and quits.
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
            let dir = dir_arg(&args).unwrap_or(cwd);
            let _ = app.emit("open-dir", dir);
        }));
    }
    builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_notification::init())
        .manage(PendingUpdate::default())
        .manage(pty::Sessions::default())
        .manage(StartDir(Mutex::new(dir_arg(&args))))
        .manage(Launch { elevated, profile: elevate::profile_arg(&args) })
        .setup(move |app| {
            // The window, made here so an administrator copy gets web storage of
            // its own: WebView2 can't share one between elevated and not.
            let config = app.config().app.windows.iter().find(|w| w.label == "main").cloned().ok_or("no main window")?;
            let mut window = tauri::WebviewWindowBuilder::from_config(app.handle(), &config)?;
            if elevated {
                window = window.data_directory(app.path().app_local_data_dir()?.join("EBWebView-admin"));
            }
            let _main = window.build()?;
            #[cfg(windows)]
            memory::watch(&_main);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            take_start_dir, open_elevated, app_info, profiles, assistants, notify, pty_open, pty_write, pty_resize, pty_close,
            set_backdrop, wallpaper_info, read_wallpaper, read_file, file_mtime, clipboard_write, clipboard_read, list_dir, places, shell_icon, parent_dir, fonts, open_path, reveal, check_update, install_update
        ])
        .run(tauri::generate_context!())
        .expect("error while running Winky");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preview_reads_only_markdown_and_pictures() {
        let dir = std::env::temp_dir();
        assert!(preview_path(&dir.join("a.md").to_string_lossy()).is_ok());
        assert!(preview_path(&dir.join("b.PNG").to_string_lossy()).is_ok());
        assert!(preview_path(&dir.join(".env").to_string_lossy()).is_err());
        assert!(preview_path(&dir.join("id_rsa").to_string_lossy()).is_err());
        assert!(preview_path(&dir.join("x.exe").to_string_lossy()).is_err());
        assert!(preview_path("relative/a.md").is_err());
    }

    fn args(a: &[&str]) -> Vec<String> {
        std::iter::once("Winky.exe").chain(a.iter().copied()).map(String::from).collect()
    }

    #[test]
    fn reads_the_start_folder() {
        let tmp = std::env::temp_dir().to_string_lossy().to_string();
        assert_eq!(dir_arg(&args(&["--dir=C:\\Work"])), Some("C:\\Work".into()));
        assert_eq!(dir_arg(&args(&["--dir", "D:\\x"])), Some("D:\\x".into()));
        assert_eq!(dir_arg(&args(&["--dir=C:\\\""])), Some("C:\\".into()));
        assert_eq!(dir_arg(&args(&[&tmp])), Some(tmp.clone()));
        assert_eq!(dir_arg(&args(&["--flag", "not-a-folder-xyz"])), None);
        assert_eq!(dir_arg(&args(&[])), None);
    }
}
