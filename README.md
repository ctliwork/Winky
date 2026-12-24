<p align="center"><img src="docs/logo.png" width="160" alt="Winky"></p>

<p align="center"><img src="docs/preview-browser.png" width="720" alt="介面預覽"></p>

# Winky

原名 Terminal（v0.1.3 以前）。已安裝 Terminal 的電腦更新到 Winky 時，會自動移除舊的 Terminal，設定保留。

**下載安裝：** [Winky_x64-setup.exe](https://github.com/ctliwork/Winky/releases/latest/download/Winky_x64-setup.exe)（Windows 10／11，64 位元）
裝好之後有新版本會自動提示，按「更新並重新啟動」即可。

用 Rust 寫的 Windows 終端機：左側有檔案總覽，右側是分頁與可分割的終端機窗格。
後端是 Rust（Tauri 2），Shell 在 Windows 的虛擬主控台（ConPTY）中執行，畫面用 xterm.js 繪製。

## 功能

- **左側檔案總覽**：跟 Windows 檔案總管（及 Winfinder）的導覽窗格一樣：家目錄、OneDrive、釘選到快速存取的資料夾、本機與各磁碟機；點一下資料夾就地展開（先資料夾、後檔案），圖示用 Windows 本身的圖示。預設跟著目前終端機的資料夾走（PowerShell、命令提示字元打 `cd` 後自動展開到該資料夾並反白）
  - 按兩下資料夾：在終端機 `cd` 過去；按兩下檔案：用預設程式開啟
  - 把檔案或資料夾拖到終端機：貼上路徑（自動加引號；WSL 轉成 `/mnt/c/...`、Git Bash 轉成 `/c/...`）
  - 右鍵：在新分頁開啟、在分割窗格開啟、貼上路徑、拷貝路徑、在檔案總管中顯示
  - 跟隨終端機、顯示隱藏檔、重新整理、拖曳邊線調整寬度、Ctrl+Shift+E 開關
- **指令區塊**（參考 Warp；PowerShell、命令提示字元）：每個指令和它的輸出是一個區塊，左邊細線綠色＝成功、紅色＝失敗；Ctrl+Shift+↑／↓ 在指令間跳；Shift+右鍵可拷貝指令或輸出、重新執行
  - 失敗的指令右側有「交給 Claude 修正」，一鍵把指令、輸出和結束代碼交給 Claude Code
  - 執行超過 10 秒（可調）的指令結束時，若視窗不在前景就發 Windows 通知並在分頁上標示
- **預設啟動資料夾**：設定 → Shell 與啟動，開啟 Winky 與新分頁都從這裡開始（留空＝家目錄；可一鍵填入目前終端機的資料夾）；也可以讓新分頁改在目前終端機的資料夾開啟
- **配置**：把目前的分頁、分割、各窗格的 Shell／資料夾／Claude Code 存成一組，從分頁列 ▾ 選單一鍵開啟；在「設定 → 配置」可為每個窗格設定開啟後執行的指令（例如 `npm run dev`）
- **還原工作階段**：重開 Winky 時恢復上次的分頁、分割與資料夾（不會重新執行指令；設定 → 操作 可關閉）
- **透明／壓克力／雲母／桌布背景**：設定 → 外觀 → 視窗背景效果；「目前桌布」直接用 Windows 的桌布當背景，視窗不透明度可調（終端機、工具列與側欄一起；雲母需 Windows 11）
- **Markdown 預覽**：側欄按兩下 .md 檔，或在終端機裡按住 Ctrl 點 .md 路徑（包含 Claude Code 的連結），就在終端機右邊預覽；檔案改動時自動更新，文件之間的連結可以點、可以返回（設定 → 操作可關閉）
- **彩色 `ls`／`dir`**（PowerShell）：像 Linux 一樣，資料夾藍色、程式綠色、壓縮檔紅色、圖片影片洋紅、音樂青色、捷徑連結青色（PowerShell 7.2 以上用 `$PSStyle.FileInfo`，Windows PowerShell 5.1 用自訂的格式檔）
- **Claude Code／Codex 整合**
  - 一鍵開啟：分頁列的 ✳ 按鈕、Ctrl+Shift+A、檔案總覽右鍵「在此開 Claude Code／Codex」；預設在目前窗格右邊分割（設定 → AI 助理可改成新分頁）。助理結束後窗格留下同一資料夾的 PowerShell
  - 狀態指示：分頁上藍色轉動＝工作中、綠色＝已完成、橘色＝需要你回應；不在畫面上時跳出 Windows 通知並讓工作列按鈕閃爍。也接收 Claude Code／Codex 送出的終端機通知（OSC 9、OSC 777）與響鈴
  - 送內容給 AI：把檔案從左側拖到助理窗格會變成 `@路徑`；檔案總覽右鍵「加入 Claude Code 對話」；在終端機選取錯誤訊息後 Shift+右鍵「交給 Claude Code 修正」（沒有開著的助理時會自動開一個，等它啟動完再貼上）
  - Shift+Enter 換行不送出：Claude Code、Codex 的輸入框，以及 PowerShell（多行指令）
- **分頁**：Ctrl+Shift+T 新分頁、▾ 選單「🛡 以系統管理員身分開啟」或按住 Ctrl 點 Shell／＋（同 Windows Terminal，另開一個系統管理員視窗）、Ctrl+←／→ 切換左右分頁、▾ 選 Shell、拖曳排序、中鍵關閉、右鍵複製分頁；按兩下重新命名（留空＝自動標題）；右鍵「鎖定分頁」後不會被關閉（名稱與鎖定會隨工作階段與配置保存）；沒有 Windows 標題列，分頁直接在視窗最上方（同 Windows Terminal）：拖曳分頁列空白處移動視窗、按兩下最大化
- **分割窗格**：Alt+Shift+＋ 向右、Alt+Shift+－ 向下、Alt+方向鍵切換、拖曳分隔線調整
- **Shell**：自動偵測 PowerShell 7、Windows PowerShell、命令提示字元、WSL、Git Bash
- **搜尋**（Ctrl+Shift+F）：大小寫、全字、規則運算式，標出所有結果
- **拷貝貼上**同 Windows Terminal：選取後 Ctrl+C（或 Ctrl+Shift+C、Ctrl+Insert、右鍵）拷貝；Ctrl+V（或 Ctrl+Shift+V、Shift+Insert、沒有選取時右鍵）貼上；按兩下選字、按三下選整行；Claude Code 等程式在裡面拷貝的文字（OSC 52）也會進剪貼簿
- 網址可直接點開、Unicode 11 寬字元（中文、emoji 對齊）、GPU（WebGL）繪製、捲動緩衝可調
- **字型設定**（Ctrl+,）：從系統已安裝的等寬字型挑選（也可列出全部字型）、自訂字型清單、中文字型、字體大小、行高、字距、字重、粗體字重、介面大小，即時預覽
- 配色：Campbell、Campbell PowerShell、One Half Dark／Light、Solarized Dark／Light、Tango Dark、Dracula、Nord
- Ctrl+＝／－／0 或 Ctrl+滾輪縮放
- 檔案總管右鍵「在 Winky 中開啟」（安裝時加入，解除安裝時移除）；`Winky.exe --dir=D:\Projects`
- 再次啟動時開在已開啟的視窗的新分頁

## 開發

需要 Node 22 和 Rust（stable）。

```bash
npm install
npm run dev      # 開發模式
npm test         # Rust 單元測試
npm run build    # 產生安裝檔：src-tauri/target/release/bundle/nsis/*.exe
```

介面也可以直接用瀏覽器打開 `ui/index.html` 試看（沒有 Rust 後端時會用內建的模擬 Shell 與檔案）。

| 部分 | 位置 |
|---|---|
| 介面（分頁、窗格、檔案總覽、設定、更新提示） | `ui/app.js`、`ui/styles.css`、`ui/index.html` |
| 終端機工作階段（ConPTY、Shell 偵測、目前資料夾回報） | `src-tauri/src/pty.rs` |
| 檔案總覽與字型清單 | `src-tauri/src/files.rs` |
| 導覽窗格的位置（快速存取、OneDrive、磁碟機）與 Windows 圖示 | `src-tauri/src/shell.rs` |
| PowerShell 的彩色 `ls` | `src-tauri/src/ls-colors.ps1` |
| Tauri 指令、單一執行個體、自動更新 | `src-tauri/src/lib.rs` |
| 安裝程式（檔案總管右鍵選單） | `src-tauri/windows/hooks.nsh` |
| 圖示 | `scripts/make-icon.py` → `npx tauri icon`，再用 `--small`／`--ico` 產生工作列用的小尺寸（見檔頭說明） |

## 發布與自動更新

跟 Winfinder 相同的做法：

1. GitHub 的 **Actions → Release → Run workflow**（可填更新說明）
2. 版本自動設為 `0.1.<執行編號>`，先在 Windows 上跑 Rust 測試
3. 打包 NSIS 安裝檔，用更新私鑰簽章，發布成 GitHub Release，附上 `latest.json`
4. 另外上傳固定檔名的 `Winky_x64-setup.exe`（也上傳一份改名前的 `Terminal_x64-setup.exe`，舊連結不會失效），讓上面的下載連結永遠指向最新版

已安裝的 App 啟動後幾秒會讀 `releases/latest/download/latest.json`，有新版就在右下角提示；也可以在「設定 → 關於與更新」手動檢查。下載的更新會用 `tauri.conf.json` 裡的公鑰驗證簽章。

**一次性設定：**

- repo 的 Settings → Secrets and variables → Actions 加上 `TAURI_SIGNING_PRIVATE_KEY`：Winky 專用的更新私鑰（`terminal.key`，用 `npx @tauri-apps/cli signer generate -w terminal.key` 產生，無密碼）。公鑰在 `src-tauri/tauri.conf.json`。私鑰不在 repo 裡，請另外備份；遺失後已安裝的版本就收不到更新
- 自動更新要能匿名下載 Release，所以這個 repo 要是公開的（或把 `tauri.conf.json` 的 `endpoints` 指向公開的位置）

CI（`.github/workflows/ci.yml`）在每次推送時於 Windows 與 Linux 跑測試，並把 Windows 安裝檔存成 artifact 供試裝。
