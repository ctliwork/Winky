// Windows desktop smoke test: cargo run --example check_memory
#[cfg(windows)]
#[path = "../src/memory.rs"]
mod memory;

#[cfg(not(windows))]
fn main() {}

#[cfg(windows)]
fn main() {
    use std::{sync::mpsc, thread, time::Duration};
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW as LOW,
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL as NORMAL,
    };
    use windows_core::Interface;

    tauri::Builder::default()
        .setup(|app| {
            let window = tauri::WebviewWindowBuilder::new(
                app,
                "main",
                tauri::WebviewUrl::External("about:blank".parse()?),
            )
            .title("Winky memory test")
            .decorations(false)
            .transparent(true)
            .inner_size(420., 240.)
            .data_directory(std::env::temp_dir().join(format!("winky-check-{}", std::process::id())))
            .build()?;
            memory::watch(&window);
            let handle = app.handle().clone();
            thread::spawn(move || {
                for minimized in [false, true, false, true, false] {
                    let action = if minimized { window.minimize() } else { window.unminimize() };
                    if action.is_err() { return handle.exit(1); }
                    thread::sleep(Duration::from_millis(1200));
                    let (send, recv) = mpsc::channel();
                    let _ = window.with_webview(move |view| unsafe {
                        let Ok(core) = view.controller().CoreWebView2() else { return };
                        let Ok(api) = core.cast::<ICoreWebView2_19>() else { return };
                        let mut target = NORMAL;
                        if api.MemoryUsageTargetLevel(&mut target).is_ok() {
                            let _ = send.send(target);
                        }
                    });
                    let actual = recv.recv_timeout(Duration::from_secs(5)).ok();
                    println!("minimized={minimized} target={actual:?}");
                    if window.is_minimized().ok() != Some(minimized)
                        || actual != Some(if minimized { LOW } else { NORMAL })
                    {
                        eprintln!("Unexpected WebView2 memory target");
                        return handle.exit(1);
                    }
                }
                handle.exit(0);
            });
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Unable to start memory test");
}
