# Winky

Formerly "Terminal" (up to v0.1.3); the app identifier stays `com.ctliwork.terminal` so settings carry over.

Rust (Tauri 2) terminal for Windows with a file sidebar. Read README.md first.

## Git

- Work directly on `main`: commit and push to `main`. Don't create feature branches or pull requests.
- Releases: run the `release.yml` workflow on `main` (manual dispatch) when asked to release.

## Code

- `src-tauri/src/pty.rs`: shells in ConPTY; PowerShell/cmd report their folder with OSC 9;9 so the sidebar follows `cd`.
- `src-tauri/src/shell.rs`: the sidebar's Explorer-style places (Quick Access pins, OneDrive, drives) and Windows shell icons, ported from Winfinder.
- `src-tauri/src/ls-colors.ps1`: run in every PowerShell pane; Linux-like `ls` colors.
- `ui/app.js`: one file, no build step; xterm.js and addons are vendored in `ui/vendor/xterm` (6.0.0); marked 15 and DOMPurify 3 (Markdown preview) in `ui/vendor/markdown`.
  Opening `ui/index.html` in a browser uses the built-in mock backend (bottom of app.js) for quick UI checks.
- Tests: `cd src-tauri && cargo test` (also runs a real shell in a pty).
- Releases: run `.github/workflows/release.yml` manually; it needs the `TAURI_SIGNING_PRIVATE_KEY` secret.
- UI text is Traditional Chinese (Taiwan).
