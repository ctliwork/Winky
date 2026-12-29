//! Terminal sessions: a shell (PowerShell, Command Prompt, WSL, Git Bash…)
//! in a pseudo console (ConPTY on Windows, a pty elsewhere). What it prints
//! goes to the page as `pty-data` events (base64, since a read can end inside
//! a character); the page writes the keys typed back. `pty-exit` says the
//! shell ended.

use base64::Engine;
use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use serde::Serialize;
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};

struct Session {
    writer: Box<dyn Write + Send>,
    master: Box<dyn MasterPty + Send>,
    killer: Box<dyn ChildKiller + Send + Sync>,
}

/// The open sessions, by the id the page gave them.
#[derive(Default, Clone)]
pub struct Sessions(Arc<Mutex<HashMap<u32, Session>>>);

/// A shell the user can open a tab with.
#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Profile {
    pub id: String,
    pub name: String,
    #[serde(skip)]
    program: PathBuf,
    #[serde(skip)]
    args: Vec<String>,
}

impl Profile {
    fn new(id: &str, name: &str, program: impl Into<PathBuf>, args: &[&str]) -> Profile {
        Profile { id: id.into(), name: name.into(), program: program.into(), args: args.iter().map(|a| a.to_string()).collect() }
    }
}

/// An executable on PATH, like `where`.
fn on_path(name: &str) -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path).map(|d| d.join(name)).find(|p| p.is_file())
}

/// The shells installed on this computer, the default first.
pub fn profiles() -> Vec<Profile> {
    let mut list = Vec::new();
    if cfg!(windows) {
        if let Some(p) = on_path("pwsh.exe") {
            list.push(Profile::new("pwsh", "PowerShell 7", p, &["-NoLogo"]));
        }
        list.push(Profile::new("powershell", "Windows PowerShell", "powershell.exe", &["-NoLogo"]));
        list.push(Profile::new("cmd", "命令提示字元", "cmd.exe", &[]));
        if let Some(p) = on_path("wsl.exe") {
            list.push(Profile::new("wsl", "WSL", p, &["--cd", "~"]));
        }
        let git_bash = std::env::var_os("ProgramFiles")
            .map(|d| Path::new(&d).join(r"Git\bin\bash.exe"))
            .filter(|p| p.is_file());
        if let Some(p) = git_bash {
            list.push(Profile::new("gitbash", "Git Bash", p, &["-i", "-l"]));
        }
    } else {
        let sh = std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".into());
        let name = Path::new(&sh).file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| sh.clone());
        list.push(Profile::new("default", &name, &sh, &["-l"]));
        for (id, path) in [("bash", "/bin/bash"), ("zsh", "/bin/zsh"), ("fish", "/usr/bin/fish")] {
            if Path::new(path).is_file() && Path::new(path) != Path::new(&sh) {
                list.push(Profile::new(id, id, path, &["-l"]));
            }
        }
    }
    list
}

