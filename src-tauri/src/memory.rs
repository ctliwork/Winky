use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{Manager, WebviewWindow, WindowEvent};
use webview2_com::Microsoft::Web::WebView2::Win32::{
    ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
    COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
};
use windows_core::Interface;

// Keep JS and PTY listeners running. Only request trimming while minimized.
pub fn watch(window: &WebviewWindow) {
    let app = window.app_handle().clone();
    let low = AtomicBool::new(false);
    window.on_window_event(move |event| {
        if !matches!(event, WindowEvent::Resized(_) | WindowEvent::Focused(_)) {
            return;
        }
        let Some(window) = app.get_webview_window("main") else { return };
        let Ok(minimized) = window.is_minimized() else { return };
        if low.swap(minimized, Ordering::Relaxed) == minimized {
            return;
        }
        let target = if minimized {
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
        } else {
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
        };
        // SAFETY: Tauri runs this callback on the owning WebView2 UI thread.
        // Older runtimes may not expose ICoreWebView2_19.
        let _ = window.with_webview(move |view| unsafe {
            if let Ok(core) = view.controller().CoreWebView2() {
                if let Ok(api) = core.cast::<ICoreWebView2_19>() {
                    let _ = api.SetMemoryUsageTargetLevel(target);
                }
            }
        });
    });
}
