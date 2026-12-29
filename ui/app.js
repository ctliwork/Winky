'use strict';
// The whole window: tabs of terminal panes (split as you like), the file
// sidebar on the left, search, settings and updates. The shells run in Rust
// (src-tauri/src/pty.rs); xterm.js draws them.
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  // ---------- backend ----------
  const T = window.__TAURI__;
  const backend = T ? { invoke: T.core.invoke, listen: T.event.listen } : mockBackend();
  const invoke = (cmd, args) => backend.invoke(cmd, args);
  const listen = (name, cb) => backend.listen(name, cb);
  const appWindow = T?.window?.getCurrentWindow?.();
  let isWin = /Windows/.test(navigator.userAgent);
  let elevated = false; // this window runs as administrator (see "as administrator")
  let info = { version: '', os: isWin ? 'windows' : 'linux', windows_build: 0 };

  // ---------- settings ----------
  const DEFAULTS = {
    fontFamily: 'Cascadia Mono', fontCustom: '', allFonts: false, cjkFont: '', fontSize: 14, lineHeight: 1.2, letterSpacing: 0,
    fontWeight: 'normal', fontWeightBold: 'bold', uiScale: 100,
    scheme: 'campbell', cursorStyle: 'bar', cursorBlink: true, padding: 6, bottomRows: 1, gpu: true,
    profile: '', defaultDir: '', newTabFollow: true, scrollback: 10000, // defaultDir: '' = home
    cmdNotify: true, cmdNotifySec: 10, // tell me when a long command ends
    aiOpenIn: 'split', aiNotify: true, aiFixPrompt: '請幫我找出這個錯誤的原因並修正：',
    rightClick: 'copypaste', confirmClose: true, sidebar: true, follow: true, showHidden: false, autoUpdate: true,
    sideWidth: 240,
    navOpen: ['::pc'], // folders expanded in the navigation pane
    backdrop: 'none', bgOpacity: 75, // what shows through a see-through window: desktop, Mica, Acrylic or the wallpaper (%)
    restoreSession: true, // reopen last time's tabs and splits
    mdPreview: true, mdWidth: 560, // Markdown files open in the preview beside the terminals
    layouts: [], // saved layouts: [{ name, tabs: [...] }] (see layouts below)
  };
  const KEY = 'rterm.settings.v1';
  let settings = { ...DEFAULTS };
  try { Object.assign(settings, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch {}
  if ('copyOnSelect' in settings) { // removed: copying works as in Windows Terminal
    delete settings.copyOnSelect;
    try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch {}
  }
  // Before 0.1.12 the start folder and the new-tab folder were two settings.
  if ('newTabDir' in settings || 'startDir' in settings) {
    const old = settings;
    settings.defaultDir = String(old.startDir || (old.newTabDir === 'custom' ? old.customDir : '') || '').trim();
    settings.newTabFollow = old.newTabDir !== 'home' && old.newTabDir !== 'custom';
    for (const k of ['newTabDir', 'customDir', 'startDir']) delete settings[k];
    try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch {}
  }
  const save = () => localStorage.setItem(KEY, JSON.stringify(settings));
  let zoom = 0; // Ctrl+= / Ctrl+-, for this window only

  // Colour schemes (the usual ones in Windows Terminal and elsewhere).
  const SCHEMES = {
    campbell: { name: 'Campbell', background: '#0C0C0C', foreground: '#CCCCCC', cursor: '#FFFFFF', selectionBackground: '#FFFFFF40',
      black: '#0C0C0C', red: '#C50F1F', green: '#13A10E', yellow: '#C19C00', blue: '#0037DA', magenta: '#881798', cyan: '#3A96DD', white: '#CCCCCC',
      brightBlack: '#767676', brightRed: '#E74856', brightGreen: '#16C60C', brightYellow: '#F9F1A5', brightBlue: '#3B78FF', brightMagenta: '#B4009E', brightCyan: '#61D6D6', brightWhite: '#F2F2F2' },
    campbellPs: { name: 'Campbell PowerShell', background: '#012456', foreground: '#CCCCCC', cursor: '#FFFFFF', selectionBackground: '#FFFFFF40',
      black: '#0C0C0C', red: '#C50F1F', green: '#13A10E', yellow: '#C19C00', blue: '#0037DA', magenta: '#881798', cyan: '#3A96DD', white: '#CCCCCC',
      brightBlack: '#767676', brightRed: '#E74856', brightGreen: '#16C60C', brightYellow: '#F9F1A5', brightBlue: '#3B78FF', brightMagenta: '#B4009E', brightCyan: '#61D6D6', brightWhite: '#F2F2F2' },
    oneHalfDark: { name: 'One Half Dark', background: '#282C34', foreground: '#DCDFE4', cursor: '#A3B3CC', selectionBackground: '#FFFFFF33',
      black: '#282C34', red: '#E06C75', green: '#98C379', yellow: '#E5C07B', blue: '#61AFEF', magenta: '#C678DD', cyan: '#56B6C2', white: '#DCDFE4',
      brightBlack: '#5A6374', brightRed: '#E06C75', brightGreen: '#98C379', brightYellow: '#E5C07B', brightBlue: '#61AFEF', brightMagenta: '#C678DD', brightCyan: '#56B6C2', brightWhite: '#DCDFE4' },
    oneHalfLight: { name: 'One Half Light', light: true, background: '#FAFAFA', foreground: '#383A42', cursor: '#4F525D', selectionBackground: '#00000026',
      black: '#383A42', red: '#E45649', green: '#50A14F', yellow: '#C18301', blue: '#0184BC', magenta: '#A626A4', cyan: '#0997B3', white: '#A0A1A7',
      brightBlack: '#4F525D', brightRed: '#DF6C75', brightGreen: '#98C379', brightYellow: '#B8862F', brightBlue: '#61AFEF', brightMagenta: '#C577DD', brightCyan: '#56B5C1', brightWhite: '#7A7C82' },
    solarizedDark: { name: 'Solarized Dark', background: '#002B36', foreground: '#839496', cursor: '#93A1A1', selectionBackground: '#FFFFFF26',
      black: '#002B36', red: '#DC322F', green: '#859900', yellow: '#B58900', blue: '#268BD2', magenta: '#D33682', cyan: '#2AA198', white: '#EEE8D5',
      brightBlack: '#073642', brightRed: '#CB4B16', brightGreen: '#586E75', brightYellow: '#657B83', brightBlue: '#839496', brightMagenta: '#6C71C4', brightCyan: '#93A1A1', brightWhite: '#FDF6E3' },
    solarizedLight: { name: 'Solarized Light', light: true, background: '#FDF6E3', foreground: '#657B83', cursor: '#586E75', selectionBackground: '#00000020',
      black: '#002B36', red: '#DC322F', green: '#859900', yellow: '#B58900', blue: '#268BD2', magenta: '#D33682', cyan: '#2AA198', white: '#EEE8D5',
      brightBlack: '#073642', brightRed: '#CB4B16', brightGreen: '#586E75', brightYellow: '#657B83', brightBlue: '#839496', brightMagenta: '#6C71C4', brightCyan: '#93A1A1', brightWhite: '#FDF6E3' },
    tangoDark: { name: 'Tango Dark', background: '#000000', foreground: '#D3D7CF', cursor: '#FFFFFF', selectionBackground: '#FFFFFF40',
      black: '#000000', red: '#CC0000', green: '#4E9A06', yellow: '#C4A000', blue: '#3465A4', magenta: '#75507B', cyan: '#06989A', white: '#D3D7CF',
      brightBlack: '#555753', brightRed: '#EF2929', brightGreen: '#8AE234', brightYellow: '#FCE94F', brightBlue: '#729FCF', brightMagenta: '#AD7FA8', brightCyan: '#34E2E2', brightWhite: '#EEEEEC' },
    dracula: { name: 'Dracula', background: '#282A36', foreground: '#F8F8F2', cursor: '#F8F8F2', selectionBackground: '#44475A',
      black: '#21222C', red: '#FF5555', green: '#50FA7B', yellow: '#F1FA8C', blue: '#BD93F9', magenta: '#FF79C6', cyan: '#8BE9FD', white: '#F8F8F2',
      brightBlack: '#6272A4', brightRed: '#FF6E6E', brightGreen: '#69FF94', brightYellow: '#FFFFA5', brightBlue: '#D6ACFF', brightMagenta: '#FF92DF', brightCyan: '#A4FFFF', brightWhite: '#FFFFFF' },
    nord: { name: 'Nord', background: '#2E3440', foreground: '#D8DEE9', cursor: '#D8DEE9', selectionBackground: '#434C5E',
      black: '#3B4252', red: '#BF616A', green: '#A3BE8C', yellow: '#EBCB8B', blue: '#81A1C1', magenta: '#B48EAD', cyan: '#88C0D0', white: '#E5E9F0',
      brightBlack: '#4C566A', brightRed: '#BF616A', brightGreen: '#A3BE8C', brightYellow: '#EBCB8B', brightBlue: '#81A1C1', brightMagenta: '#B48EAD', brightCyan: '#8FBCBB', brightWhite: '#ECEFF4' },
  };
  const scheme = () => SCHEMES[settings.scheme] || SCHEMES.campbell;
  // With a see-through window (the desktop, Mica, Acrylic or the wallpaper
  // behind), the pane paints the scheme's background with some alpha and the
  // terminal draws none of its own.
  const BACKDROPS = ['clear', 'mica', 'acrylic', 'wallpaper'];
  const glass = () => BACKDROPS.includes(settings.backdrop);
  const xtTheme = () => { const { name, light, ...t } = scheme(); return glass() ? { ...t, background: '#00000000' } : t; };
  function withAlpha(hex, a) {
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex || '');
    return m ? `rgba(${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}, ${a})` : hex;
  }

  function fontStack() {
    const q = (n) => (/^[\w-]+$/.test(n) && !/^(monospace|serif|sans-serif)$/.test(n) ? n : JSON.stringify(n));
    const custom = settings.fontCustom.split(',').map((s) => s.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
    const names = [...custom, settings.fontFamily, 'Cascadia Mono', 'Consolas', 'DejaVu Sans Mono', 'Liberation Mono'];
    if (settings.cjkFont) names.push(settings.cjkFont);
    names.push('Microsoft JhengHei', 'Noto Sans Mono CJK TC', 'Noto Sans CJK TC');
    return [...new Set(names.filter(Boolean))].map(q).join(', ') + ', monospace';
  }
  function termOptions() {
    return {
      fontFamily: fontStack(),
      fontSize: Math.max(6, Math.min(72, Number(settings.fontSize) + zoom)),
      lineHeight: Number(settings.lineHeight) || 1.2,
      letterSpacing: Number(settings.letterSpacing) || 0,
      fontWeight: settings.fontWeight,
      fontWeightBold: settings.fontWeightBold,
      cursorStyle: settings.cursorStyle,
      cursorBlink: !!settings.cursorBlink,
      cursorInactiveStyle: 'outline',
      scrollback: Math.max(500, Math.min(200000, Number(settings.scrollback) || 10000)),
      theme: xtTheme(),
      allowTransparency: glass(),
      drawBoldTextInBrightColors: true,
      minimumContrastRatio: 1,
      rightClickSelectsWord: false,
      // What a double click stops at: Windows Terminal's word delimiters.
      wordSeparator: ' /\\()"\'-.,:;<>~!@#$%^&*|+=[]{}?\u2502',
    };
  }

  // The space around the text, with empty rows kept below the last line so
  // a prompt or input box (Claude Code, Codex) doesn't sit on the bottom edge.
  function hostPadding() {
    const o = termOptions();
    const p = Number(settings.padding) || 0;
    const rows = Math.max(0, Math.min(5, Number(settings.bottomRows) || 0));
    return `${p}px ${p}px ${p + Math.ceil(o.fontSize * o.lineHeight) * rows}px ${p}px`;
  }

  // ---------- profiles and paths ----------
  let profiles = [];
  const profileOf = (id) => profiles.find((p) => p.id === id) || profiles[0] || { id: '', name: 'Shell' };
  const defaultProfile = () => profileOf(settings.profile).id;
  function shellKind(id) {
    return { pwsh: 'ps', powershell: 'ps', cmd: 'cmd', wsl: 'wsl', gitbash: 'gitbash' }[id] || (isWin ? 'ps' : 'posix');
  }
  const sep = () => (isWin ? '\\' : '/');
  function baseName(p) {
    if (!p) return '';
    const t = p.replace(/[\\/]+$/, '');
    return t.split(/[\\/]/).pop() || p;
  }
  function winToUnix(p, prefix) {
    const m = /^([A-Za-z]):[\\/]?(.*)$/.exec(p);
    if (!m) return p.replace(/\\/g, '/');
    return `${prefix}${m[1].toLowerCase()}/${m[2].replace(/\\/g, '/')}`.replace(/\/$/, '') || '/';
  }
  // A path as text the pane's shell reads as one argument.
  function quotePath(p, kind) {
    if (kind === 'wsl') p = winToUnix(p, '/mnt/');
    if (kind === 'gitbash') p = winToUnix(p, '/');
    const plain = /^[\w.:\\/~+@%-]+$/.test(p);
    if (kind === 'ps') return plain ? p : `'${p.replace(/'/g, "''")}'`;
    if (kind === 'cmd') return plain ? p : `"${p.replace(/"/g, '')}"`;
    return plain ? p : `'${p.replace(/'/g, "'\\''")}'`;
  }
  function cdCommand(p, kind) {
    const q = quotePath(p, kind);
    if (kind === 'ps') return `Set-Location -LiteralPath ${q}`;
    if (kind === 'cmd') return `cd /d ${q}`;
    return `cd ${q}`;
  }

  // ---------- tabs and panes ----------
  const tabsEl = $('#tabs');
  const panesEl = $('#panes');
  const tabs = [];
  const panes = new Map(); // pty id -> pane
  let active = null; // the tab shown
  let seq = 0;
  if (!T) window.__debug = { panes, tabs }; // for UI tests in a browser

  function decode(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  // The default startup folder (settings → Shell 與啟動); null: home.
  const defaultDir = () => String(settings.defaultDir || '').trim().replace(/^"|"$/g, '') || null;
  function newTabDir() {
    if (!settings.newTabFollow) return defaultDir();
    return focusPane()?.cwd || side.root || null;
  }

  function newTab(opts = {}) {
    const tab = { id: ++seq, root: h('div', 'tabroot'), focus: null, title: '' };
    panesEl.appendChild(tab.root);
    tabs.push(tab);
    const pane = createPane(tab, { profile: opts.profile || defaultProfile(), launcher: opts.launcher, cwd: opts.cwd === undefined ? newTabDir() : opts.cwd });
    if (opts.queue) pane.queue = opts.queue;
    tab.root.appendChild(pane.el);
    showTab(tab);
    startPane(pane);
    return tab;
  }

  function createPane(tab, { profile, launcher, cwd }) {
    const id = ++seq;
    const el = h('div', 'pane');
    const host = h('div', 'xt-host');
    el.appendChild(host);
    const pane = { id, tab, el, host, profile, launcher: launcher || null, cwd: cwd || '', title: '', alive: false, started: 0, ai: 'idle', lastInput: 0, lastResize: 0 };
    el.style.flex = '1 1 0';
    el.addEventListener('mousedown', () => setFocus(pane), true);
    panes.set(id, pane);
    return pane;
  }

  function startPane(pane) {
    const xt = new window.Terminal({
      ...termOptions(),
      allowProposedApi: true,
      ...(isWin ? { windowsPty: { backend: 'conpty', buildNumber: info.windows_build || 19045 } } : {}),
    });
    pane.xt = xt;
    pane.fit = new window.FitAddon.FitAddon();
    pane.search = new window.SearchAddon.SearchAddon();
    xt.loadAddon(pane.fit);
    xt.loadAddon(pane.search);
    xt.loadAddon(new window.WebLinksAddon.WebLinksAddon((ev, uri) => { ev.preventDefault?.(); invoke('open_path', { path: uri }).catch(() => {}); }));
    xt.options.linkHandler = { activate: (ev, uri) => openTermLink(ev, uri, pane), allowNonHttpProtocols: true };
    xt.registerLinkProvider(mdLinkProvider(pane));
    try { xt.loadAddon(new window.Unicode11Addon.Unicode11Addon()); xt.unicode.activeVersion = '11'; } catch {}
    pane.host.style.padding = hostPadding();
    xt.open(pane.host);
    setGpu(pane, settings.gpu);
    pane.search.onDidChangeResults?.(({ resultIndex, resultCount }) => {
      if (focusPane() === pane) $('#search-count').textContent = resultCount ? `${resultIndex + 1}/${resultCount}` : '無結果';
    });
    // The folder the shell is in: OSC 9;9 (PowerShell, cmd, as Windows Terminal) and OSC 7 (fish, zsh, vte).
    xt.parser.registerOscHandler(9, (d) => {
      if (d.startsWith('9;')) setCwd(pane, d.slice(2).replace(/^"|"$/g, ''));
      // OSC 9;<text> (iTerm2 style), as Claude Code and Codex send to notify.
      else if (!/^\d+;/.test(d)) attention(pane, d);
      return true;
    });
    // OSC 777;notify;<title>;<body> (rxvt / Ghostty style).
    xt.parser.registerOscHandler(777, (d) => {
      const [kind, title, ...body] = d.split(';');
      if (kind === 'notify') attention(pane, [title, body.join(';')].filter(Boolean).join('：'));
      return true;
    });
    xt.onBell(() => { if (!paneSeen(pane)) attention(pane, '終端機響鈴'); });
    // Command blocks: the shell marks its prompt and each command's end (see blocks below).
    xt.parser.registerOscHandler(133, (d) => { shellMark(pane, d); return true; });
    // OSC 52: an app copies to the clipboard (Claude Code, vim, tmux, ssh do,
    // e.g. after selecting with the mouse). Writing only: reading it ("?") is
    // refused, as Windows Terminal does.
    xt.parser.registerOscHandler(52, (d) => {
      const data = d.slice(d.indexOf(';') + 1);
      if (!data || data === '?') return true;
      try {
        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
        copyText(new TextDecoder().decode(bytes));
      } catch {}
      return true;
    });
    xt.parser.registerOscHandler(7, (d) => {
      try {
        const u = new URL(d);
        let p = decodeURIComponent(u.pathname);
        if (/^\/[A-Za-z]:/.test(p)) p = p.slice(1).replace(/\//g, '\\');
        setCwd(pane, p);
      } catch {}
      return true;
    });
    xt.onTitleChange((t) => { pane.title = t || ''; renderTabs(); });
    xt.onData((d) => {
      if (!pane.alive) return;
      // Focus reports aren't typing.
      if (d !== '\x1b[I' && d !== '\x1b[O') { pane.lastInput = Date.now(); pane.inputSinceIdle = true; }
      if (d.includes('\r')) commandEntered(pane);
      invoke('pty_write', { id: pane.id, data: d }).catch(() => {});
    });
    xt.onBinary((d) => pane.alive && invoke('pty_write', { id: pane.id, data: d }).catch(() => {}));
    // Sizes from before the shell has started are sent once it has (see pty_open below).
    xt.onResize(({ cols, rows }) => { pane.lastResize = Date.now(); if (pane.alive && !pane.opening) invoke('pty_resize', { id: pane.id, cols, rows }).catch(() => {}); });
    // "Copy on select" copies what the mouse selected once the button is up
    // (see attachMouse): not every step of a drag, nor a search match.
    xt.textarea?.addEventListener('focus', () => setFocus(pane));
    attachMouse(pane);
    pane.resizeObserver = new ResizeObserver(() => fitPane(pane));
    pane.resizeObserver.observe(pane.host);
    // Fit now, so the shell starts at the pane's size rather than 80×24.
    if (pane.host.clientWidth && pane.host.clientHeight) try { pane.fit.fit(); } catch {}
    fitPane(pane);
    pane.alive = true;
    pane.started = Date.now();
    openShell(pane);
    setFocus(pane);
    if (pane.tab === active) focusTerm(pane);
  }

  function openShell(pane) {
    const xt = pane.xt;
    pane.opening = true;
    const opened = { cols: xt.cols, rows: xt.rows };
    invoke('pty_open', { id: pane.id, profile: pane.profile, launcher: pane.launcher, cwd: pane.cwd || null, ...opened })
      .then(() => {
        pane.opening = false;
        // A close may have arrived before Rust installed the new session.
        if (!panes.has(pane.id)) {
          invoke('pty_close', { id: pane.id }).catch(() => {});
          return;
        }
        if (pane.startCmd) setTimeout(() => runStartCmd(pane), 5000); // a shell that marks no prompt
        // The pane may have changed size while the shell started (a resize
        // sent then would have been lost): a TUI such as Claude Code would
        // otherwise keep drawing at the old width.
        if (pane.alive && (xt.cols !== opened.cols || xt.rows !== opened.rows)) invoke('pty_resize', { id: pane.id, cols: xt.cols, rows: xt.rows }).catch(() => {});
      })
      .catch((err) => {
        if (!panes.has(pane.id)) return;
        pane.opening = false;
        pane.alive = false;
        xt.write(`\r\n\x1b[31m無法啟動 Shell：${err}\x1b[0m\r\n`);
        showEnded(pane);
      });
  }

  // ---------- command blocks ----------
  // As in Warp: each command and its output make a block. The shell marks
  // them with OSC 133 (pty.rs): A where its prompt starts, B where typing
  // starts, D;<exit code> once the command has ended. A block gets a bar in
  // the margin (green, or red when it failed), and a failed one a button to
  // hand it to Claude Code. Ctrl+Shift+↑/↓ go from command to command.
  const MAX_BLOCKS = 500;
  function shellMark(pane, d) {
    if (pane.launcher) return; // an assistant's own screen
    const xt = pane.xt;
    const buf = xt.buffer.active;
    if (buf.type !== 'normal') return;
    const [kind, arg] = d.split(';');
    const cur = pane.block;
    if (kind === 'D' && cur?.ran && !cur.done) finishBlock(pane, cur, arg === undefined || arg === '' ? null : Number(arg));
    else if (kind === 'A') {
      if (cur?.ran && !cur.done) finishBlock(pane, cur, null); // cmd, or a shell without D
      pane.block = { prompt: xt.registerMarker(0), input: null, x: 0, ran: false, done: false };
    } else if (kind === 'B' && cur && !cur.ran) {
      cur.input = xt.registerMarker(0);
      cur.x = buf.cursorX;
      if (pane.startCmd) runStartCmd(pane); // the first prompt: the shell is ready
    }
  }
  // Text from (line, x) to the line `last`, wrapped rows joined.
  function bufferText(xt, from, x, last) {
    const buf = xt.buffer.active;
    let out = '';
    for (let i = from; i <= last; i++) {
      const line = buf.getLine(i);
      if (!line) break;
      if (i > from && !line.isWrapped) out += '\n';
      out += line.translateToString(true, i === from ? x : 0);
    }
    return out;
  }
  function commandEntered(pane) {
    const b = pane.block;
    if (!b || b.ran || !b.input || b.input.isDisposed) return;
    const buf = pane.xt.buffer.active;
    if (buf.type !== 'normal') return;
    const end = buf.baseY + buf.cursorY;
    const cmd = bufferText(pane.xt, b.input.line, b.x, end).replace(/\s+$/, '');
    if (!cmd.trim()) return; // an empty line runs nothing
    Object.assign(b, { ran: true, cmd, t0: Date.now(), cmdEnd: pane.xt.registerMarker(0) });
  }
  function finishBlock(pane, b, code) {
    const xt = pane.xt;
    const buf = xt.buffer.active;
    b.done = true;
    b.code = code;
    b.ms = Date.now() - b.t0;
    // The output ends on the line before the new prompt (or on it, when the last line had no newline).
    b.end = xt.registerMarker(buf.cursorX > 0 ? 0 : -1);
    (pane.blocks ||= []).push(b);
    if (pane.blocks.length > MAX_BLOCKS) pane.blocks.shift();
    decorateBlock(pane, b);
    const failed = code !== null && code !== 0;
    if (settings.cmdNotify && b.ms >= (Number(settings.cmdNotifySec) || 10) * 1000 && !(paneSeen(pane) && pane === focusPane())) {
      attention(pane, `${failed ? `失敗（結束代碼 ${code}）` : '完成'}：${b.cmd.split('\n')[0].slice(0, 80)}（${fmtDuration(b.ms)}）`, failed ? 'attention' : 'done', true);
    }
  }
  function fmtDuration(ms) {
    const s = Math.round(ms / 1000);
    return s < 60 ? `${s} 秒` : s < 3600 ? `${Math.floor(s / 60)} 分 ${s % 60} 秒` : `${Math.floor(s / 3600)} 小時 ${Math.floor((s % 3600) / 60)} 分`;
  }
  function blockOutput(pane, b, maxLines = 300) {
    const from = b.cmdEnd.line + 1;
    const last = b.end.line;
    if (b.cmdEnd.isDisposed || b.end.isDisposed || last < from) return '';
    return bufferText(pane.xt, Math.max(from, last - maxLines + 1), 0, last).replace(/\s+$/, '');
  }
  function decorateBlock(pane, b) {
    const xt = pane.xt;
    if (!b.input || b.input.isDisposed || b.end.isDisposed) return;
    const failed = b.code !== null && b.code !== 0;
    const lines = Math.max(1, b.end.line - b.input.line + 1);
    const bar = xt.registerDecoration({ marker: b.input, x: 0, width: 1, height: lines, layer: 'top' });
    bar?.onRender((el) => {
      el.classList.add('cmd-bar', failed ? 'fail' : b.code === 0 ? 'ok' : 'unknown');
      el.style.width = '3px';
      el.style.left = `-${Math.max(4, Number(settings.padding) || 0) - 1}px`;
      el.title = `${b.cmd.split('\n')[0]}\n${failed ? `結束代碼 ${b.code}` : b.code === 0 ? '成功' : ''}（${fmtDuration(b.ms)}）`;
    });
    if (!failed || !assistants.length) return;
    const w = 15;
    const fix = xt.registerDecoration({ marker: b.input, x: Math.max(0, xt.cols - w), width: w, height: 1, layer: 'top' });
    fix?.onRender((el) => {
      if (el.dataset.ready) return;
      el.dataset.ready = '1';
      el.classList.add('cmd-fix');
      el.textContent = `${AI.claude.icon} 交給 Claude 修正`;
      el.title = '把這個指令和它的輸出交給 Claude Code';
      el.addEventListener('mousedown', (ev) => { ev.preventDefault(); ev.stopPropagation(); fixBlock(pane, b); });
    });
  }
  function fixBlock(pane, b, launcher = 'claude') {
    const out = blockOutput(pane, b);
    const code = b.code !== null ? `（結束代碼 ${b.code}）` : '';
    askToFix(`> ${b.cmd}\n${out}\n${code}`, launcher, pane);
  }
  // The block under a point of the terminal (for its menu).
  function blockAt(pane, clientY) {
    const screen = pane.host.querySelector('.xterm-screen');
    if (!screen || !pane.blocks?.length) return null;
    const r = screen.getBoundingClientRect();
    const row = Math.floor((clientY - r.top) / (r.height / pane.xt.rows)) + pane.xt.buffer.active.viewportY;
    return pane.blocks.findLast((b) => !b.input.isDisposed && b.input.line <= row && row <= b.end.line) || null;
  }
  function jumpBlock(pane, dir) {
    const list = (pane?.blocks || []).filter((b) => !b.input.isDisposed);
    if (!list.length) return;
    const top = pane.xt.buffer.active.viewportY;
    const target = dir < 0 ? list.findLast((b) => b.input.line < top) : list.find((b) => b.input.line > top);
    if (target) pane.xt.scrollToLine(target.input.line);
    else if (dir > 0) pane.xt.scrollToBottom();
  }

  function setGpu(pane, on, defer = true) {
    clearTimeout(pane.gpuTimer);
    if (!pane.xt) return; // New tabs are shown before startPane.
    on = on && pane.tab === active;
    if (on && !pane.webgl && window.WebglAddon) {
      // Keep xterm's DOM renderer during rapid tab switches and layout restore.
      if (defer) {
        pane.gpuTimer = setTimeout(() => setGpu(pane, settings.gpu, false), 180);
        return;
      }
      try {
        const gl = new window.WebglAddon.WebglAddon();
        gl.onContextLoss(() => { if (pane.webgl === gl) setGpu(pane, false); });
        pane.xt.loadAddon(gl);
        pane.webgl = gl;
      } catch { pane.webgl = null; }
    } else if (!on && pane.webgl) {
      const gl = pane.webgl;
      pane.webgl = null;
      // The addon removes its canvas but does not explicitly release its context.
      const contexts = [...pane.host.querySelectorAll('.xterm-screen > canvas')]
        .map(canvas => canvas.getContext('webgl2')).filter(Boolean);
      gl.dispose();
      for (const ctx of contexts) ctx.getExtension('WEBGL_lose_context')?.loseContext();
    }
  }

  let fitQueued = new Set();
  function fitPane(pane) {
    fitQueued.add(pane);
    if (fitQueued.size > 1) return;
    requestAnimationFrame(() => {
      const list = [...fitQueued];
      fitQueued = new Set();
      for (const p of list) {
        if (!p.xt || !p.host.isConnected || !p.host.clientWidth || !p.host.clientHeight) continue;
        try { p.fit.fit(); } catch {}
      }
    });
  }

  function setCwd(pane, p) {
    if (!p || pane.cwd === p) return;
    pane.cwd = p;
    renderTabs();
    if (focusPane() === pane && settings.follow) side.setRoot(p);
  }

  function focusPane() { return active?.focus || null; }

  function setFocus(pane) {
    if (!pane) return;
    if (pane.ai === 'attention' || pane.ai === 'done') setAi(pane, 'idle');
    const changed = pane.tab.focus !== pane;
    pane.tab.focus = pane;
    $$('.pane', pane.tab.root).forEach((e) => e.classList.toggle('focus', e === pane.el));
    if (changed) {
      renderTabs();
      if (pane.tab === active && settings.follow && pane.cwd) side.setRoot(pane.cwd);
    }
  }

  function focusTerm(pane = focusPane()) {
    if (pane?.xt) setTimeout(() => pane.xt.focus(), 0);
  }

  function showTab(tab) {
    const previous = active;
    active = tab;
    if (previous && previous !== tab) {
      for (const p of panesIn(previous)) setGpu(p, false);
    }
    for (const t of tabs) t.root.classList.toggle('on', t === tab);
    renderTabs();
    for (const p of panesIn(tab)) {
      setGpu(p, settings.gpu);
      fitPane(p);
    }
    focusTerm(tab.focus);
    if (settings.follow && tab.focus?.cwd) side.setRoot(tab.focus.cwd);
    closeSearch(false);
  }

  const LOCK_ICON = '🔒';
  const panesIn = (tab) => $$('.pane', tab.root).map((el) => [...panes.values()].find((p) => p.el === el)).filter(Boolean);

  function tabTitle(tab) {
    if (tab.name) return tab.name; // named by the user
    const p = tab.focus || panesIn(tab)[0];
    if (!p) return 'Winky';
    const prof = profileOf(p.profile).name;
    if (p.launcher) return p.cwd ? `${AI[p.launcher].name} — ${baseName(p.cwd)}` : AI[p.launcher].name;
    const t = (p.title || '').trim();
    // Shells that set a real title (vim, ssh, bash prompts) keep it; an exe path isn't one.
    if (t && !/\.exe$/i.test(t) && !/^(Windows PowerShell|命令提示字元|Command Prompt|Administrator:)/i.test(t)) return t;
    return p.cwd ? `${baseName(p.cwd)} — ${prof}` : prof;
  }

  let renaming = null; // the tab whose name is being edited: left as it is
  function renderTabs() {
    if (renaming) return;
    tabsEl.textContent = '';
    for (const tab of tabs) {
      const el = h('div', `tab${tab === active ? ' active' : ''}`);
      el.setAttribute('role', 'tab');
      const title = tabTitle(tab);
      const n = panesIn(tab).length;
      const state = tabState(tab);
      const aiTitle = tab.focus?.launcher && tab.focus.title ? `\n${tab.focus.title}` : '';
      el.title = `${title}${aiTitle}${tab.focus?.cwd ? `\n${tab.focus.cwd}` : ''}${n > 1 ? `\n${n} 個窗格` : ''}${state ? `\n${AI_LABEL[state]}` : ''}\n${tab.locked ? '（已鎖定，不會被關閉）' : '（滑鼠中鍵關閉，按兩下重新命名）'}`;
      if (tab.locked) el.classList.add('locked');
      if (state) el.appendChild(h('span', `st ${state}`));
      else if (panesIn(tab).some((p) => p.launcher)) el.appendChild(h('span', 'ai-ic', AI[panesIn(tab).find((p) => p.launcher).launcher].icon));
      el.appendChild(h('span', 'tt', title));
      if (tab.locked) el.appendChild(h('span', 'lk', LOCK_ICON));
      el.addEventListener('dblclick', (ev) => ev.stopPropagation()); // not "new tab" (the bar's)
      el.addEventListener('mousedown', (ev) => {
        // A click redraws the tabs, so a double click is told by its count.
        if (ev.button === 0 && ev.detail === 2) { ev.preventDefault(); renameTab(tab); return; }
        // Middle click closes the tab (there is no ✕ on tabs).
        if (ev.button === 1) { ev.preventDefault(); closeTab(tab); return; }
        if (ev.button === 0) { showTab(tab); startTabDrag(ev, tab); }
      });
      el.addEventListener('contextmenu', (ev) => { ev.preventDefault(); tabMenu(ev, tab); });
      tabsEl.appendChild(el);
    }
    if (active) {
      const t = tabTitle(active);
      const who = elevated ? '系統管理員: ' : '';
      document.title = who + t;
      appWindow?.setTitle?.(`${who}${t} — Winky`).catch?.(() => {});
    }
  }

  // Drag a tab sideways to reorder.
  function startTabDrag(ev, tab) {
    const x0 = ev.clientX;
    let moved = false;
    const move = (e) => {
      if (!moved && Math.abs(e.clientX - x0) < 6) return;
      moved = true;
      const els = $$('.tab', tabsEl);
      const i = tabs.indexOf(tab);
      els[i]?.classList.add('dragging');
      for (let j = 0; j < els.length; j++) {
        const r = els[j].getBoundingClientRect();
        if (j !== i && e.clientX > r.left && e.clientX < r.right) {
          tabs.splice(i, 1);
          tabs.splice(j, 0, tab);
          renderTabs();
          $$('.tab', tabsEl)[j]?.classList.add('dragging');
          break;
        }
      }
    };
    const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); renderTabs(); };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }

  // Rename a tab in place: Enter keeps the name, Esc cancels, an empty
  // name goes back to the automatic title.
  function renameTab(tab) {
    if (renaming) return;
    if (tab !== active) showTab(tab);
    // after showTab's own focus on the terminal
    setTimeout(() => editTabName(tab), 0);
  }
  function editTabName(tab) {
    if (renaming || !tabs.includes(tab)) return;
    const el = $$('.tab', tabsEl)[tabs.indexOf(tab)];
    const tt = el?.querySelector('.tt');
    if (!tt) return;
    el.classList.add('editing');
    renaming = tab;
    const input = h('input', 'tab-name');
    input.value = tab.name || tabTitle(tab);
    input.placeholder = '留空＝自動';
    input.spellcheck = false;
    tt.replaceWith(input);
    input.focus();
    input.select();
    let done = false;
    const finish = (keep) => {
      if (done) return;
      done = true;
      if (keep) tab.name = input.value.trim();
      renaming = null;
      renderTabs();
      saveSession();
      focusTerm(tab.focus);
    };
    input.addEventListener('keydown', (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); finish(true); }
      else if (ev.key === 'Escape') { ev.preventDefault(); finish(false); }
    });
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('mousedown', (ev) => ev.stopPropagation());
  }
  function toggleLock(tab) {
    tab.locked = !tab.locked;
    renderTabs();
    saveSession();
  }

  function closeTab(tab, { force = false } = {}) {
    if (tab.locked && !force) {
      toast('這個分頁已鎖定', `「${tabTitle(tab)}」不會被關閉。要關閉請先在分頁上按右鍵解除鎖定。`, [
        { label: '解除鎖定', run: () => toggleLock(tab) },
        { label: '關閉' },
      ]);
      return;
    }
    for (const p of panesIn(tab)) disposePane(p);
    const i = tabs.indexOf(tab);
    tabs.splice(i, 1);
    tab.root.remove();
    if (!tabs.length) { saveSession(); closeWindow(); return; }
    if (active === tab) showTab(tabs[Math.min(i, tabs.length - 1)]);
    else renderTabs();
  }

  function disposePane(pane) {
    pane.resizeObserver?.disconnect();
    fitQueued.delete(pane);
    clearTimeout(pane.queueTimer);
    clearTimeout(pane.quietTimer);
    setGpu(pane, false);
    if (pane.alive && !pane.opening) invoke('pty_close', { id: pane.id }).catch(() => {});
    pane.alive = false;
    panes.delete(pane.id);
    try { pane.xt?.dispose(); } catch {}
  }

  // Closes one pane; the split it was in gives its space to the other side.
  function closePane(pane = focusPane()) {
    if (!pane) return;
    const tab = pane.tab;
    const parent = pane.el.parentElement;
    if (parent === tab.root) { closeTab(tab); return; }
    const sibling = [...parent.children].find((c) => c !== pane.el && !c.classList.contains('divider'));
    disposePane(pane);
    sibling.style.flex = parent.style.flex || '1 1 0';
    parent.replaceWith(sibling);
    const rest = panesIn(tab);
    tab.root.classList.toggle('multi', rest.length > 1);
    tab.focus = null;
    const next = rest.find((p) => sibling.contains(p.el)) || rest[0];
    setFocus(next);
    rest.forEach(fitPane);
    focusTerm(next);
  }

  // Splits the focused pane: `row` puts the new one on the right, `col` below.
  function split(dir, pane = focusPane(), opts = {}) {
    if (!pane) return;
    const tab = pane.tab;
    const box = h('div', `split ${dir}`);
    box.style.flex = pane.el.style.flex || '1 1 0';
    pane.el.replaceWith(box);
    pane.el.style.flex = '1 1 0';
    const cwd = settings.newTabFollow ? pane.cwd || side.root || null : defaultDir();
    const other = createPane(tab, { profile: pane.profile, launcher: opts.launcher, cwd: opts.cwd || cwd });
    if (opts.queue) other.queue = opts.queue;
    const divider = h('div', 'divider');
    box.append(pane.el, divider, other.el);
    attachDivider(divider, box, dir);
    tab.root.classList.add('multi');
    startPane(other);
    panesIn(tab).forEach(fitPane);
  }

  function attachDivider(divider, box, dir) {
    divider.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      divider.setPointerCapture(ev.pointerId);
      divider.classList.add('drag');
      const a = divider.previousElementSibling, b = divider.nextElementSibling;
      const move = (e) => {
        const r = box.getBoundingClientRect();
        const f = dir === 'row' ? (e.clientX - r.left) / r.width : (e.clientY - r.top) / r.height;
        const k = Math.max(0.08, Math.min(0.92, f));
        a.style.flex = `${k} 1 0`;
        b.style.flex = `${1 - k} 1 0`;
      };
      const up = () => {
        divider.classList.remove('drag');
        divider.removeEventListener('pointermove', move);
        divider.removeEventListener('pointerup', up);
      };
      divider.addEventListener('pointermove', move);
      divider.addEventListener('pointerup', up);
    });
  }

  // Alt+arrow: the nearest pane that way.
  function moveFocus(dx, dy) {
    const cur = focusPane();
    if (!cur) return;
    const r = cur.el.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let best = null, bestD = Infinity;
    for (const p of panesIn(cur.tab)) {
      if (p === cur) continue;
      const q = p.el.getBoundingClientRect();
      const ok = dx > 0 ? q.left >= r.right - 2 : dx < 0 ? q.right <= r.left + 2 : dy > 0 ? q.top >= r.bottom - 2 : q.bottom <= r.top + 2;
      if (!ok) continue;
      const d = Math.hypot(q.left + q.width / 2 - cx, q.top + q.height / 2 - cy);
      if (d < bestD) { bestD = d; best = p; }
    }
    if (best) { setFocus(best); focusTerm(best); }
  }

  function showEnded(pane, code) {
    if (pane.el.querySelector('.ended')) return;
    const bar = h('div', 'ended');
    bar.appendChild(h('span', '', code === undefined ? '程序已結束' : `程序已結束（${code}）`));
    const again = h('button', '', '重新啟動');
    again.addEventListener('click', () => restartPane(pane));
    const close = h('button', '', '關閉');
    close.addEventListener('click', () => closePane(pane));
    bar.append(again, close);
    pane.el.appendChild(bar);
    renderTabs();
  }

  function restartPane(pane) {
    pane.el.querySelector('.ended')?.remove();
    pane.xt.write('\r\n');
    pane.alive = true;
    pane.started = Date.now();
    openShell(pane);
    focusTerm(pane);
  }


  // ---------- AI assistants (Claude Code, Codex CLI) ----------
  const AI = {
    claude: { name: 'Claude Code', short: 'Claude', icon: '✳' },
    codex: { name: 'Codex', short: 'Codex', icon: '◎' },
  };
  let assistants = [{ id: 'claude', installed: true }, { id: 'codex', installed: true }];
  const AI_LABEL = { working: '工作中', attention: '需要你回應', done: '已完成' };

  // Opens an assistant in `cwd`: beside the focused pane, or in a new tab.
  function openAssistant(launcher, { cwd, queue, where = settings.aiOpenIn } = {}) {
    const dir = cwd || focusPane()?.cwd || side.root || null;
    const pane = focusPane();
    if (where === 'split' && pane) split('row', pane, { launcher, cwd: dir, queue });
    else newTab({ launcher, cwd: dir, queue, profile: defaultProfile() });
  }

  // The assistant pane to send things to: the focused one, one in this tab, then any.
  function assistantPane(launcher) {
    const ok = (p) => p.alive && p.launcher && (!launcher || p.launcher === launcher);
    const f = focusPane();
    if (f && ok(f)) return f;
    return (active && panesIn(active).find(ok)) || [...panes.values()].find(ok) || null;
  }

  // Text for an assistant: typed into its prompt (as a paste, so line breaks
  // don't send it), then sent with Enter when `submit`.
  function sendToAssistant(text, { launcher = 'claude', submit = true } = {}) {
    const target = assistantPane(launcher);
    // A new assistant gets the text once it has started, without Enter: its
    // first screen may be a question (such as trusting the folder) to answer first.
    if (!target) { openAssistant(launcher, { queue: { text, submit: false } }); return; }
    if (target.tab !== active) showTab(target.tab);
    setFocus(target);
    deliver(target, { text, submit });
  }
  function deliver(pane, { text, submit }) {
    pane.lastInput = Date.now();
    pane.inputSinceIdle = true;
    pane.xt.paste(text);
    if (submit) setTimeout(() => sendText(pane, '\r'), 200);
    focusTerm(pane);
  }

  // A file for the assistant: @path, relative to its folder when inside it.
  function mentionPath(path, pane) {
    let p = path;
    const base = pane.cwd ? pane.cwd.replace(/[\\/]+$/, '') : '';
    if (base && (p.toLowerCase().startsWith(base.toLowerCase() + '\\') || p.startsWith(base + '/'))) p = p.slice(base.length + 1);
    return /\s/.test(p) ? `@"${p}"` : `@${p}`;
  }

  // Working or not, from what the assistant prints: its screen keeps
  // changing while it works (spinner, streamed text) and goes still when it
  // is done or waiting for an answer. Echoes of typing and redraws after a
  // resize don't count.
  function activity(pane) {
    if (!pane.launcher) return;
    // Text waiting for a new assistant goes in once its first screen has settled.
    if (pane.queue) {
      clearTimeout(pane.queueTimer);
      pane.queueTimer = setTimeout(() => {
        const q = pane.queue;
        pane.queue = null;
        if (q && pane.alive) deliver(pane, q);
      }, 1500);
    }
    const now = Date.now();
    if (now - pane.lastInput < 350 || now - pane.lastResize < 800) return;
    if (pane.ai !== 'working') {
      pane.workStart = now;
      setAi(pane, 'working');
    }
    clearTimeout(pane.quietTimer);
    pane.quietTimer = setTimeout(() => quiet(pane), 2500);
  }
  function quiet(pane) {
    if (!pane.alive || pane.ai !== 'working') return;
    const worked = pane.inputSinceIdle && Date.now() - pane.workStart > 3000;
    pane.inputSinceIdle = false;
    if (worked && !paneSeen(pane)) attention(pane, `${AI[pane.launcher].name} 已停止輸出：可能已完成，或在等待你的回應。`, 'done');
    else setAi(pane, 'idle');
  }
  function paneSeen(pane) {
    return document.hasFocus() && pane.tab === active && $('#settings').hidden;
  }
  // Something wants the user: marks the tab, and when it isn't in view,
  // a Windows notification and a flashing taskbar button.
  function attention(pane, message, state = 'attention', notify = settings.aiNotify) {
    if (paneSeen(pane) && pane === focusPane()) { setAi(pane, 'idle'); return; }
    setAi(pane, state);
    if (!notify) return;
    const who = pane.launcher ? AI[pane.launcher].name : profileOf(pane.profile).name;
    const where = pane.cwd ? baseName(pane.cwd) : '';
    invoke('notify', { title: where ? `${who} · ${where}` : who, body: message || '需要你注意' }).catch(() => {});
    appWindow?.requestUserAttention?.(2)?.catch?.(() => {});
  }
  function setAi(pane, state) {
    if (pane.ai === state) return;
    pane.ai = state;
    renderTabs();
  }
  function tabState(tab) {
    const st = panesIn(tab).map((p) => p.ai);
    return st.includes('attention') ? 'attention' : st.includes('done') ? 'done' : st.includes('working') ? 'working' : '';
  }

  function assistantMenuItems(cwd) {
    return assistants.map((a) => ({
      label: `${AI[a.id].icon} ${AI[a.id].name}${a.installed ? '' : '（未安裝）'}`,
      key: a.id === 'claude' ? 'Ctrl+Shift+A' : '',
      run: () => openAssistant(a.id, { cwd }),
    }));
  }

  listen('pty-data', (e) => {
    const { id, data } = e.payload;
    const pane = panes.get(id);
    if (!pane?.xt) return;
    const bytes = decode(data);
    pane.xt.write(bytes);
    activity(pane, bytes.length);
  });
  listen('pty-exit', (e) => {
    const pane = panes.get(e.payload);
    if (!pane || !pane.alive) return;
    pane.alive = false;
    // `exit` closes the pane, as in Windows Terminal; a shell that ends right
    // away keeps its pane open so what it printed can be read.
    // A locked tab stays: its last shell shows that it ended instead.
    const lockedLast = pane.tab.locked && panesIn(pane.tab).length === 1;
    if (Date.now() - pane.started > 2000 && !lockedLast) closePane(pane);
    else showEnded(pane);
  });
  listen('open-dir', (e) => newTab({ cwd: e.payload || null }));

  // ---------- clipboard and mouse ----------
  // The system clipboard through the app (see lib.rs); the page's own API
  // only in the browser preview, or if that fails.
  function copyText(text) {
    if (!text) return;
    const web = () => navigator.clipboard?.writeText(text).catch(() => {});
    if (T) invoke('clipboard_write', { text }).catch(web);
    else web();
  }
  async function readClipboard() {
    const web = () => navigator.clipboard?.readText().catch(() => '') || '';
    if (!T) return web();
    try { return await invoke('clipboard_read'); } catch { return web(); }
  }
  let lastPaste = 0;
  async function pasteInto(pane = focusPane()) {
    if (!pane?.alive) return;
    const now = Date.now();
    if (now - lastPaste < 300) return; // one click, one paste
    lastPaste = now;
    const text = await readClipboard();
    if (text) { pane.xt.focus(); pane.xt.paste(text); }
  }
  function sendText(pane, text) {
    if (pane?.alive) invoke('pty_write', { id: pane.id, data: text }).catch(() => {});
  }

  // The buffer cell under the mouse: { x, y } (0-based, y in the whole buffer).
  function cellAt(pane, ev) {
    const screen = pane.host.querySelector('.xterm-screen');
    if (!screen) return null;
    const r = screen.getBoundingClientRect();
    const x = Math.floor((ev.clientX - r.left) / (r.width / pane.xt.cols));
    const y = Math.floor((ev.clientY - r.top) / (r.height / pane.xt.rows));
    if (x < 0 || y < 0 || x >= pane.xt.cols || y >= pane.xt.rows) return null;
    return { x, y: y + pane.xt.buffer.active.viewportY };
  }
  function selectWord(pane, { x, y }) {
    const line = pane.xt.buffer.active.getLine(y);
    if (!line) return;
    const sep = pane.xt.options.wordSeparator || ' ';
    const charAt = (i) => line.getCell(i)?.getChars() || ' ';
    const isSep = (i) => sep.includes(charAt(i));
    if (line.getCell(x)?.getWidth() === 0 && x > 0) x--; // the right half of a wide character
    if (isSep(x)) return; // xterm's own choice (a delimiter, or a run of spaces)
    let a = x;
    let b = x;
    while (a > 0 && (line.getCell(a - 1)?.getWidth() === 0 || !isSep(a - 1))) a--;
    while (b + 1 < line.length && (line.getCell(b + 1)?.getWidth() === 0 || !isSep(b + 1))) b++;
    pane.xt.select(a, y, b - a + 1);
  }

  function attachMouse(pane) {
    // A right-click copies a selection or pastes (Windows Terminal), or shows the menu.
    pane.host.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      setFocus(pane);
      if (settings.rightClick === 'menu' || ev.shiftKey) { paneMenu(ev, pane); return; }
      if (pane.xt.hasSelection()) { copyText(pane.xt.getSelection()); pane.xt.clearSelection(); }
      else pasteInto(pane);
    }, true);
    // A double click selects a word as Windows Terminal does (its word
    // delimiters), also on a path xterm has made a link of: xterm would
    // select the whole link.
    pane.host.addEventListener('mousedown', (ev) => {
      const seq = pane.clicks = (pane.clicks || 0) + 1;
      if (ev.button !== 0 || ev.detail !== 2 || ev.shiftKey || ev.altKey) return;
      if (pane.xt.modes?.mouseTrackingMode && pane.xt.modes.mouseTrackingMode !== 'none') return; // the app's own
      const at = cellAt(pane, ev);
      // after xterm's own, unless a third click (a line) came first
      if (at) setTimeout(() => { if (pane.clicks === seq) selectWord(pane, at); }, 0);
    }, true);
    // Winky handles the right button itself: don't also report it to the app.
    // Under ConPTY the shell's console can ask for mouse input, and it pastes
    // on a right-click too, which pasted everything twice.
    const ownRight = (ev) => {
      if (ev.button !== 2 || settings.rightClick === 'menu' || ev.shiftKey) return;
      ev.stopPropagation();
      if (ev.type === 'mousedown') ev.preventDefault();
    };
    for (const t of ['mousedown', 'mouseup', 'pointerdown', 'pointerup']) pane.host.addEventListener(t, ownRight, true);
    pane.host.addEventListener('wheel', (ev) => {
      if (!ev.ctrlKey) return;
      ev.preventDefault();
      ev.stopPropagation();
      setZoom(zoom + (ev.deltaY < 0 ? 1 : -1));
    }, { passive: false, capture: true });
  }

  function setZoom(z) {
    zoom = Math.max(-8, Math.min(40, z));
    applySettings();
  }

  // ---------- menus ----------
  const menuEl = $('#menu');
  function showMenu(x, y, items) {
    menuEl.textContent = '';
    for (const it of items) {
      if (it === '-') { menuEl.appendChild(h('hr')); continue; }
      const mi = h('div', `mi${it.disabled ? ' disabled' : ''}`);
      mi.appendChild(h('span', '', it.label));
      if (it.key) mi.appendChild(h('span', 'k', it.key));
      mi.addEventListener('click', (ev) => { hideMenu(); it.run(ev); });
      menuEl.appendChild(mi);
    }
    menuEl.hidden = false;
    const r = menuEl.getBoundingClientRect();
    menuEl.style.left = `${Math.max(4, Math.min(x, innerWidth - r.width - 4))}px`;
    menuEl.style.top = `${Math.max(4, Math.min(y, innerHeight - r.height - 4))}px`;
  }
  function hideMenu() { menuEl.hidden = true; }
  document.addEventListener('mousedown', (ev) => { if (!menuEl.contains(ev.target)) hideMenu(); }, true);
  window.addEventListener('blur', hideMenu);

  function paneMenu(ev, pane) {
    const sel = pane.xt.hasSelection();
    const b = blockAt(pane, ev.clientY);
    const blockItems = b ? [
      { label: '拷貝這個指令', run: () => copyText(b.cmd) },
      { label: '拷貝這個指令的輸出', run: () => copyText(blockOutput(pane, b, 5000)) },
      { label: '重新執行這個指令', disabled: !pane.alive, run: () => { sendText(pane, b.cmd.replace(/\n/g, ' ') + '\r'); focusTerm(pane); } },
      ...assistants.map((a) => ({ label: `${AI[a.id].icon} 把指令和輸出交給 ${AI[a.id].name}`, run: () => fixBlock(pane, b, a.id) })),
      '-',
    ] : [];
    showMenu(ev.clientX, ev.clientY, [
      ...blockItems,
      { label: '拷貝', key: 'Ctrl+Shift+C', disabled: !sel, run: () => copyText(pane.xt.getSelection()) },
      { label: '貼上', key: 'Ctrl+V', run: () => pasteInto(pane) },
      { label: '全選', run: () => pane.xt.selectAll() },
      '-',
      ...assistants.map((a) => ({
        label: `${AI[a.id].icon} 交給 ${AI[a.id].name} 修正`, disabled: !sel || pane.launcher === a.id,
        run: () => askToFix(pane.xt.getSelection(), a.id, pane),
      })),
      { label: `${AI.claude.icon} 在旁邊開 Claude Code`, run: () => { setFocus(pane); openAssistant('claude', { cwd: pane.cwd, where: 'split' }); } },
      '-',
      { label: '搜尋…', key: 'Ctrl+Shift+F', run: openSearch },
      { label: '清除畫面', key: 'Ctrl+Shift+K', run: () => pane.xt.clear() },
      '-',
      { label: '向右分割', key: 'Alt+Shift++', run: () => split('row', pane) },
      { label: '向下分割', key: 'Alt+Shift+-', run: () => split('col', pane) },
      { label: '關閉窗格', key: 'Ctrl+Shift+W', run: () => closePane(pane) },
    ]);
  }

  function tabMenu(ev, tab) {
    showMenu(ev.clientX, ev.clientY, [
      { label: '複製分頁', run: () => newTab({ profile: tab.focus?.profile, launcher: tab.focus?.launcher, cwd: tab.focus?.cwd || null }) },
      ...(elevated || !isWin ? [] : [{ label: `${SHIELD} 以系統管理員身分複製分頁`, run: () => openAdmin(tab.focus?.profile || defaultProfile(), tab.focus?.cwd || null) }]),
      { label: '向右分割', run: () => { showTab(tab); split('row'); } },
      { label: '向下分割', run: () => { showTab(tab); split('col'); } },
      '-',
      { label: '重新命名分頁…', key: '按兩下', run: () => renameTab(tab) },
      { label: tab.locked ? '解除鎖定分頁' : '鎖定分頁', run: () => toggleLock(tab) },
      '-',
      { label: '關閉其他分頁', disabled: !tabs.some((t) => t !== tab && !t.locked), run: () => tabs.filter((t) => t !== tab && !t.locked).forEach((t) => closeTab(t)) },
      { label: '關閉分頁', key: 'Ctrl+Shift+W', disabled: tab.locked, run: () => closeTab(tab) },
    ]);
  }

  // Selected output (an error, a failing test) for the assistant to fix.
  function askToFix(text, launcher, from) {
    const where = from?.cwd ? `\n（在 ${from.cwd} 執行 ${profileOf(from.profile).name}）` : '';
    sendToAssistant(`${settings.aiFixPrompt}${where}\n\n\`\`\`\n${text.trim()}\n\`\`\`\n`, { launcher });
  }

  function profileMenu(x, y) {
    showMenu(x, y, [
      ...assistantMenuItems(),
      '-',
      // Ctrl+click: as administrator, in a window of its own (as in Windows Terminal).
      ...profiles.map((p, i) => ({ label: p.name + (p.id === defaultProfile() ? '（預設）' : ''), key: i < 9 ? `Ctrl+Shift+${i + 1}` : '', run: (ev) => (ev?.ctrlKey && !elevated ? openAdmin(p.id) : newTab({ profile: p.id })) })),
      ...(elevated || !isWin ? [] : [
        { label: `${SHIELD} 以系統管理員身分開啟 ${profileOf(defaultProfile()).name}`, run: () => openAdmin(defaultProfile()) },
        { label: '（按住 Ctrl 點上面的 Shell＝以系統管理員身分開啟）', disabled: true, run: () => {} },
      ]),
      '-',
      ...layoutMenuItems(),
      '-',
      { label: '設定', key: 'Ctrl+,', run: openSettings },
    ]);
  }
  $('#new-tab').addEventListener('click', (ev) => (ev.ctrlKey && !elevated && isWin ? openAdmin(defaultProfile()) : newTab()));

  // ---------- as administrator ----------
  // A tab as administrator opens Winky again, elevated (Windows asks first),
  // in a window of its own, as Windows Terminal does: a program that isn't
  // elevated can't host an elevated shell. It gets this window's settings.
  const SHIELD = '🛡';
  function openAdmin(profile, cwd = newTabDir()) {
    invoke('open_elevated', { profile, dir: cwd || null, settings: JSON.stringify(settings) })
      .catch((err) => toast('無法以系統管理員身分開啟', String(err)));
  }
  $('#new-ai').addEventListener('click', (ev) => { const r = ev.currentTarget.getBoundingClientRect(); showMenu(r.left, r.bottom + 4, assistantMenuItems()); });
  $('#new-tab-menu').addEventListener('click', (ev) => { const r = ev.currentTarget.getBoundingClientRect(); profileMenu(r.left, r.bottom + 4); });
  // The window has no title bar: the caption buttons are the page's, and the
  // tab bar's empty space (data-tauri-drag-region) moves it, a double click
  // there maximizes, as in Windows Terminal.
  if (appWindow) {
    const syncMax = () => appWindow.isMaximized().then((m) => {
      document.documentElement.classList.toggle('maximized', m);
      $('#win-max').title = m ? '還原' : '最大化';
    }).catch(() => {});
    $('#win-min').addEventListener('click', () => appWindow.minimize().catch(() => {}));
    $('#win-max').addEventListener('click', () => appWindow.toggleMaximize().catch(() => {}));
    $('#win-close').addEventListener('click', () => appWindow.close().catch(() => {}));
    appWindow.onResized?.(syncMax);
    syncMax();
  } else $('#winctl').hidden = true;
  $('#open-settings').addEventListener('click', () => openSettings());
  $('#toggle-side').addEventListener('click', () => toggleSidebar());

  // ---------- search ----------
  const searchBar = $('#searchbar');
  const searchInput = $('#search-input');
  function searchOpts() {
    return {
      caseSensitive: $('#search-case').checked, wholeWord: $('#search-word').checked, regex: $('#search-regex').checked,
      decorations: { matchBackground: '#515C6A', activeMatchBackground: '#EAA549', matchOverviewRuler: '#d186167e', activeMatchColorOverviewRuler: '#A0A0A0' },
    };
  }
  function openSearch() {
    searchBar.hidden = false;
    const sel = focusPane()?.xt.getSelection();
    if (sel && !sel.includes('\n')) searchInput.value = sel;
    searchInput.focus();
    searchInput.select();
    if (searchInput.value) find(true);
  }
  function closeSearch(refocus = true) {
    if (searchBar.hidden) return;
    searchBar.hidden = true;
    for (const p of panes.values()) p.search?.clearDecorations();
    $('#search-count').textContent = '';
    if (refocus) focusTerm();
  }
  function find(next, incremental = false) {
    const p = focusPane();
    if (!p) return;
    const q = searchInput.value;
    if (!q) { p.search.clearDecorations(); $('#search-count').textContent = ''; return; }
    let found;
    try { found = next ? p.search.findNext(q, { ...searchOpts(), incremental }) : p.search.findPrevious(q, searchOpts()); } catch { found = false; }
    if (!found) $('#search-count').textContent = '無結果';
  }
  searchInput.addEventListener('input', () => find(true, true));
  searchInput.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') { ev.preventDefault(); find(!ev.shiftKey); }
    if (ev.key === 'Escape') { ev.preventDefault(); closeSearch(); }
  });
  for (const id of ['search-case', 'search-word', 'search-regex']) $(`#${id}`).addEventListener('change', () => find(true, true));
  $('#search-next').addEventListener('click', () => find(true));
  $('#search-prev').addEventListener('click', () => find(false));
  $('#search-close').addEventListener('click', () => closeSearch());

  // ---------- Markdown preview ----------
  // A .md file opened from the sidebar, or Ctrl+clicked in a terminal, shows
  // rendered beside the terminals. It follows edits to the file (an assistant
  // writing it, say); its links to other .md files open in it too.
  const MD_RE = /\.(md|markdown|mdx)$/i;
  const isMd = (p) => MD_RE.test(String(p || '').replace(/[?#].*$/, ''));
  const isAbs = (p) => /^[a-zA-Z]:[\\/]/.test(p) || /^[\\/]{2}/.test(p) || (!isWin && p.startsWith('/'));
  // `rel` against the folder `base` (any separators), with . and .. resolved.
  function resolvePath(base, rel) {
    rel = String(rel).trim().replace(/^["'`(<]+|["'`)>,.;:]+$/g, '');
    if (!isWin) rel = rel.replace(/^~(?=\/|$)/, '/home/' + (base.split('/')[2] || ''));
    const full = isAbs(rel) ? rel : `${base || ''}${sep()}${rel}`;
    const unc = /^[\\/]{2}/.test(full);
    const parts = [];
    for (const seg of full.split(/[\\/]+/)) {
      if (seg === '.' || (seg === '' && parts.length)) continue;
      if (seg === '..') { if (parts.length > 1) parts.pop(); continue; }
      parts.push(seg);
    }
    const joined = parts.join(sep());
    return unc ? sep() + sep() + joined : !isWin && full.startsWith('/') && !joined.startsWith('/') ? '/' + joined : joined;
  }
  const dirOf = (p) => p.replace(/[\\/][^\\/]*$/, '') || sep();
  // file:///C:/x%20y.md → C:\x y.md
  function fileUriPath(uri) {
    try {
      const u = new URL(uri);
      let p = decodeURIComponent(u.pathname);
      if (isWin) {
        p = p.replace(/^\/([a-zA-Z]:)/, '$1').replace(/\//g, '\\');
        if (u.host) p = `\\\\${u.host}${p}`;
      }
      return p;
    } catch { return ''; }
  }

  const mdEl = $('#mdview');
  const mdBody = $('#md-body');
  const md = { path: '', back: [], mtime: 0, timer: 0, urls: [] };
  const toBytes = (d) => new Uint8Array(d instanceof ArrayBuffer ? d : Array.isArray(d) ? d : d?.buffer || []);
  const slug = (t) => t.trim().toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s+/g, '-');

  async function openMd(path, { push = true } = {}) {
    if (!path) return;
    if (push && md.path && md.path !== path) md.back.push({ path: md.path, top: mdBody.scrollTop });
    md.path = path;
    $('#md-back').disabled = !md.back.length;
    $('#md-name').textContent = baseName(path);
    $('#md-name').title = path;
    mdEl.hidden = false;
    $('#md-resizer').hidden = false;
    await renderMd(false);
    clearInterval(md.timer);
    md.timer = setInterval(followMd, 1500);
    for (const p of panes.values()) fitPane(p);
  }
  async function renderMd(keepScroll) {
    const path = md.path;
    const top = mdBody.scrollTop;
    let text;
    try {
      md.mtime = (await invoke('file_mtime', { path })) || 0;
      text = new TextDecoder().decode(toBytes(await invoke('read_file', { path })));
    } catch (err) {
      mdBody.textContent = '';
      mdBody.appendChild(h('p', 'md-err', `無法開啟 ${path}：${err}`));
      return;
    }
    if (path !== md.path) return;
    const html = window.marked ? window.marked.parse(text.replace(/^\uFEFF/, ''), { gfm: true }) : '';
    mdBody.innerHTML = window.DOMPurify ? window.DOMPurify.sanitize(html) : '';
    if (!window.marked || !window.DOMPurify) mdBody.textContent = text;
    for (const u of md.urls) URL.revokeObjectURL(u);
    md.urls = [];
    const used = new Map();
    for (const el of $$('h1, h2, h3, h4, h5, h6', mdBody)) {
      const base = slug(el.textContent) || 'section';
      const n = used.get(base) || 0;
      used.set(base, n + 1);
      el.id = n ? `${base}-${n}` : base;
    }
    for (const li of $$('li', mdBody)) if (li.firstElementChild?.matches('input[type=checkbox]')) li.classList.add('task');
    // Pictures beside the file are read through the app (a page can't load local files).
    for (const img of $$('img', mdBody)) {
      const src = img.getAttribute('src') || '';
      if (/^(https?:|data:)/i.test(src)) continue;
      const file = src.startsWith('file:') ? fileUriPath(src) : resolvePath(dirOf(path), decodeURIComponent(src.replace(/[?#].*$/, '')));
      img.removeAttribute('src');
      invoke('read_file', { path: file }).then((d) => {
        const type = /\.svg$/i.test(file) ? 'image/svg+xml' : '';
        const url = URL.createObjectURL(new Blob([toBytes(d)], type ? { type } : {}));
        md.urls.push(url);
        img.src = url;
      }).catch(() => { img.replaceWith(h('span', 'md-err', `［圖片：${img.alt || src}］`)); });
    }
    mdBody.scrollTop = keepScroll ? top : 0;
  }
  async function followMd() {
    if (mdEl.hidden || !md.path) return;
    const t = await invoke('file_mtime', { path: md.path }).catch(() => 0);
    if (t && t !== md.mtime) renderMd(true);
  }
  function closeMd() {
    clearInterval(md.timer);
    mdEl.hidden = true;
    $('#md-resizer').hidden = true;
    md.path = '';
    md.back = [];
    for (const p of panes.values()) fitPane(p);
    focusTerm();
  }
  $('#md-close').addEventListener('click', closeMd);
  $('#md-open').addEventListener('click', () => md.path && openFile(md.path));
  $('#md-back').addEventListener('click', async () => {
    const prev = md.back.pop();
    if (!prev) return;
    await openMd(prev.path, { push: false });
    mdBody.scrollTop = prev.top;
  });
  mdBody.addEventListener('click', (ev) => {
    const a = ev.target.closest('a[href]');
    if (!a) return;
    ev.preventDefault();
    const href = a.getAttribute('href');
    if (href.startsWith('#')) { document.getElementById(decodeURIComponent(href.slice(1)))?.scrollIntoView({ block: 'start' }); return; }
    if (/^(https?:|mailto:)/i.test(href)) { invoke('open_path', { path: href }).catch(() => {}); return; }
    const [file, hash] = href.split('#');
    const target = file.startsWith('file:') ? fileUriPath(file) : resolvePath(dirOf(md.path), decodeURIComponent(file));
    if (isMd(target)) openMd(target).then(() => hash && document.getElementById(decodeURIComponent(hash))?.scrollIntoView());
    else openFile(target);
  });
  // Drag the bar between the terminals and the preview.
  $('#md-resizer').addEventListener('mousedown', (ev) => {
    ev.preventDefault();
    const right = $('#work').getBoundingClientRect().right;
    const move = (e) => {
      settings.mdWidth = Math.round(Math.max(240, Math.min(innerWidth * 0.8, right - e.clientX)));
      document.documentElement.style.setProperty('--md-w', `${settings.mdWidth}px`);
      for (const p of panes.values()) fitPane(p);
    };
    const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); save(); };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  });

  // A file opened from the sidebar: Markdown in the preview, the rest in its app.
  const openEntry = (path) => (settings.mdPreview && isMd(path) ? openMd(path) : openFile(path));

  // Links in a terminal. OSC 8 links (Claude Code's): a web page opens on a
  // click; a file needs Ctrl, as a plain click belongs to the app.
  function openTermLink(ev, uri, pane) {
    if (/^(https?:|mailto:)/i.test(uri)) { invoke('open_path', { path: uri }).catch(() => {}); return; }
    if (!ev.ctrlKey && !ev.metaKey) return;
    const path = uri.startsWith('file:') ? fileUriPath(uri) : resolvePath(pane.cwd, uri);
    if (path) openEntry(path.replace(/:\d+(:\d+)?$/, ''));
  }
  // Plain-text paths to .md files in the output: Ctrl+click previews them.
  const MD_TEXT = /(?:[a-zA-Z]:)?[^\s"'`<>|()\[\]{}*?]*\.(?:md|markdown|mdx)(?::\d+)?(?![\w.])/gi;
  function mdLinkProvider(pane) {
    return {
      provideLinks(y, done) {
        const line = pane.xt.buffer.active.getLine(y - 1);
        if (!line || !settings.mdPreview) return done(undefined);
        // text and the cell each character starts in (wide characters take two)
        let text = '';
        const col = [];
        for (let x = 0; x < line.length; x++) {
          const cell = line.getCell(x);
          if (!cell || cell.getWidth() === 0) continue;
          const ch = cell.getChars() || ' ';
          for (let i = 0; i < ch.length; i++) col.push(x);
          text += ch;
        }
        const links = [];
        for (const m of text.matchAll(MD_TEXT)) {
          const start = col[m.index];
          const end = col[m.index + m[0].length - 1];
          links.push({
            range: { start: { x: start + 1, y }, end: { x: end + 1, y } },
            text: m[0],
            decorations: { underline: true, pointerCursor: true },
            activate: (ev, t) => {
              if (!ev.ctrlKey && !ev.metaKey) return;
              openMd(resolvePath(pane.cwd, t.replace(/:\d+$/, '')));
            },
          });
        }
        done(links.length ? links : undefined);
      },
    };
  }

  // ---------- keyboard ----------
  document.addEventListener('keydown', (ev) => {
    const k = ev.key.toLowerCase();
    const inField = ev.target.closest?.('input, select, textarea:not(.xterm-helper-textarea)');
    const ctrl = ev.ctrlKey && !ev.metaKey;
    let done = true;
    if (ev.key === 'Escape' && !menuEl.hidden) hideMenu();
    else if (ev.key === 'Escape' && !$('#settings').hidden) closeSettings();
    else if (ev.key === 'Escape' && !mdEl.hidden && ev.target.closest?.('#mdview')) closeMd();
    else if (!$('#settings').hidden) done = false;
    else if (ctrl && ev.shiftKey && !ev.altKey && k === 't') newTab();
    else if (ctrl && ev.shiftKey && !ev.altKey && k === 'w') closePane();
    else if (ctrl && !ev.altKey && ev.key === 'Tab') cycleTab(ev.shiftKey ? -1 : 1);
    else if (ctrl && !ev.altKey && (ev.key === 'PageDown' || ev.key === 'PageUp') && !ev.shiftKey) cycleTab(ev.key === 'PageDown' ? 1 : -1);
    else if (ctrl && ev.altKey && /^Digit[1-9]$/.test(ev.code)) { const t = tabs[Number(ev.code.slice(5)) - 1]; if (t) showTab(t); }
    else if (ctrl && ev.shiftKey && !ev.altKey && /^Digit[1-9]$/.test(ev.code)) { const p = profiles[Number(ev.code.slice(5)) - 1]; if (p) newTab({ profile: p.id }); }
    else if (ev.altKey && ev.shiftKey && !ctrl && (ev.code === 'Equal' || ev.code === 'NumpadAdd')) split('row');
    else if (ev.altKey && ev.shiftKey && !ctrl && (ev.code === 'Minus' || ev.code === 'NumpadSubtract')) split('col');
    else if (ev.altKey && !ev.shiftKey && !ctrl && ev.key.startsWith('Arrow') && !inField) {
      moveFocus(ev.key === 'ArrowRight' ? 1 : ev.key === 'ArrowLeft' ? -1 : 0, ev.key === 'ArrowDown' ? 1 : ev.key === 'ArrowUp' ? -1 : 0);
    }
    else if (ctrl && ev.shiftKey && !ev.altKey && (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') && !inField) jumpBlock(focusPane(), ev.key === 'ArrowUp' ? -1 : 1);
    else if (ctrl && ev.shiftKey && !ev.altKey && k === 'f') openSearch();
    else if (ctrl && ev.shiftKey && !ev.altKey && k === 'k') focusPane()?.xt.clear();
    else if (ctrl && ev.shiftKey && !ev.altKey && k === 'e') toggleSidebar();
    else if (ctrl && ev.shiftKey && !ev.altKey && k === 'a') openAssistant('claude');
    // Shift+Enter: a new line, not send. A terminal has no shifted Enter, so
    // send what Claude Code (and PowerShell, set up for it) read as one:
    // Alt+Enter (ESC CR); Codex takes Ctrl+J.
    else if (ev.key === 'Enter' && ev.shiftKey && !ctrl && !ev.altKey && !inField && !ev.isComposing && focusPane()) {
      const pane = focusPane();
      sendText(pane, pane.launcher === 'codex' ? '\n' : '\x1b\r');
    }
    else if (ctrl && !ev.altKey && (ev.key === ',' || ev.code === 'Comma')) openSettings();
    else if (ctrl && !ev.altKey && !ev.shiftKey && (ev.code === 'Equal' || ev.code === 'NumpadAdd')) setZoom(zoom + 1);
    else if (ctrl && !ev.altKey && !ev.shiftKey && (ev.code === 'Minus' || ev.code === 'NumpadSubtract')) setZoom(zoom - 1);
    else if (ctrl && !ev.altKey && !ev.shiftKey && (ev.code === 'Digit0' || ev.code === 'Numpad0')) setZoom(0);
    else if (inField) done = false;
    // Ctrl+←／→: the tab on the left／right (with one tab the shell keeps the keys).
    else if (ctrl && !ev.shiftKey && !ev.altKey && !ev.isComposing && (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') && tabs.length > 1) cycleTab(ev.key === 'ArrowLeft' ? -1 : 1);
    else if (ctrl && !ev.altKey && k === 'c' && (ev.shiftKey || focusPane()?.xt.hasSelection())) {
      const xt = focusPane()?.xt;
      if (xt?.hasSelection()) { copyText(xt.getSelection()); xt.clearSelection(); }
    }
    // Ctrl+V and Ctrl+Shift+V paste (Windows Terminal's keys); the shell never
    // gets a ^V, which Claude Code would read as "paste a picture" (it is Alt+V there).
    else if (ctrl && !ev.altKey && k === 'v') pasteInto();
    // Ctrl+Insert copies, Shift+Insert pastes (as in Windows Terminal).
    else if (ctrl && !ev.shiftKey && !ev.altKey && ev.key === 'Insert' && focusPane()?.xt.hasSelection()) {
      const xt = focusPane().xt;
      copyText(xt.getSelection());
      xt.clearSelection();
    }
    else if (ev.shiftKey && !ev.ctrlKey && !ev.altKey && !ev.metaKey && ev.key === 'Insert') pasteInto();
    else done = false;
    if (done) { ev.preventDefault(); ev.stopPropagation(); }
  }, true);

  function cycleTab(d) {
    if (tabs.length < 2) return;
    const i = tabs.indexOf(active);
    showTab(tabs[(i + d + tabs.length) % tabs.length]);
  }

  // ---------- file sidebar ----------
  const FOLDER_SVG = '<svg viewBox="0 0 16 16" width="15" height="15"><path fill="#DCB67A" d="M1.5 3.5A1 1 0 0 1 2.5 2.5h3.6l1.5 1.5h5.9a1 1 0 0 1 1 1v7.5a1 1 0 0 1-1 1H2.5a1 1 0 0 1-1-1z"/></svg>';
  const FILE_SVG = '<svg viewBox="0 0 16 16" width="15" height="15"><path fill="none" stroke="currentColor" stroke-opacity=".6" d="M3.5 1.5h6l3 3v10h-9z M9.5 1.5v3h3"/></svg>';
  const CHEV = '<svg viewBox="0 0 10 10"><path d="M3.5 2l3 3-3 3"/></svg>';
  const PIN_SVG = '<svg class="pin" viewBox="0 0 12 12"><path d="M7.6 1.5l2.9 2.9-1.4.5-1.9 1.9.2 2.4-.9.9-2-2-2.6 2.6M3.3 4.4l.9-.9 2.4.2 1.9-1.9z"/></svg>';
  const KIND_SVG = {
    drive: '<svg viewBox="0 0 16 16" width="15" height="15"><rect x="1.5" y="5" width="13" height="6.5" rx="1.5" fill="none" stroke="currentColor" stroke-opacity=".7"/><circle cx="12" cy="8.3" r=".9" fill="#3b8eea"/></svg>',
    pc: '<svg viewBox="0 0 16 16" width="15" height="15"><rect x="1.5" y="2.5" width="13" height="8.5" rx="1" fill="none" stroke="currentColor" stroke-opacity=".7"/><path d="M5.5 13.5h5M8 11v2.5" stroke="currentColor" stroke-opacity=".7"/></svg>',
    cloud: '<svg viewBox="0 0 16 16" width="15" height="15"><path fill="#3b8eea" d="M4.5 12.5a3 3 0 0 1-.4-6 4 4 0 0 1 7.6-.9 3 3 0 0 1 .8 6.9z"/></svg>',
    home: '<svg viewBox="0 0 16 16" width="15" height="15"><path fill="none" stroke="currentColor" stroke-opacity=".75" d="M2.5 7.5 8 2.5l5.5 5M4 6.5v7h8v-7"/></svg>',
  };

  // On Windows, rows show the icons File Explorer shows (shell_icon). Files of
  // one type share an icon, except the types that carry their own; plain
  // folders share the usual folder icon.
  const OWN_ICON = new Set(['exe', 'lnk', 'ico', 'url', 'cur', 'ani', 'scr', 'cpl', 'msc', 'appref-ms', 'website']);
  const icons = { done: new Map(), pending: new Map(), queue: [], busy: 0 };
  const shellIcons = () => isWin && !!T;
  function iconKey(e) {
    if (e.icon || e.kind) return e.icon || e.path;
    if (e.dir) return e.special ? e.path : '::folder';
    const ext = /\.([^.\\/]+)$/.exec(e.name)?.[1].toLowerCase() || '';
    return ext && !OWN_ICON.has(ext) ? `.${ext}` : e.path;
  }
  function pumpIcons() {
    while (icons.busy < 4 && icons.queue.length) {
      icons.busy++;
      icons.queue.shift()().finally(() => { icons.busy--; pumpIcons(); });
    }
  }
  function loadIcon(key, path) {
    if (!icons.pending.has(key)) {
      icons.pending.set(key, new Promise((resolve) => {
        icons.queue.push(async () => {
          let url = null;
          try { url = await invoke('shell_icon', { path, size: Math.round(16 * Math.max(1, devicePixelRatio || 1)) }); } catch {}
          icons.done.set(key, url);
          resolve(url);
        });
        pumpIcons();
      }));
    }
    return icons.pending.get(key);
  }
  function iconEl(e, fallback) {
    const ic = h('span', 'ic');
    const key = shellIcons() ? iconKey(e) : null;
    const img = (url) => `<img src="${url}" alt="" draggable="false">`;
    const hit = key && icons.done.get(key);
    ic.innerHTML = hit ? img(hit) : fallback;
    if (key && !icons.done.has(key)) loadIcon(key, key === '::folder' ? key : e.icon || e.path).then((url) => { if (url) ic.innerHTML = img(url); });
    return ic;
  }
  const normPath = (p) => { const t = String(p || '').replace(/[\\/]+$/, ''); return isWin ? t.toLowerCase() : t; };
  function selectRow(container, row) {
    $$('.node.sel', container).forEach((n) => n.classList.remove('sel'));
    if (!row) return;
    row.classList.add('sel');
    row.scrollIntoView({ block: 'nearest' });
  }

  // The sidebar, laid out like File Explorer's (and Winfinder's) navigation
  // pane: the home folder, OneDrive, the folders pinned to Quick Access, then
  // This PC and its drives. A click opens a folder in place (its folders, then
  // its files); following the terminal opens the tree down to its folder.
  const navEl = $('#nav');
  const PC = '::pc';
  const PC_ICON = 'shell:::{20D04FE0-3AEA-1069-A2D8-08002B30309D}';
  const HOME_ICON = 'shell:::{f874310e-b6b7-47dc-bc84-b9e6b38f5903}';
  const LINUX = '::linux';
  const LINUX_ICON = 'shell:::{B2B4A4D1-2754-4140-A2EB-9A76D9D7CDC6}';
  // Rows that only group others (This PC, Linux): they open, nothing more.
  const virt = (path) => path === PC || path === LINUX;
  const SEP = () => (isWin ? '\\' : '/');
  const joinPath = (a, b) => (/[\\/]$/.test(a) ? a + b : a + SEP() + b);
  const under = (p, root) => { const a = normPath(p), r = normPath(root); return a === r || a.startsWith(r + SEP()) || (r === '' && a.startsWith('/')); };
  const nav = {
    places: null,
    open: new Set((Array.isArray(settings.navOpen) ? settings.navOpen : [PC]).map(normPath)),
    auto: new Set(), // opened to show the terminal's folder; closed again when it moves
    async load() {
      try { this.places = await invoke('places'); } catch { this.places = null; }
      await this.render();
    },
    isOpen(path) { const k = normPath(path); return this.open.has(k) || this.auto.has(k); },
    async render(scrollToActive = false) {
      const P = this.places;
      if (!P) return;
      const frag = document.createDocumentFragment();
      const shellRow = (p, kind, pinned = false) => this.add(frag, { path: p.path, name: p.label, kind, icon: p.path, shell: true }, 0, { flat: true, pinned, top: p.path });
      // As in Explorer: Home and Gallery, OneDrive, the Quick Access pins,
      // then This PC, Network and Linux.
      await this.add(frag, { path: P.home, name: P.home_label || baseName(P.home), kind: 'home', icon: isWin ? HOME_ICON : undefined, dir: true }, 0, { flat: true, top: P.home });
      if (P.gallery) await shellRow(P.gallery, 'gallery');
      for (const c of P.cloud || []) await this.add(frag, { path: c.path, name: c.label, kind: 'cloud', dir: true }, 0, { top: c.path });
      if (P.pinned?.length) {
        frag.appendChild(h('div', 'nav-sep'));
        for (const f of P.pinned) {
          if (f.shell) await shellRow(f, 'pin', true);
          else await this.add(frag, { path: f.path, name: f.label, kind: 'pin', dir: true }, 0, { flat: true, pinned: true, top: f.path });
        }
      }
      frag.appendChild(h('div', 'nav-sep'));
      await this.add(frag, { path: PC, name: P.pc || '本機', kind: 'pc', icon: PC_ICON, dir: true }, 0);
      if (this.isOpen(PC)) for (const d of P.drives || []) await this.add(frag, { path: d.path, name: d.label, kind: 'drive', dir: true }, 1, { top: d.path });
      if (P.network) await shellRow(P.network, 'network');
      if (P.linux) {
        await this.add(frag, { path: LINUX, name: P.linux.label, kind: 'linux', icon: LINUX_ICON, dir: true }, 0);
        // The penguin for each distribution: asking for its own icon would start it.
        if (this.isOpen(LINUX)) for (const d of P.distros || []) await this.add(frag, { path: d.path, name: d.label, kind: 'linux', icon: LINUX_ICON, dir: true }, 1, { top: d.path });
      }
      const scroll = navEl.scrollTop;
      const sel = $('.node.sel', navEl)?.dataset.path;
      navEl.textContent = '';
      navEl.appendChild(frag);
      navEl.scrollTop = scroll;
      if (sel) $$('.node', navEl).find((n) => n.dataset.path === sel)?.classList.add('sel');
      this.mark();
      if (scrollToActive) $('.node.active', navEl)?.scrollIntoView({ block: 'nearest' });
    },
    async add(container, e, depth, opts = {}) {
      const open = e.dir && this.isOpen(e.path);
      const row = h('div', `node${e.dir ? ' dir' : ''}${e.hidden ? ' hid' : ''}${open ? ' open' : ''}${opts.flat ? ' flat' : ''}`);
      row.setAttribute('role', 'treeitem');
      row.dataset.path = e.path;
      row.dataset.top = normPath(opts.top || '');
      row.style.paddingLeft = `${4 + depth * 14}px`;
      row.title = virt(e.path) || e.shell ? e.name : e.dir ? e.path : `${e.path}\n${fmtSize(e.size)}${e.modified ? ` · ${new Date(e.modified * 1000).toLocaleString()}` : ''}`;
      const tw = h('span', `tw${e.dir ? '' : ' none'}`);
      tw.innerHTML = CHEV;
      row.appendChild(tw);
      row.appendChild(iconEl(e, KIND_SVG[e.kind] || (e.dir ? FOLDER_SVG : FILE_SVG)));
      row.appendChild(h('span', 'nm', e.name));
      if (opts.pinned) row.insertAdjacentHTML('beforeend', PIN_SVG);
      row._entry = e;
      container.appendChild(row);
      if (!open || virt(e.path)) return;
      let kids;
      try { kids = await side.list(e.path); } catch (err) {
        container.appendChild(Object.assign(h('div', 'tree-msg', `無法讀取：${err}`), { style: `padding-left:${22 + (depth + 1) * 14}px` }));
        return;
      }
      if (!kids.length) container.appendChild(Object.assign(h('div', 'tree-msg', '（空的）'), { style: `padding-left:${22 + (depth + 1) * 14}px` }));
      for (const k of kids) await this.add(container, k, depth + 1, { top: opts.top });
    },
    toggle(path) {
      const k = normPath(path);
      if (this.isOpen(path)) { this.open.delete(k); this.auto.delete(k); } else this.open.add(k);
      settings.navOpen = [...this.open];
      save();
      this.render();
    },
    // Opens the tree down to `path`, under the closest place that holds it
    // (a pinned folder, OneDrive, home, or its drive under This PC).
    reveal(path) {
      const P = this.places;
      this.auto.clear();
      if (P && path) {
        const best = (list) => list.filter((r) => under(path, r)).sort((x, y) => normPath(y).length - normPath(x).length)[0];
        let root = best([P.home, ...(P.cloud || []).map((c) => c.path), ...(P.pinned || []).filter((f) => !f.shell).map((f) => f.path)]);
        if (!root && (root = best((P.drives || []).map((d) => d.path)))) this.auto.add(PC);
        if (!root && (root = best((P.distros || []).map((d) => d.path)))) this.auto.add(LINUX);
        this.top = normPath(root || '');
        if (root) {
          let cur = root;
          this.auto.add(normPath(cur));
          const rest = path.slice(root.replace(/[\\/]+$/, '').length).split(/[\\/]+/).filter(Boolean);
          for (const part of rest) { cur = joinPath(cur, part); this.auto.add(normPath(cur)); }
          side.cache.delete(path); // show what is there now
        }
      }
      return this.render(true);
    },
    // The terminal's folder is highlighted, as Explorer highlights the open one.
    // Only one row, the one the tree was opened down to, when it is there.
    mark() {
      const r = normPath(side.root);
      const rows = $$('.node', navEl);
      rows.forEach((n) => n.classList.remove('active'));
      const hits = rows.filter((n) => !virt(n.dataset.path) && normPath(n.dataset.path) === r);
      (hits.find((n) => n.dataset.top === this.top) || hits[0])?.classList.add('active');
    },
  };

  const side = {
    root: '', // the terminal's folder the sidebar follows
    cache: new Map(), // folder -> entries
    async list(path) {
      if (!this.cache.has(path)) this.cache.set(path, await invoke('list_dir', { path, showHidden: !!settings.showHidden }));
      return this.cache.get(path);
    },
    setRoot(path) {
      if (!path || path === this.root) return;
      this.root = path;
      if (nav.places) nav.reveal(path);
    },
    refresh() { this.cache.clear(); nav.load(); },
  };
  function fmtSize(n) {
    if (n < 1024) return `${n} B`;
    const u = ['KB', 'MB', 'GB', 'TB'];
    let i = -1;
    do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1);
    return `${n.toFixed(n < 10 ? 1 : 0)} ${u[i]}`;
  }

  // Runs the folder's `cd` in the focused pane.
  function cdHere(path) {
    const p = focusPane();
    if (!p?.alive) return;
    sendText(p, cdCommand(path, shellKind(p.profile)) + '\r');
    focusTerm(p);
  }
  function insertPath(paths, pane = focusPane()) {
    if (!pane?.alive) return;
    if (pane.launcher) { pane.xt.paste(paths.map((p) => mentionPath(p, pane)).join(' ') + ' '); focusTerm(pane); return; }
    const kind = shellKind(pane.profile);
    sendText(pane, paths.map((p) => quotePath(p, kind)).join(' ') + ' ');
    focusTerm(pane);
  }

  const openFile = (path) => invoke('open_path', { path }).catch((err) => toast('無法開啟', String(err)));
  navEl.addEventListener('click', (ev) => {
    const row = ev.target.closest('.node');
    if (!row || dragState.moved) return;
    selectRow(navEl, row);
    if (row._entry.dir && ev.detail === 1) nav.toggle(row.dataset.path);
  });
  navEl.addEventListener('dblclick', (ev) => {
    const row = ev.target.closest('.node');
    if (!row || virt(row.dataset.path) || ev.target.closest('.tw')) return;
    row._entry.dir ? cdHere(row.dataset.path) : openEntry(row.dataset.path); // shell places open in Explorer
  });
  navEl.addEventListener('keydown', (ev) => {
    const rows = $$('.node', navEl);
    const cur = $('.node.sel', navEl) || $$('.node.active', navEl).pop();
    const i = rows.indexOf(cur);
    const path = cur?.dataset.path;
    const dir = cur?._entry.dir;
    if (ev.key === 'ArrowDown') selectRow(navEl, rows[Math.min(rows.length - 1, i + 1)]);
    else if (ev.key === 'ArrowUp') selectRow(navEl, rows[Math.max(0, i - 1)]);
    else if (ev.key === 'ArrowRight' && dir && !nav.isOpen(path)) nav.toggle(path);
    else if (ev.key === 'ArrowLeft' && dir && nav.isOpen(path)) nav.toggle(path);
    else if (ev.key === 'Enter' && cur && !virt(path)) dir ? cdHere(path) : openEntry(path);
    else return;
    ev.preventDefault();
  });

  const entryMenu = (container) => (ev) => {
    ev.preventDefault();
    const row = ev.target.closest('.node');
    if (row && (virt(row.dataset.path) || row._entry.shell)) return;
    if (!row && !side.root) return;
    const e = row?._entry || { path: side.root, dir: true, name: baseName(side.root) };
    if (row) selectRow(container, row);
    const pane = focusPane();
    showMenu(ev.clientX, ev.clientY, [
      ...(e.dir ? [
        { label: '在終端機切換到此資料夾', key: '按兩下', disabled: !pane?.alive, run: () => cdHere(e.path) },
        { label: '在新分頁開啟', run: () => newTab({ cwd: e.path }) },
        ...assistants.map((a) => ({ label: `${AI[a.id].icon} 在此開 ${AI[a.id].name}`, run: () => openAssistant(a.id, { cwd: e.path }) })),
        { label: '在向右分割的窗格開啟', disabled: !pane, run: () => split('row', pane, { cwd: e.path }) },
        '-',
      ] : [
        ...(isMd(e.path) ? [
          { label: '預覽', key: settings.mdPreview ? '按兩下' : '', run: () => openMd(e.path) },
          { label: '用預設程式開啟', key: settings.mdPreview ? '' : '按兩下', run: () => openFile(e.path) },
        ] : [{ label: '開啟', key: '按兩下', run: () => openFile(e.path) }]),
        '-',
      ]),
      { label: '把路徑貼到終端機', disabled: !pane?.alive, run: () => insertPath([e.path]) },
      ...assistants.map((a) => ({
        label: `${AI[a.id].icon} 加入 ${AI[a.id].name} 對話（@）`, disabled: !assistantPane(a.id),
        run: () => { const t = assistantPane(a.id); if (t) { if (t.tab !== active) showTab(t.tab); setFocus(t); insertPath([e.path], t); } },
      })),
      { label: '拷貝路徑', run: () => copyText(e.path) },
      { label: '拷貝名稱', run: () => copyText(e.name || baseName(e.path)) },
      { label: isWin ? '在檔案總管中顯示' : '在檔案管理員中顯示', run: () => invoke('reveal', { path: e.path }).catch(() => {}) },
      '-',
      { label: '重新整理', run: () => side.refresh() },
    ]);
  };
  navEl.addEventListener('contextmenu', entryMenu(navEl));

  // Drag a file or folder from the sidebar onto a pane: its path is typed there.
  const ghost = $('#drag-ghost');
  const dragState = { row: null, x: 0, y: 0, moved: false, over: null };
  const dragStart = (ev) => {
    const row = ev.target.closest('.node');
    if (ev.button !== 0 || !row || virt(row.dataset.path) || row._entry.shell || ev.target.closest('.tw')) return;
    Object.assign(dragState, { row, x: ev.clientX, y: ev.clientY, moved: false, over: null });
  };
  navEl.addEventListener('pointerdown', dragStart);
  window.addEventListener('pointermove', (ev) => {
    const d = dragState;
    if (!d.row) return;
    if (!d.moved && Math.hypot(ev.clientX - d.x, ev.clientY - d.y) < 6) return;
    if (!d.moved) { d.moved = true; ghost.textContent = d.row._entry.name; ghost.hidden = false; }
    ghost.style.left = `${ev.clientX + 12}px`;
    ghost.style.top = `${ev.clientY + 8}px`;
    const paneEl = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.pane');
    if (d.over !== paneEl) { d.over?.classList.remove('drop'); paneEl?.classList.add('drop'); d.over = paneEl; }
  });
  window.addEventListener('pointerup', () => {
    const d = dragState;
    if (!d.row) return;
    if (d.moved && d.over) {
      const pane = [...panes.values()].find((p) => p.el === d.over);
      if (pane) { setFocus(pane); insertPath([d.row._entry.path], pane); }
    }
    d.over?.classList.remove('drop');
    ghost.hidden = true;
    d.row = null;
    setTimeout(() => { d.moved = false; }, 0);
  });

  $('#side-refresh').addEventListener('click', () => side.refresh());
  $('#side-hidden').addEventListener('click', () => { settings.showHidden = !settings.showHidden; save(); syncSideButtons(); side.refresh(); });
  $('#side-follow').addEventListener('click', () => {
    settings.follow = !settings.follow; save(); syncSideButtons();
    if (settings.follow && focusPane()?.cwd) side.setRoot(focusPane().cwd);
  });
  function syncSideButtons() {
    $('#side-hidden').classList.toggle('on', !!settings.showHidden);
    $('#side-follow').classList.toggle('on', !!settings.follow);
  }
  function toggleSidebar(on = !settings.sidebar) {
    settings.sidebar = on;
    save();
    applySettings();
  }
  // The sidebar's width: drag its edge.
  $('#side-resizer').addEventListener('pointerdown', (ev) => {
    const el = ev.currentTarget;
    el.setPointerCapture(ev.pointerId);
    el.classList.add('drag');
    const move = (e) => {
      settings.sideWidth = Math.max(140, Math.min(innerWidth * 0.6, e.clientX));
      document.documentElement.style.setProperty('--side-w', `${settings.sideWidth}px`);
    };
    const up = () => { el.classList.remove('drag'); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); save(); };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  });

  // Files dropped from File Explorer: their paths are typed in the pane under the pointer;
  // a folder dropped on the sidebar becomes its root.
  T?.webview?.getCurrentWebview?.().onDragDropEvent?.((e) => {
    const { type, position, paths } = e.payload;
    const at = position ? document.elementFromPoint(position.x / devicePixelRatio, position.y / devicePixelRatio) : null;
    const paneEl = at?.closest('.pane');
    $$('.pane.drop').forEach((el) => el !== paneEl && el.classList.remove('drop'));
    if (type === 'over' || type === 'enter') paneEl?.classList.add('drop');
    if (type === 'drop' && paths?.length) {
      paneEl?.classList.remove('drop');
      const pane = [...panes.values()].find((p) => p.el === paneEl);
      if (pane) { setFocus(pane); insertPath(paths, pane); }
      else if (at?.closest('#sidebar')) invoke('list_dir', { path: paths[0], showHidden: false }).then(() => side.setRoot(paths[0])).catch(() => {});
    }
    if (type === 'leave') $$('.pane.drop').forEach((el) => el.classList.remove('drop'));
  });

  // ---------- settings ----------
  let backdropShown = 'none'; // what the window has now (the window starts with none)

  // The desktop wallpaper as the window's background (settings → 外觀).
  // Read again when it changes (checked when the window gets the focus).
  let wallKey = '';
  let wallUrl = '';
  let wallLoading = null;
  function loadWallpaper() {
    if (wallLoading) return wallLoading;
    wallLoading = (async () => {
      try {
        const info = await invoke('wallpaper_info');
        const key = `${info.path}|${info.modified}`;
        if (key === wallKey) return;
        const data = await invoke('read_wallpaper');
        const bytes = new Uint8Array(data instanceof ArrayBuffer ? data : Array.isArray(data) ? data : data.buffer || []);
        const sig = (b) => bytes.length > b.length && b.every((v, i) => bytes[i] === v);
        const type = sig([0x89, 0x50, 0x4e, 0x47]) ? 'image/png' : sig([0x42, 0x4d]) ? 'image/bmp' : sig([0x52, 0x49, 0x46, 0x46]) ? 'image/webp' : 'image/jpeg';
        const url = URL.createObjectURL(new Blob([bytes], { type }));
        if (wallUrl) URL.revokeObjectURL(wallUrl);
        wallUrl = url;
        wallKey = key;
        document.documentElement.style.setProperty('--wall', `url("${url}")`);
      } catch (err) {
        if (wallKey !== 'error') toast('無法使用目前桌布', String(err));
        wallKey = 'error';
      } finally {
        wallLoading = null;
      }
    })();
    return wallLoading;
  }
  function applySettings() {
    const root = document.documentElement;
    const s = scheme();
    root.classList.toggle('light', !!s.light);
    root.classList.toggle('glass', glass());
    root.classList.toggle('wall', settings.backdrop === 'wallpaper');
    const op = Math.max(0, Math.min(100, Number(settings.bgOpacity) || 0)) / 100;
    root.style.setProperty('--bg', glass() ? withAlpha(s.background, op) : s.background);
    // The toolbar and sidebar follow the same opacity, a little less see-through.
    if (glass()) root.style.setProperty('--chrome', withAlpha(s.light ? '#f3f3f3' : '#1b1b1f', Math.min(1, 0.15 + op * 0.9)));
    else root.style.removeProperty('--chrome');
    const effect = settings.backdrop === 'mica' || settings.backdrop === 'acrylic' ? settings.backdrop : 'none';
    if (backdropShown !== effect && T) {
      backdropShown = effect;
      invoke('set_backdrop', { kind: effect }).catch((err) => toast('無法套用背景效果', String(err)));
    }
    if (settings.backdrop === 'wallpaper') loadWallpaper();
    root.style.setProperty('--fg', s.foreground);
    root.style.setProperty('--ui-scale', String((Number(settings.uiScale) || 100) / 100));
    root.style.setProperty('--side-w', `${settings.sideWidth}px`);
    root.style.setProperty('--md-w', `${settings.mdWidth}px`);
    document.body.classList.toggle('no-side', !settings.sidebar);
    appWindow?.setTheme?.(s.light ? 'light' : 'dark').catch?.(() => {});
    const opts = termOptions();
    for (const p of panes.values()) {
      if (!p.xt) continue;
      for (const [k, v] of Object.entries(opts)) if (k !== 'scrollback' || p.xt.options.scrollback !== v) p.xt.options[k] = v;
      p.host.style.padding = hostPadding();
      setGpu(p, settings.gpu);
      fitPane(p);
    }
    syncSideButtons();
    updatePreview();
    // A font loaded later changes the cell size: measure again.
    document.fonts?.load(`${opts.fontSize}px ${opts.fontFamily}`).then(() => {
      for (const p of panes.values()) if (p.xt) { p.xt.options.fontFamily = opts.fontFamily; fitPane(p); }
    }).catch(() => {});
  }
  function updatePreview() {
    const el = $('#font-preview');
    const o = termOptions();
    Object.assign(el.style, {
      fontFamily: o.fontFamily, fontSize: `${o.fontSize}px`, lineHeight: String(o.lineHeight), letterSpacing: `${o.letterSpacing}px`,
      fontWeight: o.fontWeight, background: scheme().background, color: scheme().foreground,
    });
  }

  let fontList = null;
  async function fillFontSelects() {
    if (!fontList) fontList = await invoke('fonts').catch(() => []);
    const fam = $('#s-fontFamily');
    const shown = fontList.filter((f) => settings.allFonts || f.mono).map((f) => f.family);
    if (!shown.includes(settings.fontFamily)) shown.unshift(settings.fontFamily);
    fam.textContent = '';
    for (const name of shown) {
      const o = h('option', '', name);
      o.value = name;
      o.style.fontFamily = JSON.stringify(name);
      fam.appendChild(o);
    }
    fam.value = settings.fontFamily;
    const cjk = $('#s-cjkFont');
    const CJK = /JhengHei|YaHei|Ming|Hei|Kai|Song|Gothic|Mincho|Meiryo|Yu |CJK|Noto Sans (TC|SC|JP|KR|HK)|Sarasa|Source Han|思源|微軟|標楷|新細明|蘋方|PingFang|Iosevka|LXGW|霞鶩/i;
    const cjkNames = fontList.map((f) => f.family).filter((n) => CJK.test(n));
    cjk.textContent = '';
    cjk.appendChild(Object.assign(h('option', '', '自動（Microsoft JhengHei）'), { value: '' }));
    for (const n of [...new Set([settings.cjkFont, ...cjkNames].filter(Boolean))]) cjk.appendChild(Object.assign(h('option', '', n), { value: n }));
    cjk.value = settings.cjkFont;
  }

  function fillOtherSelects() {
    const sch = $('#s-scheme');
    sch.textContent = '';
    for (const [id, s] of Object.entries(SCHEMES)) sch.appendChild(Object.assign(h('option', '', s.name), { value: id }));
    const prof = $('#s-profile');
    prof.textContent = '';
    for (const p of profiles) prof.appendChild(Object.assign(h('option', '', p.name), { value: p.id }));
  }

  function bindSettings() {
    for (const el of $$('[id^="s-"]', $('#settings'))) {
      const key = el.id.slice(2);
      if (!(key in DEFAULTS)) continue;
      const read = () => (el.type === 'checkbox' ? el.checked : el.type === 'range' || el.type === 'number' ? Number(el.value) : el.value);
      el.addEventListener(el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input', () => {
        settings[key] = read();
        save();
        showOutputs();
        if (key === 'allFonts') fillFontSelects();
        applySettings();
      });
    }
    $('#s-reset').addEventListener('click', () => {
      if (!confirm('把所有設定還原成預設值？')) return;
      settings = { ...DEFAULTS };
      save();
      loadSettingsUi();
      fillFontSelects();
      applySettings();
    });
    for (const b of $$('#settings-nav button')) {
      b.addEventListener('click', () => {
        $$('#settings-nav button').forEach((x) => x.classList.toggle('on', x === b));
        $$('.pages section').forEach((s) => s.classList.toggle('on', s.dataset.page === b.dataset.page));
      });
    }
    $('#settings-close').addEventListener('click', closeSettings);
    $('#settings').addEventListener('mousedown', (ev) => { if (ev.target.id === 'settings') closeSettings(); });
  }
  function loadSettingsUi() {
    for (const el of $$('[id^="s-"]', $('#settings'))) {
      const key = el.id.slice(2);
      if (!(key in settings)) continue;
      if (el.type === 'checkbox') el.checked = !!settings[key];
      else el.value = settings[key];
    }
    showOutputs();
  }
  function showOutputs() {
    const fmt = { fontSize: (v) => `${v} px`, lineHeight: (v) => Number(v).toFixed(2), letterSpacing: (v) => `${v} px`, padding: (v) => `${v} px`, bottomRows: (v) => `${v} 行`, bgOpacity: (v) => `${v}%`, uiScale: (v) => `${v}%` };
    for (const o of $$('output', $('#settings'))) {
      const key = o.htmlFor.value.slice(2);
      o.textContent = (fmt[key] || String)(settings[key]);
    }
    $('#s-defaultDir-here').disabled = !focusPane()?.cwd;
  }
  async function openSettings(page) {
    hideMenu();
    loadSettingsUi();
    renderLayoutSettings();
    $('#settings').hidden = false;
    if (page) $(`#settings-nav button[data-page="${page}"]`)?.click();
    updatePreview();
    await fillFontSelects();
  }
  function closeSettings() {
    $('#settings').hidden = true;
    focusTerm();
  }

  // ---------- updates ----------
  const toastEl = $('#toast');
  function toast(title, body, actions = [{ label: '關閉' }]) {
    toastEl.textContent = '';
    toastEl.appendChild(h('div', 't', title));
    if (body) toastEl.appendChild(h('div', 'b', body));
    const acts = h('div', 'acts');
    for (const a of actions) {
      const b = h('button', a.primary ? 'primary' : '', a.label);
      b.addEventListener('click', () => { if (!a.keep) toastEl.hidden = true; a.run?.(); });
      acts.appendChild(b);
    }
    toastEl.appendChild(acts);
    toastEl.hidden = false;
  }
  async function checkUpdate(manual) {
    const status = $('#update-status');
    if (manual) status.textContent = '正在檢查…';
    try {
      const u = await invoke('check_update');
      if (!u) { if (manual) status.textContent = `已是最新版本（${info.version}）。`; return; }
      if (manual) status.textContent = `有新版本 ${u.version}。`;
      toast(`有新版本 ${u.version}`, `目前版本 ${u.current}${u.notes ? `\n\n${u.notes}` : ''}`, [
        { label: '稍後' },
        { label: '更新並重新啟動', primary: true, keep: true, run: installUpdate },
      ]);
    } catch (err) {
      if (manual) status.textContent = `無法檢查更新：${err}`;
    }
  }
  async function installUpdate() {
    toastEl.textContent = '';
    toastEl.appendChild(h('div', 't', '正在下載更新…'));
    const bar = h('progress');
    toastEl.appendChild(bar);
    const off = await listen('update-progress', (e) => {
      const [got, total] = e.payload;
      if (total) { bar.max = total; bar.value = got; }
    });
    try {
      await invoke('install_update');
    } catch (err) {
      off?.();
      toast('更新失敗', String(err));
    }
  }
  $('#check-update').addEventListener('click', () => checkUpdate(true));
  $('#s-defaultDir-here').addEventListener('click', () => {
    const cwd = focusPane()?.cwd;
    if (!cwd) return;
    settings.defaultDir = cwd;
    save();
    $('#s-defaultDir').value = cwd;
  });

  // ---------- layouts and session ----------
  // A layout is the tabs with their splits, and each pane's shell, folder,
  // assistant and (for saved layouts) a command to run once it has started.
  // Saved layouts open from the ▾ menu; the last session's layout is kept
  // in localStorage and reopened at start (settings → 操作).
  const SESSION_KEY = 'winky.session.v1';
  const paneOf = (el) => [...panes.values()].find((p) => p.el === el);
  function snapNode(el) {
    if (el.classList.contains('pane')) {
      const p = paneOf(el);
      return { flex: el.style.flex, pane: { profile: p.profile, launcher: p.launcher || null, cwd: p.cwd || null, cmd: p.startCmd || '' } };
    }
    const [a, b] = [...el.children].filter((c) => !c.classList.contains('divider'));
    return { flex: el.style.flex, split: el.classList.contains('row') ? 'row' : 'col', a: snapNode(a), b: snapNode(b) };
  }
  function snapshot() {
    const list = tabs.filter((t) => t.root.firstElementChild);
    return {
      active: Math.max(0, list.indexOf(active)),
      tabs: list.map((t) => ({
        focus: Math.max(0, panesIn(t).indexOf(t.focus)), root: snapNode(t.root.firstElementChild),
        ...(t.name ? { name: t.name } : {}), ...(t.locked ? { locked: true } : {}),
      })),
    };
  }
  function buildNode(tab, node, made) {
    if (node.pane) {
      const pr = profiles.some((p) => p.id === node.pane.profile) ? node.pane.profile : defaultProfile();
      const p = createPane(tab, { profile: pr, launcher: node.pane.launcher, cwd: node.pane.cwd });
      p.startCmd = node.pane.cmd || '';
      p.el.style.flex = node.flex || '1 1 0';
      made.push(p);
      return p.el;
    }
    const box = h('div', `split ${node.split === 'col' ? 'col' : 'row'}`);
    box.style.flex = node.flex || '1 1 0';
    const divider = h('div', 'divider');
    box.append(buildNode(tab, node.a, made), divider, buildNode(tab, node.b, made));
    attachDivider(divider, box, node.split === 'col' ? 'col' : 'row');
    return box;
  }
  // Opens the layout's tabs after the ones open now. `run`: start each
  // pane's command (saved layouts; a restored session runs nothing).
  function openLayout(layout, { run = true } = {}) {
    const opened = [];
    for (const t of layout?.tabs || []) {
      const tab = { id: ++seq, root: h('div', 'tabroot'), focus: null, title: '', name: String(t.name || ''), locked: !!t.locked };
      panesEl.appendChild(tab.root);
      tabs.push(tab);
      const made = [];
      tab.root.appendChild(buildNode(tab, t.root, made));
      tab.root.classList.toggle('multi', made.length > 1);
      if (!run) made.forEach((p) => { p.startCmd = ''; });
      // Each tab is shown while its terminals open, so they measure their size.
      showTab(tab);
      made.forEach(startPane);
      setFocus(made[t.focus] || made[0]);
      opened.push(tab);
    }
    const show = opened[layout?.active] || opened[0];
    if (show) showTab(show);
    return opened.length;
  }
  // A pane's command, typed once its shell shows its first prompt (or after
  // a few seconds, for shells that don't mark their prompt).
  function runStartCmd(pane) {
    const cmd = pane.startCmd;
    if (!cmd || !pane.alive || pane.launcher) return;
    pane.startCmd = '';
    pane.savedCmd = cmd; // kept for "save layout"
    sendText(pane, cmd + '\r');
  }
  function saveSession() {
    try {
      if (settings.restoreSession) localStorage.setItem(SESSION_KEY, JSON.stringify(snapshot()));
      else localStorage.removeItem(SESSION_KEY);
    } catch {}
  }
  setInterval(saveSession, 15000);
  window.addEventListener('beforeunload', saveSession);
  function lastSession() {
    try { return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch { return null; }
  }
  function saveLayoutAs() {
    const snap = snapshot();
    // A pane keeps the command it was opened with from a layout.
    const fill = (n, list) => { if (n.pane) { const p = list.shift(); n.pane.cmd = p?.savedCmd || p?.startCmd || ''; } else { fill(n.a, list); fill(n.b, list); } };
    snap.tabs.forEach((t, i) => fill(t.root, panesIn(tabs.filter((x) => x.root.firstElementChild)[i])));
    const name = prompt('配置名稱：', `配置 ${(settings.layouts || []).length + 1}`);
    if (!name?.trim()) return;
    settings.layouts = [...(settings.layouts || []).filter((l) => l.name !== name.trim()), { name: name.trim(), ...snap }];
    save();
    toast('已儲存配置', `「${name.trim()}」：${snap.tabs.length} 個分頁。到「設定 → 配置」可以為每個窗格設定啟動時執行的指令。`);
  }
  function layoutMenuItems() {
    return [
      ...(settings.layouts || []).map((l) => ({ label: `▦ ${l.name}`, run: () => openLayout(l) })),
      { label: '儲存目前的分頁為配置…', run: saveLayoutAs },
    ];
  }
  // Settings → 配置: rename, delete, and each pane's command.
  function renderLayoutSettings() {
    const box = $('#layout-list');
    if (!box) return;
    box.textContent = '';
    const list = settings.layouts || [];
    if (!list.length) box.appendChild(h('p', 'muted', '還沒有配置。在 ▾ 選單選「儲存目前的分頁為配置…」。'));
    list.forEach((l, li) => {
      const card = h('div', 'layout-card');
      const head = h('div', 'layout-head');
      const name = Object.assign(h('input'), { value: l.name, spellcheck: false });
      name.addEventListener('change', () => { l.name = name.value.trim() || l.name; save(); });
      const open = h('button', '', '開啟');
      open.addEventListener('click', () => { closeSettings(); openLayout(l); });
      const del = h('button', 'danger', '刪除');
      del.addEventListener('click', () => { if (confirm(`刪除配置「${l.name}」？`)) { settings.layouts.splice(li, 1); save(); renderLayoutSettings(); } });
      head.append(name, open, del);
      card.appendChild(head);
      l.tabs.forEach((t, ti) => {
        const panesOf = [];
        const walk = (n) => (n.pane ? panesOf.push(n.pane) : (walk(n.a), walk(n.b)));
        walk(t.root);
        panesOf.forEach((p, pi) => {
          const row = h('label', 'row layout-pane');
          const what = p.launcher ? AI[p.launcher].name : profileOf(p.profile).name;
          row.appendChild(h('span', 'muted', `分頁 ${ti + 1}${panesOf.length > 1 ? ` · 窗格 ${pi + 1}` : ''}：${what}${p.cwd ? ` — ${p.cwd}` : ''}`));
          if (!p.launcher) {
            const cmd = Object.assign(h('input'), { value: p.cmd || '', placeholder: '啟動後執行的指令（可留空），例如 npm run dev', spellcheck: false });
            cmd.addEventListener('change', () => { p.cmd = cmd.value; save(); });
            row.appendChild(cmd);
          }
          card.appendChild(row);
        });
      });
      box.appendChild(card);
    });
  }

  // ---------- window ----------
  async function closeWindow() {
    if (appWindow) { try { await appWindow.destroy(); return; } catch {} try { await appWindow.close(); } catch {} }
    else window.close();
  }
  appWindow?.onCloseRequested?.((ev) => {
    const n = panes.size;
    if (settings.confirmClose && (tabs.length > 1 || n > 1) && !confirm(`要關閉 ${tabs.length} 個分頁（${n} 個終端機）嗎？`)) { ev.preventDefault(); return; }
    saveSession();
  });
  window.addEventListener('focus', () => {
    if (settings.backdrop === 'wallpaper') loadWallpaper();
    const p = focusPane();
    if (p && (p.ai === 'attention' || p.ai === 'done')) setAi(p, 'idle'); if ($('#settings').hidden && !document.activeElement?.closest?.('#sidebar, #searchbar')) focusTerm(); });

  // ---------- start ----------
  (async () => {
    try { info = await invoke('app_info'); isWin = info.os === 'windows'; } catch {}
    $('#about-version').textContent = info.version ? `版本 ${info.version}` : '';
    profiles = await invoke('profiles').catch(() => []);
    assistants = await invoke('assistants').catch(() => assistants);
    fillOtherSelects();
    bindSettings();
    applySettings();
    const start = await invoke('take_start_dir').catch(() => ({ dir: '', asked: false }));
    let dir = start.dir;
    // An administrator window (see "as administrator"): the settings of the
    // window that asked for it, a shield, and just the tab asked for.
    elevated = !!start.elevated;
    if (elevated) {
      try { Object.assign(settings, JSON.parse(start.settings || '{}')); save(); } catch {}
      applySettings();
      document.documentElement.classList.add('admin');
      $('#admin-badge').hidden = false;
    }
    // The folder to start in (settings → Shell 與啟動), unless one was asked for.
    const own = defaultDir();
    if (!start.asked && own) {
      try { await invoke('list_dir', { path: own, showHidden: false }); dir = own; }
      catch { toast('找不到啟動資料夾', `${own}\n改用家目錄。可到「設定 → Shell 與啟動」修改。`); }
    }
    side.root = dir || '';
    nav.load().then(() => side.root && nav.reveal(side.root));
    // Last time's tabs, then (when opened from Explorer) a tab in that folder.
    const restored = settings.restoreSession && !elevated ? openLayout(lastSession(), { run: false }) : 0;
    const profile = profiles.some((p) => p.id === start.profile) ? start.profile : undefined;
    if (!restored || start.asked) newTab({ cwd: dir || null, profile });
    if (settings.autoUpdate && T) setTimeout(() => checkUpdate(false), 4000);
  })();

  // ---------- a stand-in backend, so the page can be tried in a browser ----------
  function mockBackend() {
    const handlers = {};
    const emit = (name, payload) => (handlers[name] || []).forEach((cb) => cb({ payload }));
    const enc = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
    const lines = {};
    const fake = {
      '/home/demo': [['Projects', 1], ['Documents', 1], ['Downloads', 1], ['.config', 1, 1], ['notes.md', 0], ['todo.txt', 0]],
      '/home/demo/Projects': [['terminal', 1], ['website', 1], ['README.md', 0]],
      '/home/demo/Projects/terminal': [['src', 1], ['Cargo.toml', 0], ['README.md', 0]],
    };
    const prompt = (id, code) => `${code === undefined ? '' : `\x1b]133;D;${code}\x1b\\`}\x1b]133;A\x1b\\\x1b]9;9;"${lines[id].cwd}"\x1b\\\x1b[32mdemo\x1b[0m:\x1b[34m${lines[id].cwd}\x1b[0m$ \x1b]133;B\x1b\\`;
    return {
      listen: async (name, cb) => { (handlers[name] ||= []).push(cb); return () => {}; },
      invoke: async (cmd, a = {}) => {
        switch (cmd) {
          case 'app_info': return { version: '0.1.0-dev', os: window.__mockOs || 'linux', windows_build: 0 };
          case 'profiles': return [{ id: 'default', name: 'bash' }, { id: 'zsh', name: 'zsh' }];
          case 'assistants': return [{ id: 'claude', installed: true }, { id: 'codex', installed: false }];
          case 'take_start_dir': return window.__mockAdmin ? { dir: '/home/demo', asked: false, elevated: true, profile: 'zsh', settings: JSON.stringify({ fontSize: 17 }) } : { dir: '/home/demo', asked: false };
          case 'open_elevated': (window.__adminCalls ||= []).push(a); return null;
          case 'fonts': return [{ family: 'DejaVu Sans Mono', mono: true }, { family: 'Liberation Mono', mono: true }, { family: 'Noto Sans CJK TC', mono: false }];
          case 'places': return { home: '/home/demo', home_label: '常用', pc: '本機', gallery: { label: '圖庫', path: 'shell:::{e88865ea-0e1c-4e20-9aa6-edcd0212c87c}', shell: true }, network: { label: '網路', path: 'shell:::{F02C1A0D-BE21-4350-88B0-7367FC96EF3C}', shell: true }, linux: { label: 'Linux', path: '' }, distros: [{ label: 'Ubuntu', path: '/home' }], cloud: [{ label: 'OneDrive - 個人', path: '/home/demo/Documents' }], pinned: [{ label: 'Projects', path: '/home/demo/Projects', icon: 'folder' }, { label: 'Downloads', path: '/home/demo/Downloads', icon: 'download' }, { label: '資源回收筒', path: 'shell:::{645FF040-5081-101B-9F08-00AA002F954E}', shell: true }], drives: [{ label: '/', path: '/', icon: 'drive' }] };
          case 'shell_icon': return null;
          case 'file_mtime': return window.__mdMtime || 1;
          case 'read_file': {
            if (/\.(md|markdown)$/i.test(a.path)) {
              const docs = window.__mdDocs || {};
              const text = docs[a.path] ?? (a.path.endsWith('other.md') ? '# 另一份文件\n\n[回到上一份](notes.md)\n' :
                `# 本機 PC 部署檢查清單\n\n執行用的濃縮版檢查清單，完整指令見 [local-pc-deploy](other.md)。\n\n---\n\n## 0. 前置確認\n\n- [ ] Windows 10 22H2 / Windows 11，64-bit\n- [x] BIOS/UEFI 已啟用 Intel VT-x 或 AMD-V\n- [ ] 8GB RAM / 30GB 空間起（建議 16GB / SSD）\n\n## 1. 安裝環境\n\n| 項目 | 指令 |\n|---|---|\n| WSL2 | \`wsl --install\` |\n| Docker | \`winget install --exact --id Docker.DockerDesktop\` |\n\n\`\`\`powershell\ndocker version\ndocker compose version\n\`\`\`\n\n> 正式機資料從零開始，不搬開發機資料。\n\n![logo](logo.png)\n\n<script>alert(1)</script><img src=x onerror="window.__xss=1">\n\n[跳到安裝](#1-安裝環境) · [官網](https://example.com)\n`);
              return new TextEncoder().encode(text).buffer;
            }
            if (/\.png$/i.test(a.path)) {
              const c = document.createElement('canvas'); c.width = 120; c.height = 60;
              const g = c.getContext('2d'); g.fillStyle = '#22d3ee'; g.fillRect(0, 0, 120, 60);
              return await (await new Promise((r) => c.toBlob(r, 'image/png'))).arrayBuffer();
            }
            throw new Error('not found');
          }
          case 'wallpaper_info': return { path: '/mock/wallpaper.png', modified: 1 };
          case 'read_wallpaper': {
            const c = document.createElement('canvas');
            c.width = 1600; c.height = 900;
            const g = c.getContext('2d');
            const gr = g.createLinearGradient(0, 0, 1600, 900);
            gr.addColorStop(0, '#0f4c75'); gr.addColorStop(0.5, '#3282b8'); gr.addColorStop(1, '#bb86fc');
            g.fillStyle = gr; g.fillRect(0, 0, 1600, 900);
            g.fillStyle = 'rgba(255,255,255,.25)';
            for (let i = 0; i < 40; i++) { g.beginPath(); g.arc((i * 397) % 1600, (i * 211) % 900, 20 + (i % 7) * 12, 0, 7); g.fill(); }
            const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
            return await blob.arrayBuffer();
          }
          case 'parent_dir': return a.path.replace(/\/[^/]+$/, '') || '/';
          case 'list_dir':
            if (a.path !== '/' && !a.path.startsWith('/home')) throw new Error('找不到資料夾');
            return (fake[a.path] || []).filter((e) => a.showHidden || !e[2]).map(([name, dir, hid]) => ({ name, dir: !!dir, hidden: !!hid, path: `${a.path}/${name}`, size: 1234, modified: 1765000000 }));
          case 'pty_close':
            delete lines[a.id];
            return null;
          case 'pty_resize':
            if (lines[a.id]) Object.assign(lines[a.id], { cols: a.cols, rows: a.rows });
            return null;
          case 'pty_open':
            // Like a real shell, this takes a moment to start; a resize meanwhile is lost.
            await new Promise((r) => setTimeout(r, 250));
            lines[a.id] = { buf: '', cwd: a.cwd || '/home/demo', ai: a.launcher, cols: a.cols, rows: a.rows };
            window.__mockPty = lines;
            setTimeout(() => {
              if (!lines[a.id]) return;
              const greeting = a.launcher
                ? `\x1b[38;5;209m✳ Welcome to ${a.launcher === 'claude' ? 'Claude Code' : 'Codex'}\x1b[0m (preview)\r\n  cwd: ${lines[a.id].cwd}\r\n\r\n> `
                : `Welcome to Winky (browser preview)\r\n${prompt(a.id)}`;
              emit('pty-data', { id: a.id, data: enc(greeting) });
            }, 30);
            return null;
          case 'pty_write': {
            const l = lines[a.id];
            let out = '';
            for (const ch of a.data) {
              if (ch === '\r' && l.ai) {
                const ask = l.buf; l.buf = '';
                let n = 0;
                const spin = setInterval(() => {
                  emit('pty-data', { id: a.id, data: enc(`\r\x1b[K${'⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏'[n++ % 10]} Thinking… ${n}`) });
                  if (n > 40) { clearInterval(spin); emit('pty-data', { id: a.id, data: enc(`\r\x1b[K● Done: ${ask.slice(0, 40).replace(/\s+/g, ' ')}\r\n\r\n> `) }); }
                }, 100);
              } else if (ch === '\r') {
                const m = /^cd '?([^']*)'?$/.exec(l.buf.trim());
                let code = l.buf.trim() ? 0 : undefined;
                if (m) l.cwd = m[1];
                else if (l.buf.trim() === 'ls') out += '\r\n' + (fake[l.cwd] || []).map((e) => e[0]).join('  ');
                else if (l.buf.trim()) { out += `\r\n${l.buf.trim()}: command not found`; code = 127; }
                out += `\r\n${prompt(a.id, code)}`;
                l.buf = '';
              } else if (ch === '\x7f') { if (l.buf) { l.buf = l.buf.slice(0, -1); out += '\b \b'; } } else { l.buf += ch; out += ch; }
            }
            emit('pty-data', { id: a.id, data: enc(out) });
            return null;
          }
          case 'check_update': return null;
          default: return null;
        }
      },
    };
  }
})();
