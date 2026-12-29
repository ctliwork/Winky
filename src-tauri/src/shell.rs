//! The navigation pane's places, as File Explorer (and Winfinder) lists them:
//! Home, OneDrive, the folders pinned to Quick Access, and This PC with its
//! drives; and the icons Windows shows for files, folders and drives.
//! Ported from Winfinder (places.rs, thumb.rs).

use serde::Serialize;
use std::path::PathBuf;

#[derive(Serialize, Clone, Debug, Default)]
pub struct Place {
    pub label: String,
    /// A folder, or for a shell place (`shell`) its `shell:::{CLSID}` name.
    pub path: String,
    /// home, desktop, doc, download, photo, music, video, folder, cloud, drive
    pub icon: String,
    /// Not a folder (Gallery, Recycle Bin, Network): Explorer opens it.
    pub shell: bool,
}

#[derive(Serialize, Debug)]
pub struct Places {
    pub home: String,
    pub cloud: Vec<Place>,
    /// Explorer's Quick Access pins on Windows; the usual folders elsewhere.
    pub pinned: Vec<Place>,
    pub drives: Vec<Place>,
    /// The name This PC has ("本機" on Windows, the host name elsewhere).
    pub pc: String,
    /// What Explorer calls Home ("常用"); the home folder's name elsewhere.
    pub home_label: String,
    /// Explorer's other top-level places, where Windows has them.
    pub gallery: Option<Place>,
    pub network: Option<Place>,
    /// "Linux" and the WSL distributions under it.
    pub linux: Option<Place>,
    pub distros: Vec<Place>,
}

fn place(label: &str, path: Option<PathBuf>, icon: &str) -> Option<Place> {
    let path = path?;
    path.is_dir().then(|| Place { label: label.into(), path: path.to_string_lossy().into_owned(), icon: icon.into(), shell: false })
}

pub fn places() -> Places {
    let home = dirs::home_dir().unwrap_or_else(|| PathBuf::from("/"));
    let favorites: Vec<Place> = [
        place("桌面", dirs::desktop_dir(), "desktop"),
        place("文件", dirs::document_dir(), "doc"),
        place("下載", dirs::download_dir(), "download"),
        place("圖片", dirs::picture_dir(), "photo"),
        place("音樂", dirs::audio_dir(), "music"),
        place("影片", dirs::video_dir(), "video"),
    ]
    .into_iter()
    .flatten()
    // Unconfigured XDG folders fall back to the home folder: list it once.
    .filter(|p| PathBuf::from(&p.path) != home)
    .fold(Vec::new(), |mut acc: Vec<Place>, p| {
        if !acc.iter().any(|q| q.path == p.path) {
            acc.push(p);
        }
        acc
    });
    #[cfg(windows)]
    let favorites: Vec<Place> = favorites.into_iter().map(|p| Place { label: win::display_name(&p.path).unwrap_or(p.label), ..p }).collect();
    let pinned = quick_access(&favorites).unwrap_or(favorites);
    let home_label = home.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "家目錄".into());
    let mut out = Places {
        home: home.to_string_lossy().into_owned(),
        cloud: cloud(),
        pinned,
        drives: drives(),
        pc: pc_name(),
        home_label,
        gallery: None,
        network: None,
        linux: None,
        distros: Vec::new(),
    };
    #[cfg(windows)]
    {
        let shell_place = |clsid: &str, icon: &str| {
            let path = format!("shell:::{{{clsid}}}");
            win::display_name(&path).map(|label| Place { label, path, icon: icon.into(), shell: true })
        };
        if let Some(name) = win::display_name(&format!("shell:::{{{HOME_CLSID}}}")) {
            out.home_label = name;
        }
        out.gallery = shell_place(GALLERY_CLSID, "gallery");
        out.network = shell_place(NETWORK_CLSID, "network");
        out.distros = win::wsl_distros()
            .into_iter()
            .map(|d| Place { path: format!(r"\\wsl.localhost\{d}"), label: d, icon: "linux".into(), shell: false })
            .collect(); // not checked: touching the share starts the distribution
        if !out.distros.is_empty() {
            out.linux = shell_place(LINUX_CLSID, "linux").map(|p| Place { shell: false, ..p });
        }
    }
    out
}