/// Run by PowerShell after the user's profile: keeps their prompt, and
/// before it reports the current folder (OSC 9;9, as Windows Terminal reads
/// it), so the file sidebar can follow `cd`.
const PS_CWD_HOOK: &str = r#"$global:__rterm_prompt = $function:prompt
$global:__winky_hid = 0
function global:prompt {
  $ok = $?
  $e = [char]27
  # OSC 133 (as Windows Terminal, VS Code and Warp read it): D;<exit code>
  # when a command has run, A where the prompt starts, B where input starts.
  $done = ''
  $last = Get-History -Count 1
  if ($last -and $last.Id -ne $global:__winky_hid) {
    $global:__winky_hid = $last.Id
    $code = if ($ok) { 0 } elseif ($global:LASTEXITCODE) { $global:LASTEXITCODE } else { 1 }
    $done = "$e]133;D;$code$e\"
  }
  $loc = $executionContext.SessionState.Path.CurrentLocation
  $out = & $global:__rterm_prompt
  $cwd = if ($loc.Provider.Name -eq 'FileSystem') { "$e]9;9;`"$($loc.ProviderPath)`"$e\" } else { '' }
  "$done$e]133;A$e\$cwd" + $out + "$e]133;B$e\"
}"#;

/// Shift+Enter reaches the shell as Alt+Enter (ESC CR: a terminal can't
/// send a shifted Enter), which also means "new line" to Claude Code; so in
/// PowerShell, Alt+Enter adds a line, as Shift+Enter does in a console.
const PS_KEYS: &str = r#"if (Get-Command Set-PSReadLineKeyHandler -ErrorAction Ignore) {
  Set-PSReadLineKeyHandler -Chord 'Alt+Enter' -Function AddLine
}"#;

/// Colors `ls` / `dir` in PowerShell like Linux's ls (see the script).
const PS_LS_COLORS: &str = include_str!("ls-colors.ps1");

/// What every PowerShell pane runs first.
fn ps_startup() -> String {
    format!("{PS_LS_COLORS}\n{PS_KEYS}\n{PS_CWD_HOOK}")
}

/// The same for Command Prompt, through its PROMPT variable ($e is Escape).
/// cmd knows no exit code at its prompt: D comes without one.
const CMD_PROMPT: &str = "$e]133;D$e\\$e]133;A$e\\$e]9;9;$P$e\\$P$G$e]133;B$e\\";

/// The AI coding assistants a pane can start with. Only these fixed
/// commands are ever run: the page names one, never a command line.
#[derive(Clone, Copy, Debug, PartialEq, serde::Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Launcher {
    Claude,
    Codex,
}

impl Launcher {
    pub const ALL: [Launcher; 2] = [Launcher::Claude, Launcher::Codex];
    fn command(self) -> &'static str {
        match self {
            Self::Claude => "claude",
            Self::Codex => "codex",
        }
    }
    /// Whether it is installed (on PATH, as npm, winget or the installers put it).
    pub fn installed(self) -> bool {
        let name = self.command();
        if cfg!(windows) {
            ["exe", "cmd", "ps1", "bat"].iter().any(|ext| on_path(&format!("{name}.{ext}")).is_some())
        } else {
            on_path(name).is_some()
        }
    }
}

/// PowerShell starts the assistant after the user's profile; when it ends
/// (or isn't installed) the pane stays a PowerShell in the same folder. An
/// npm shim (.ps1) is run through its .cmd twin, which execution policy allows.
fn assistant_script(launcher: Launcher) -> String {
    format!(
        r#"
try {{
  $tool = Get-Command '{}' -ErrorAction Stop
  if ($tool.CommandType -eq 'ExternalScript') {{
    $shim = [IO.Path]::ChangeExtension($tool.Source, 'cmd')
    if (Test-Path -LiteralPath $shim -PathType Leaf) {{ $tool = $shim }}
  }}
  & $tool
}} catch {{ Write-Host ('Winky: ' + $_.Exception.Message) -ForegroundColor Red }}"#,
        launcher.command()
    )
}

/// portable-pty rebuilds Windows' PATH from the registry, which can drop
/// entries the app inherited: keep those first, then the registered ones
/// (so a CLI installed after the app started is still found).
fn merge_path(process: &std::ffi::OsStr, registered: &std::ffi::OsStr) -> std::ffi::OsString {
    let mut seen = std::collections::HashSet::new();
    let paths = std::env::split_paths(process)
        .chain(std::env::split_paths(registered))
        .filter(|p| !p.as_os_str().is_empty() && seen.insert(p.to_string_lossy().to_lowercase()));
    std::env::join_paths(paths).unwrap_or_else(|_| process.to_os_string())
}

/// The command for profile `id`, or for an assistant (`launcher`); an
/// unknown id gets the default shell.
fn command(id: &str, cwd: &Path, launcher: Option<Launcher>) -> CommandBuilder {
    if let Some(launcher) = launcher {
        return assistant_command(id, launcher);
    }
    let all = profiles();
    let p = all.iter().find(|p| p.id == id).unwrap_or(&all[0]);
    let mut cmd = CommandBuilder::new(&p.program);
    for a in &p.args {
        // WSL starts in its home unless told the Windows folder.
        if p.id == "wsl" && a == "~" {
            cmd.arg(cwd.as_os_str());
        } else {
            cmd.arg(a);
        }
    }
    match p.id.as_str() {
        "pwsh" | "powershell" => {
            // EncodedCommand passes the script as one argument through
            // Windows command-line quoting, without changing execution policy.
            let utf16: Vec<u8> = ps_startup().encode_utf16().flat_map(u16::to_le_bytes).collect();
            cmd.arg("-NoExit");
            cmd.arg("-EncodedCommand");
            cmd.arg(base64::engine::general_purpose::STANDARD.encode(utf16));
        }
        "cmd" => cmd.env("PROMPT", CMD_PROMPT),
        _ => {}
    }
    term_env(&mut cmd);
    cmd
}

fn term_env(cmd: &mut CommandBuilder) {
    cmd.env("TERM", "xterm-256color");
    cmd.env("COLORTERM", "truecolor");
    cmd.env("TERM_PROGRAM", "Winky");
}

/// An assistant in a shell that stays when it ends: PowerShell on Windows
/// (the profile asked for when it is a PowerShell), the login shell elsewhere.
fn assistant_command(id: &str, launcher: Launcher) -> CommandBuilder {
    let mut cmd;
    if cfg!(windows) {
        let all = profiles();
        let ps = all
            .iter()
            .find(|p| p.id == id && (p.id == "pwsh" || p.id == "powershell"))
            .or_else(|| all.iter().find(|p| p.id == "pwsh" || p.id == "powershell"))
            .expect("Windows PowerShell is always listed");
        cmd = CommandBuilder::new(&ps.program);
        cmd.arg("-NoLogo");
        cmd.arg("-NoExit");
        let script = format!("{}\n{}", ps_startup(), assistant_script(launcher));
        let utf16: Vec<u8> = script.encode_utf16().flat_map(u16::to_le_bytes).collect();
        cmd.arg("-EncodedCommand");
        cmd.arg(base64::engine::general_purpose::STANDARD.encode(utf16));
        if let Some(process) = std::env::var_os("PATH") {
            let merged = merge_path(&process, cmd.get_env("PATH").unwrap_or(std::ffi::OsStr::new("")));
            cmd.env("PATH", merged);
        }
    } else {
        let sh = std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".into());
        cmd = CommandBuilder::new(&sh);
        cmd.arg("-l");
        cmd.arg("-c");
        cmd.arg(format!("{}; exec \"$SHELL\" -l", launcher.command()));
        cmd.env("SHELL", &sh);
    }
    term_env(&mut cmd);
    cmd
}

/// The keys typed, as the pseudo console takes them. On Windows it runs in
/// "win32 input mode" (portable-pty asks for it), where Ctrl+C sent as its
/// control character is typed as text and doesn't interrupt the command
/// running: it goes as the key press (Ctrl down, C down and up) instead.
fn keys(data: &str) -> std::borrow::Cow<'_, str> {
    // ESC [ Vk ; Sc ; Uc ; Kd ; Cs ; Rc _  (C: VK 0x43, scan code 0x2E; left Ctrl pressed)
    const CTRL_C: &str = "\x1b[67;46;3;1;8;1_\x1b[67;46;3;0;8;1_";
    if cfg!(windows) && data.contains('\x03') {
        data.replace('\x03', CTRL_C).into()
    } else {
        data.into()
    }
}

/// A program started in a new process group ignores Ctrl+C, and the shells
/// it starts inherit that, so Ctrl+C wouldn't stop the command running.
fn allow_ctrl_c() {
    #[cfg(windows)]
    unsafe {
        let _ = windows::Win32::System::Console::SetConsoleCtrlHandler(None, false);
    }
}

/// The folder a tab starts in: `dir` when it exists, else the home folder.
pub fn start_dir(dir: Option<&str>) -> PathBuf {
    dir.map(PathBuf::from)
        .filter(|d| d.is_dir())
        .or_else(dirs::home_dir)
        .unwrap_or_else(std::env::temp_dir)
}

#[derive(Clone, Serialize)]
struct Data {
    id: u32,
    data: String,
}

fn size(cols: u16, rows: u16) -> PtySize {
    PtySize { rows: rows.max(2), cols: cols.max(10), pixel_width: 0, pixel_height: 0 }
}

impl Sessions {
    #[allow(clippy::too_many_arguments)]
    pub fn open(&self, app: AppHandle, id: u32, profile: &str, launcher: Option<Launcher>, cwd: Option<&str>, cols: u16, rows: u16) -> Result<(), String> {
        let out = app.clone();
        self.start(
            id,
            profile,
            launcher,
            &start_dir(cwd),
            cols,
            rows,
            move |id, bytes| {
                let data = base64::engine::general_purpose::STANDARD.encode(bytes);
                let _ = out.emit("pty-data", Data { id, data });
            },
            move |id| {
                let _ = app.emit("pty-exit", id);
            },
        )
    }

    /// Starts the shell; `on_data` gets what it prints, `on_exit` is called once it has ended.
    #[allow(clippy::too_many_arguments)]
    fn start(
        &self,
        id: u32,
        profile: &str,
        launcher: Option<Launcher>,
        cwd: &Path,
        cols: u16,
        rows: u16,
        on_data: impl Fn(u32, &[u8]) + Send + 'static,
        on_exit: impl FnOnce(u32) + Send + 'static,
    ) -> Result<(), String> {
        let pair = native_pty_system().openpty(size(cols, rows)).map_err(|e| e.to_string())?;
        let mut cmd = command(profile, cwd, launcher);
        cmd.cwd(cwd);
        allow_ctrl_c();
        let mut child = pair.slave.spawn_command(cmd).map_err(|e| e.to_string())?;
        drop(pair.slave);
        let mut reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;
        let writer = pair.master.take_writer().map_err(|e| e.to_string())?;
        let killer = child.clone_killer();
        self.0.lock().unwrap().insert(id, Session { writer, master: pair.master, killer });
        // What it prints, until the console closes.
        std::thread::spawn(move || {
            let mut buf = [0u8; 16384];
            loop {
                match reader.read(&mut buf) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => on_data(id, &buf[..n]),
                }
            }
            on_exit(id);
        });
        // When the shell ends (`exit`), close its console, which ends the
        // reading above: on Windows the output doesn't end by itself while
        // the pseudo console is open.
        let sessions = self.clone();
        std::thread::spawn(move || {
            let _ = child.wait();
            drop(sessions.take(id));
        });
        Ok(())
    }

    /// Takes a session out of the list; the caller drops it outside the lock
    /// (closing the console waits for it).
    fn take(&self, id: u32) -> Option<Session> {
        self.0.lock().unwrap().remove(&id)
    }

    pub fn write(&self, id: u32, data: &str) -> Result<(), String> {
        let mut map = self.0.lock().unwrap();
        let s = map.get_mut(&id).ok_or("closed")?;
        s.writer.write_all(keys(data).as_bytes()).and_then(|_| s.writer.flush()).map_err(|e| e.to_string())
    }

    pub fn resize(&self, id: u32, cols: u16, rows: u16) -> Result<(), String> {
        let map = self.0.lock().unwrap();
        let s = map.get(&id).ok_or("closed")?;
        s.master.resize(size(cols, rows)).map_err(|e| e.to_string())
    }

    /// Ends the shell (and what it runs); the reader then reports `pty-exit`.
    pub fn close(&self, id: u32) {
        if let Some(mut s) = self.take(id) {
            let _ = s.killer.kill();
        }
    }

    #[cfg(test)]
    pub fn count(&self) -> usize {
        self.0.lock().unwrap().len()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;
    use std::time::{Duration, Instant};

    #[test]
    fn there_is_always_a_default_profile() {
        let all = profiles();
        assert!(!all.is_empty());
        let ids: std::collections::HashSet<_> = all.iter().map(|p| &p.id).collect();
        assert_eq!(ids.len(), all.len(), "profile ids are unique");
    }

    #[test]
    fn assistants_are_fixed_commands() {
        assert!(assistant_script(Launcher::Claude).contains("Get-Command 'claude'"));
        assert!(assistant_script(Launcher::Codex).contains("Get-Command 'codex'"));
        assert!(serde_json::from_str::<Launcher>(r#""codex; rm -rf /""#).is_err());
        assert_eq!(serde_json::from_str::<Launcher>(r#""claude""#).unwrap(), Launcher::Claude);
        let cmd = command("", &std::env::temp_dir(), Some(Launcher::Codex));
        let args: Vec<String> = cmd.get_argv().iter().map(|a| a.to_string_lossy().to_string()).collect();
        if cfg!(windows) {
            assert!(args.iter().any(|a| a == "-EncodedCommand"));
        } else {
            assert_eq!(args.last().unwrap(), "codex; exec \"$SHELL\" -l");
        }
    }

    #[test]
    fn merged_path_keeps_both_once() {
        let sep = if cfg!(windows) { ";" } else { ":" };
        let a = format!("/a{sep}/b");
        let b = format!("/B{sep}/c");
        let merged = merge_path(std::ffi::OsStr::new(&a), std::ffi::OsStr::new(&b));
        let list: Vec<_> = std::env::split_paths(&merged).collect();
        assert_eq!(list, ["/a", "/b", "/c"].map(PathBuf::from));
    }

    /// An assistant that isn't installed leaves a working shell.
    #[cfg(unix)]
    #[test]
    fn missing_assistant_falls_back_to_a_shell() {
        if Launcher::Codex.installed() {
            return; // would start the real one
        }
        let sessions = Sessions::default();
        let (tx, rx) = mpsc::channel::<Vec<u8>>();
        sessions
            .start(3, "", Some(Launcher::Codex), &std::env::temp_dir(), 80, 24, move |_, b| { let _ = tx.send(b.to_vec()); }, |_| {})
            .unwrap();
        let mut out = Vec::new();
        let deadline = Instant::now() + Duration::from_secs(20);
        let mut sent = false;
        while Instant::now() < deadline {
            if let Ok(b) = rx.recv_timeout(Duration::from_millis(200)) {
                out.extend(b);
            }
            if !sent && !out.is_empty() {
                std::thread::sleep(Duration::from_millis(800));
                sessions.write(3, "echo still-a-shell\r").unwrap();
                sent = true;
            }
            if String::from_utf8_lossy(&out).matches("still-a-shell").count() >= 2 {
                break;
            }
        }
        let t = String::from_utf8_lossy(&out);
        assert!(t.matches("still-a-shell").count() >= 2, "{t:?}");
        sessions.close(3);
    }

    #[test]
    fn start_dir_falls_back_to_home() {
        let tmp = std::env::temp_dir();
        assert_eq!(start_dir(Some(&tmp.to_string_lossy())), tmp);
        assert_ne!(start_dir(Some("/no/such/folder/really")), PathBuf::from("/no/such/folder/really"));
        assert!(start_dir(None).is_dir());
    }

    #[test]
    fn ctrl_c_is_a_key_press_on_windows() {
        let k = keys("a\x03b");
        if cfg!(windows) {
            assert!(!k.contains('\x03'));
            assert!(k.contains("\x1b[67;46;3;1;8;1_"));
        } else {
            assert_eq!(k, "a\x03b");
        }
    }

    /// A shell starts in the folder asked, runs what is typed, and the
    /// session ends with `exit`.
    #[test]
    fn runs_a_shell_and_exits() {
        let sessions = Sessions::default();
        let (tx, rx) = mpsc::channel::<Option<Vec<u8>>>();
        let data = tx.clone();
        let dir = std::env::temp_dir();
        sessions
            .start(1, "", None, &dir, 80, 24, move |_, b| { let _ = data.send(Some(b.to_vec())); }, move |_| { let _ = tx.send(None); })
            .unwrap();
        let mut out = Vec::new();
        let (mut answered, mut echoed, mut exited, mut ended) = (false, false, false, false);
        let deadline = Instant::now() + Duration::from_secs(40);
        while Instant::now() < deadline && !ended {
            match rx.recv_timeout(Duration::from_millis(200)) {
                Ok(Some(b)) => out.extend_from_slice(&b),
                Ok(None) => ended = true,
                Err(_) => {}
            }
            let t = String::from_utf8_lossy(&out).to_string();
            // ConPTY asks where the cursor is first and waits; xterm.js answers in the app.
            if !answered && t.contains("\x1b[6n") {
                sessions.write(1, "\x1b[1;1R").unwrap();
                answered = true;
            }
            // Custom PowerShell prompts may contain no ASCII prompt character.
            if !echoed && (t.contains("\x1b]133;B") || t.contains('>') || t.contains('$') || t.contains('#') || t.contains('%')) {
                echoed = true;
                std::thread::sleep(Duration::from_millis(500));
                sessions.write(1, "echo rust-term-ok\r").unwrap();
            }
            if echoed && !exited && t.matches("rust-term-ok").count() >= 2 {
                exited = true;
                sessions.write(1, "exit\r").unwrap();
            }
        }
        let t = String::from_utf8_lossy(&out);
        assert!(exited && ended, "exited {exited} ended {ended}: {t:?}");
        let gone = (0..50).any(|_| { std::thread::sleep(Duration::from_millis(100)); sessions.count() == 0 });
        assert!(gone, "the session is gone");
    }

    /// Closing a tab kills its shell.
    #[test]
    fn close_kills_the_shell() {
        let sessions = Sessions::default();
        let (tx, rx) = mpsc::channel::<()>();
        sessions.start(2, "", None, &std::env::temp_dir(), 80, 24, |_, _| {}, move |_| { let _ = tx.send(()); }).unwrap();
        std::thread::sleep(Duration::from_millis(500));
        sessions.close(2);
        assert!(rx.recv_timeout(Duration::from_secs(15)).is_ok(), "pty-exit after close");
        assert_eq!(sessions.count(), 0);
        assert!(sessions.write(2, "x").is_err());
    }
}
