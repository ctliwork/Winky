//! Tabs as administrator, as in Windows Terminal: a program that isn't
//! elevated can't host an elevated shell, so Winky starts itself again as
//! administrator (Windows asks first, UAC) in a window of its own.

/// Marks the elevated copy's command line; the profile and folder follow.
pub const FLAG: &str = "--elevated";

/// The command line for the elevated copy: `--elevated --profile=X --dir="Y"`.
pub fn params(profile: &str, dir: Option<&str>) -> String {
    let mut p = format!("{FLAG} --profile={profile}");
    if let Some(d) = dir.filter(|d| !d.is_empty()) {
        // A backslash before the closing quote would escape it: double it.
        let d = if d.ends_with('\\') { format!("{d}\\") } else { d.to_string() };
        p.push_str(&format!(" --dir=\"{d}\""));
    }
    p
}

/// `--profile=X`, if X is a plain profile id.
pub fn profile_arg(args: &[String]) -> Option<String> {
    args.iter()
        .skip(1)
        .find_map(|a| a.strip_prefix("--profile="))
        .filter(|p| !p.is_empty() && p.len() <= 64 && p.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_'))
        .map(str::to_string)
}

/// Whether this process runs as administrator.
#[cfg(windows)]
pub fn is_elevated() -> bool {
    use windows::Win32::Foundation::{CloseHandle, HANDLE};
    use windows::Win32::Security::{GetTokenInformation, TokenElevation, TOKEN_ELEVATION, TOKEN_QUERY};
    use windows::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};
    unsafe {
        let mut token = HANDLE::default();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token).is_err() {
            return false;
        }
        let mut info = TOKEN_ELEVATION::default();
        let mut len = 0u32;
        let ok = GetTokenInformation(token, TokenElevation, Some(&mut info as *mut _ as *mut _), std::mem::size_of::<TOKEN_ELEVATION>() as u32, &mut len).is_ok();
        let _ = CloseHandle(token);
        ok && info.TokenIsElevated != 0
    }
}

#[cfg(not(windows))]
pub fn is_elevated() -> bool {
    false
}

/// Starts Winky again as administrator; Windows shows its UAC prompt.
#[cfg(windows)]
pub fn relaunch(profile: &str, dir: Option<&str>) -> Result<(), String> {
    use windows::core::{HSTRING, PCWSTR};
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let file = HSTRING::from(exe.as_os_str());
    let args = HSTRING::from(params(profile, dir));
    let verb = HSTRING::from("runas");
    let r = unsafe { ShellExecuteW(None, &verb, &file, &args, PCWSTR::null(), SW_SHOWNORMAL) };
    // Above 32 means it started; the user saying no to UAC is ERROR_CANCELLED.
    if r.0 as isize > 32 {
        Ok(())
    } else {
        Err("沒有以系統管理員身分啟動（可能在 UAC 視窗按了「否」）".into())
    }
}

#[cfg(not(windows))]
pub fn relaunch(_profile: &str, _dir: Option<&str>) -> Result<(), String> {
    Err("只有 Windows 能以系統管理員身分開啟".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(a: &[&str]) -> Vec<String> {
        a.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn command_line_for_the_elevated_copy() {
        assert_eq!(params("pwsh", None), "--elevated --profile=pwsh");
        assert_eq!(params("cmd", Some(r"D:\My Projects")), r#"--elevated --profile=cmd --dir="D:\My Projects""#);
        // a drive root keeps its closing quote
        assert_eq!(params("pwsh", Some(r"C:\")), r#"--elevated --profile=pwsh --dir="C:\\""#);
    }

    #[test]
    fn only_plain_profile_ids() {
        assert_eq!(profile_arg(&args(&["winky", "--elevated", "--profile=pwsh"])), Some("pwsh".into()));
        assert_eq!(profile_arg(&args(&["winky", "--profile=a b"])), None);
        assert_eq!(profile_arg(&args(&["winky", "--profile=../x"])), None);
        assert_eq!(profile_arg(&args(&["winky"])), None);
    }
}