#[cfg_attr(not(windows), allow(dead_code))]
const HOME_CLSID: &str = "f874310e-b6b7-47dc-bc84-b9e6b38f5903";
#[cfg_attr(not(windows), allow(dead_code))]
const GALLERY_CLSID: &str = "e88865ea-0e1c-4e20-9aa6-edcd0212c87c";
#[cfg_attr(not(windows), allow(dead_code))]
const NETWORK_CLSID: &str = "F02C1A0D-BE21-4350-88B0-7367FC96EF3C";
#[cfg_attr(not(windows), allow(dead_code))]
const LINUX_CLSID: &str = "B2B4A4D1-2754-4140-A2EB-9A76D9D7CDC6";

/// `shell:::{CLSID}`: a shell place Explorer may be asked to open.
pub fn is_shell_place(path: &str) -> bool {
    path.strip_prefix("shell:::{")
        .and_then(|r| r.strip_suffix('}'))
        .is_some_and(|g| g.len() == 36 && g.chars().all(|c| c.is_ascii_hexdigit() || c == '-'))
}

#[cfg(windows)]
fn pc_name() -> String {
    win::display_name("shell:::{20D04FE0-3AEA-1069-A2D8-08002B30309D}").unwrap_or_else(|| "本機".into())
}
#[cfg(not(windows))]
fn pc_name() -> String {
    std::fs::read_to_string("/etc/hostname").map(|s| s.trim().to_string()).ok().filter(|s| !s.is_empty()).unwrap_or_else(|| "電腦".into())
}

#[cfg(windows)]
fn quick_access(known: &[Place]) -> Option<Vec<Place>> {
    let items = win::quick_access()?;
    Some(
        items
            .into_iter()
            .map(|(path, label, shell)| {
                let icon = known.iter().find(|k| k.path.eq_ignore_ascii_case(&path)).map_or("folder", |k| k.icon.as_str());
                Place { label, icon: icon.into(), path, shell }
            })
            .collect(),
    )
}
#[cfg(not(windows))]
fn quick_access(_known: &[Place]) -> Option<Vec<Place>> {
    None
}

#[cfg(windows)]
fn cloud() -> Vec<Place> {
    // The variables the OneDrive client sets; personal and work can coexist.
    let mut out: Vec<Place> = Vec::new();
    for (var, personal) in [("OneDriveConsumer", true), ("OneDriveCommercial", false), ("OneDrive", true)] {
        let Some(dir) = std::env::var_os(var).map(PathBuf::from) else { continue };
        let path = dir.to_string_lossy().into_owned();
        if !dir.is_dir() || out.iter().any(|p| p.path.eq_ignore_ascii_case(&path)) {
            continue;
        }
        let folder = dir.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        // Work folders are already named "OneDrive - <org>".
        let label = if personal && !folder.contains(" - ") { "OneDrive - 個人".to_string() } else { folder };
        out.push(Place { label, path, icon: "cloud".into(), shell: false });
    }
    out
}
#[cfg(not(windows))]
fn cloud() -> Vec<Place> {
    Vec::new()
}

