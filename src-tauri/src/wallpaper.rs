//! The desktop wallpaper, for "settings → 外觀 → 目前桌布".
//! Only the current wallpaper file can be read: the page names no path.

use serde::Serialize;
use std::path::PathBuf;

/// Which wallpaper is on now: the page reloads the picture when this changes.
#[derive(Serialize, Debug, PartialEq)]
pub struct Info {
    pub path: String,
    pub modified: u64,
}

/// Larger files are not read (a wallpaper is a few MB).
const MAX_BYTES: u64 = 64 << 20;

#[cfg(windows)]
fn current_path() -> Option<PathBuf> {
    use windows::Win32::UI::WindowsAndMessaging::{SystemParametersInfoW, SPI_GETDESKWALLPAPER, SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS};
    let mut buf = [0u16; 1024];
    let ok = unsafe {
        SystemParametersInfoW(SPI_GETDESKWALLPAPER, buf.len() as u32, Some(buf.as_mut_ptr().cast()), SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0))
    };
    let len = buf.iter().position(|&c| c == 0).unwrap_or(0);
    let set = PathBuf::from(String::from_utf16_lossy(&buf[..len]));
    if ok.is_ok() && len > 0 && set.is_file() {
        return Some(set);
    }
    // A slideshow or Spotlight wallpaper: Windows keeps the picture shown here.
    let transcoded = PathBuf::from(std::env::var_os("APPDATA")?).join(r"Microsoft\Windows\Themes\TranscodedWallpaper");
    transcoded.is_file().then_some(transcoded)
}

#[cfg(not(windows))]
fn current_path() -> Option<PathBuf> {
    None
}

pub fn info() -> Result<Info, String> {
    let path = current_path().ok_or("找不到目前的桌布（純色背景沒有圖片）")?;
    let modified = std::fs::metadata(&path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map_or(0, |d| d.as_secs());
    Ok(Info { path: path.to_string_lossy().into_owned(), modified })
}

pub fn read() -> Result<Vec<u8>, String> {
    let path = current_path().ok_or("找不到目前的桌布（純色背景沒有圖片）")?;
    let len = std::fs::metadata(&path).map_err(|e| e.to_string())?.len();
    if len > MAX_BYTES {
        return Err("桌布檔案太大".into());
    }
    std::fs::read(&path).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    #[cfg(not(windows))]
    #[test]
    fn no_wallpaper_off_windows() {
        assert!(super::info().is_err());
        assert!(super::read().is_err());
    }
}