#[cfg(windows)]
fn drives() -> Vec<Place> {
    use windows::core::PCWSTR;
    use windows::Win32::Storage::FileSystem::{GetDriveTypeW, GetLogicalDrives, GetVolumeInformationW};
    const DRIVE_REMOVABLE: u32 = 2;
    const DRIVE_REMOTE: u32 = 4;
    const DRIVE_CDROM: u32 = 5;
    let mask = unsafe { GetLogicalDrives() };
    (0..26u8)
        .filter(|i| mask & (1 << i) != 0)
        .map(|i| {
            let letter = (b'A' + i) as char;
            let root = format!("{letter}:\\");
            let w = win::wide(&root);
            let kind = unsafe { GetDriveTypeW(PCWSTR(w.as_ptr())) };
            // Asking a disconnected network share can block for seconds: don't.
            let mut name = [0u16; 261];
            let label = if kind == DRIVE_REMOTE {
                String::new()
            } else if unsafe { GetVolumeInformationW(PCWSTR(w.as_ptr()), Some(&mut name), None, None, None, None) }.is_ok() {
                String::from_utf16_lossy(&name[..name.iter().position(|&c| c == 0).unwrap_or(0)])
            } else {
                String::new()
            };
            let fallback = match kind {
                DRIVE_REMOTE => "網路磁碟機",
                DRIVE_REMOVABLE => "卸除式磁碟",
                DRIVE_CDROM => "光碟機",
                _ => "本機磁碟",
            };
            let label = if label.is_empty() { fallback.to_string() } else { label };
            Place { label: format!("{label} ({letter}:)"), path: root, icon: "drive".into(), shell: false }
        })
        .collect()
}
#[cfg(not(windows))]
fn drives() -> Vec<Place> {
    vec![Place { label: "/".into(), path: "/".into(), icon: "drive".into(), shell: false }]
}

/// The icon Windows shows for `path` (a file, folder, drive or a shell place
/// such as `shell:::{CLSID}`), as a PNG data URL; None elsewhere.
pub fn icon(path: &str, size: i32) -> Option<String> {
    #[cfg(windows)]
    {
        // "::folder": the usual folder icon, from a plain folder of our own.
        if path == "::folder" {
            let dir = std::env::temp_dir().join("winky-folder-icon");
            let _ = std::fs::create_dir_all(&dir);
            return win::icon(&dir.to_string_lossy(), size.clamp(16, 256));
        }
        win::icon(path, size.clamp(16, 256))
    }
    #[cfg(not(windows))]
    {
        let _ = (path, size);
        None
    }
}

#[cfg_attr(not(windows), allow(dead_code))]
fn encode_png(rgba: &[u8], w: u32, h: u32) -> Option<String> {
    use base64::Engine;
    let mut out = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut out, w, h);
        enc.set_color(png::ColorType::Rgba);
        enc.set_depth(png::BitDepth::Eight);
        let mut writer = enc.write_header().ok()?;
        writer.write_image_data(rgba).ok()?;
    }
    Some(format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(out)))
}

#[cfg(windows)]
mod win {
    use std::ffi::c_void;
    use windows::core::{Interface, PCWSTR};
    use windows::Win32::Foundation::SIZE;
    use windows::Win32::Graphics::Gdi::{
        DeleteObject, GetDC, GetDIBits, GetObjectW, ReleaseDC, BITMAP, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, HGDIOBJ,
    };
    use windows::Win32::System::Com::{CoInitializeEx, CoTaskMemFree, CoUninitialize, COINIT_APARTMENTTHREADED};
    use windows::Win32::UI::Shell::PropertiesSystem::PSGetPropertyKeyFromName;
    use windows::Win32::UI::Shell::{
        BHID_EnumItems, IEnumShellItems, IShellItem, IShellItem2, IShellItemImageFactory, SHCreateItemFromParsingName, SIGDN,
        SIGDN_DESKTOPABSOLUTEPARSING, SIGDN_FILESYSPATH, SIGDN_NORMALDISPLAY, SIIGBF_BIGGERSIZEOK, SIIGBF_ICONONLY,
    };

    pub fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(Some(0)).collect()
    }

    /// COM for this call, undone after (both S_OK and S_FALSE need it).
    struct Com(bool);
    impl Com {
        fn new() -> Com {
            Com(unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) }.is_ok())
        }
    }
    impl Drop for Com {
        fn drop(&mut self) {
            if self.0 {
                unsafe { CoUninitialize() };
            }
        }
    }

    fn item(parsing: &str) -> Option<IShellItem> {
        let w = wide(parsing);
        unsafe { SHCreateItemFromParsingName(PCWSTR(w.as_ptr()), None).ok() }
    }

    fn name(item: &IShellItem, kind: SIGDN) -> Option<String> {
        unsafe {
            let p = item.GetDisplayName(kind).ok()?;
            let s = p.to_string().ok();
            CoTaskMemFree(Some(p.0 as _));
            s
        }
    }

    /// The localized name Explorer shows (e.g. "下載" for Downloads).
    pub fn display_name(path: &str) -> Option<String> {
        let _com = Com::new();
        name(&item(path)?, SIGDN_NORMALDISPLAY).filter(|s| !s.is_empty())
    }

    /// The folders pinned to Quick Access, in Explorer's order; frequent
    /// (unpinned) folders are left out, as in Explorer's navigation pane.
    /// (path, label, shell): a shell place (the Recycle Bin...) comes as
    /// its `shell:::{CLSID}` name.
    pub fn quick_access() -> Option<Vec<(String, String, bool)>> {
        let _com = Com::new();
        unsafe {
            let root = item("shell:::{679f85cb-0220-4080-b29b-5540cc05aab6}")?;
            let list: IEnumShellItems = root.BindToHandler(None, &BHID_EnumItems).ok()?;
            let mut key = Default::default();
            let pinned_key = PSGetPropertyKeyFromName(windows::core::w!("System.Home.IsPinned"), &mut key).ok().map(|_| key);
            let mut out = Vec::new();
            loop {
                let mut got = [None];
                if list.Next(&mut got, None).is_err() {
                    break;
                }
                let Some(it) = got[0].take() else { break };
                if let (Some(key), Ok(it2)) = (pinned_key.as_ref(), it.cast::<IShellItem2>()) {
                    // Older builds lack the property: then everything listed counts.
                    if let Ok(b) = it2.GetBool(key) {
                        if !b.as_bool() {
                            continue;
                        }
                    }
                }
                let Some(label) = name(&it, SIGDN_NORMALDISPLAY) else { continue };
                match name(&it, SIGDN_FILESYSPATH) {
                    Some(path) if std::path::Path::new(&path).is_dir() => out.push((path, label, false)),
                    Some(_) => {} // a pinned file, or gone
                    None => {
                        // A shell place: "::{CLSID}" for the Recycle Bin and the like.
                        let parsing = name(&it, SIGDN_DESKTOPABSOLUTEPARSING).unwrap_or_default();
                        let path = format!("shell:{parsing}");
                        if super::is_shell_place(&path) {
                            out.push((path, label, true));
                        }
                    }
                }
            }
            Some(out)
        }
    }

    /// The WSL distributions, by name, as registered for this user.
    pub fn wsl_distros() -> Vec<String> {
        use windows::Win32::System::Registry::{RegCloseKey, RegEnumKeyExW, RegGetValueW, RegOpenKeyExW, HKEY, HKEY_CURRENT_USER, KEY_READ, RRF_RT_REG_SZ};
        let mut out = Vec::new();
        unsafe {
            let mut key = HKEY::default();
            if RegOpenKeyExW(HKEY_CURRENT_USER, windows::core::w!(r"Software\Microsoft\Windows\CurrentVersion\Lxss"), None, KEY_READ, &mut key).is_err() {
                return out;
            }
            for i in 0..64 {
                let mut sub = [0u16; 128];
                let mut len = sub.len() as u32;
                if RegEnumKeyExW(key, i, Some(windows::core::PWSTR(sub.as_mut_ptr())), &mut len, None, None, None, None).is_err() {
                    break;
                }
                let mut buf = [0u16; 260];
                let mut size = (buf.len() * 2) as u32;
                let ok = RegGetValueW(key, PCWSTR(sub.as_ptr()), windows::core::w!("DistributionName"), RRF_RT_REG_SZ, None, Some(buf.as_mut_ptr() as _), Some(&mut size));
                if ok.is_ok() {
                    let name = String::from_utf16_lossy(&buf[..buf.iter().position(|&c| c == 0).unwrap_or(0)]);
                    if !name.is_empty() && !name.starts_with("docker-desktop") {
                        out.push(name);
                    }
                }
            }
            let _ = RegCloseKey(key);
        }
        out
    }

    /// The icon the shell shows for `path`, as a PNG data URL.
    pub fn icon(path: &str, size: i32) -> Option<String> {
        let _com = Com::new();
        unsafe {
            let w = wide(path);
            let factory: IShellItemImageFactory = SHCreateItemFromParsingName(PCWSTR(w.as_ptr()), None).ok()?;
            let hbmp = factory.GetImage(SIZE { cx: size, cy: size }, SIIGBF_BIGGERSIZEOK | SIIGBF_ICONONLY).ok()?;
            let obj = HGDIOBJ(hbmp.0);
            let mut bm = BITMAP::default();
            let got = GetObjectW(obj, std::mem::size_of::<BITMAP>() as i32, Some(&mut bm as *mut _ as *mut c_void));
            let (bw, bh) = (bm.bmWidth, bm.bmHeight);
            if got == 0 || bw <= 0 || bh <= 0 || bw > 1024 || bh > 1024 {
                let _ = DeleteObject(obj);
                return None;
            }
            let mut info = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: bw,
                    biHeight: -bh, // top-down rows
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB.0,
                    ..Default::default()
                },
                ..Default::default()
            };
            let mut buf = vec![0u8; (bw * bh * 4) as usize];
            let hdc = GetDC(None);
            let lines = GetDIBits(hdc, hbmp, 0, bh as u32, Some(buf.as_mut_ptr() as *mut c_void), &mut info, DIB_RGB_COLORS);
            ReleaseDC(None, hdc);
            let _ = DeleteObject(obj);
            if lines == 0 {
                return None;
            }
            // BGRA to RGBA; an icon drawn without alpha comes back all clear.
            let all_clear = buf.chunks_exact(4).all(|p| p[3] == 0);
            for p in buf.chunks_exact_mut(4) {
                p.swap(0, 2);
                if all_clear {
                    p[3] = 255;
                }
            }
            super::encode_png(&buf, bw as u32, bh as u32)
        }
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn places_have_home_and_drives() {
        let p = super::places();
        assert!(!p.home.is_empty());
        assert!(!p.drives.is_empty());
        assert!(p.pinned.iter().all(|q| if q.shell {
            super::is_shell_place(&q.path)
        } else {
            std::path::Path::new(&q.path).is_dir()
        }));
    }

    #[test]
    fn only_clsid_shell_places_open() {
        assert!(super::is_shell_place("shell:::{645FF040-5081-101B-9F08-00AA002F954E}"));
        assert!(!super::is_shell_place("shell:::{645FF040-5081-101B-9F08-00AA002F954E} & calc"));
        assert!(!super::is_shell_place("shell:startup"));
    }

    #[test]
    fn encodes_png_data_url() {
        let url = super::encode_png(&[255, 0, 0, 255], 1, 1).unwrap();
        assert!(url.starts_with("data:image/png;base64,iVBOR"));
    }

    // Windows CI: the shell gives icons for a folder, an app and This PC.
    #[cfg(windows)]
    #[test]
    fn shell_icons() {
        let ok = |u: Option<String>| u.is_some_and(|t| t.starts_with("data:image/png;base64,"));
        assert!(ok(super::icon(&std::env::temp_dir().to_string_lossy(), 32)));
        let windir = std::env::var("WINDIR").unwrap_or_else(|_| r"C:\Windows".into());
        assert!(ok(super::icon(&format!(r"{windir}\explorer.exe"), 32)));
        assert!(ok(super::icon("shell:::{20D04FE0-3AEA-1069-A2D8-08002B30309D}", 32)));
        assert!(ok(super::icon("C:\\", 32)));
    }
}
