import { attachTermSelect } from './termSelect.js';
import { attachLocalEcho } from './localEcho.js';

const PAGE = Math.random().toString(36).slice(2, 12);
import { Terminal } from '@xterm/xterm';
import { getBase } from './tunnel.js';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { attachLinkButtons } from './linkButtons.js';

class TerminalManager {
  constructor(containerId) {
    this.container = document.getElementById(containerId);
    this.tabsContainer = document.getElementById("terminal-session-tabs");
    this.terminals = new Map(); // id -> Terminal
    this.fitAddons = new Map();  // id -> FitAddon
    window.addEventListener('tunnel-ready', () => this.reconnectDead());
    window.addEventListener('shell-log', (e) => this.logLine(e.detail.msg, e.detail.level));
    this.sockets = new Map();    // id -> WebSocket
    this.activeId = null;
    this.terminalNames = new Map(); // id -> string
    this.counter = 0;
    this.currentTheme = localStorage.getItem("vscode-lite-theme") || "theme-dark-modern";
  }

  getThemeColors(themeName) {
    if (themeName === "theme-light-modern") {
      return {
        background: "#ffffff",
        foreground: "#333333",
        cursor: "#000000",
        cursorAccent: "#ffffff",
        selectionBackground: "rgba(0, 120, 212, 0.25)",
        black: "#000000",
        red: "#cd3131",
        green: "#00bc00",
        yellow: "#949800",
        blue: "#0451a5",
        magenta: "#bc05bc",
        cyan: "#0598bc",
        white: "#555555",
        brightBlack: "#666666",
        brightRed: "#cd3131",
        brightGreen: "#14ce14",
        brightYellow: "#b5ba00",
        brightBlue: "#0451a5",
        brightMagenta: "#bc05bc",
        brightCyan: "#0598bc",
        brightWhite: "#a5a5a5"
      };
    } else if (themeName === "theme-monokai") {
      return {
        background: "#272822",
        foreground: "#f8f8f2",
        cursor: "#f8f8f0",
        cursorAccent: "#272822",
        selectionBackground: "rgba(73, 72, 62, 0.5)",
        black: "#333333",
        red: "#f92672",
        green: "#a6e22e",
        yellow: "#e6db74",
        blue: "#66d9ef",
        magenta: "#ae81ff",
        cyan: "#66d9ef",
        white: "#f8f8f2",
        brightBlack: "#75715e",
        brightRed: "#f92672",
        brightGreen: "#a6e22e",
        brightYellow: "#e6db74",
        brightBlue: "#66d9ef",
        brightMagenta: "#ae81ff",
        brightCyan: "#66d9ef",
        brightWhite: "#f8f8f2"
      };
    } else if (themeName === "theme-dracula") {
      return {
        background: "#282a36",
        foreground: "#f8f8f2",
        cursor: "#f8f8f2",
        cursorAccent: "#282a36",
        selectionBackground: "rgba(68, 71, 90, 0.5)",
        black: "#21222c",
        red: "#ff5555",
        green: "#50fa7b",
        yellow: "#f1fa8c",
        blue: "#bd93f9",
        magenta: "#ff79c6",
        cyan: "#8be9fd",
        white: "#f8f8f2",
        brightBlack: "#6272a4",
        brightRed: "#ff6e6e",
        brightGreen: "#69ff94",
        brightYellow: "#ffffa5",
        brightBlue: "#d6acff",
        brightMagenta: "#ff92df",
        brightCyan: "#a4ffff",
        brightWhite: "#ffffff"
      };
    } else if (themeName === "theme-high-contrast") {
      return {
        background: "#000000",
        foreground: "#ffffff",
        cursor: "#ffffff",
        cursorAccent: "#000000",
        selectionBackground: "rgba(255, 255, 255, 0.4)",
        black: "#000000",
        red: "#cd3131",
        green: "#0dbc79",
        yellow: "#e5e510",
        blue: "#2472c8",
        magenta: "#bc3fbc",
        cyan: "#11a8cd",
        white: "#e5e5e5",
        brightBlack: "#666666",
        brightRed: "#f14c4c",
        brightGreen: "#23d18b",
        brightYellow: "#f5f543",
        brightBlue: "#3b8eea",
        brightMagenta: "#d670d6",
        brightCyan: "#29b8db",
        brightWhite: "#ffffff"
      };
    } else if (themeName === "theme-dark-plus") {
      return {
        background: "#1e1e1e",
        foreground: "#cccccc",
        cursor: "#ffffff",
        cursorAccent: "#1e1e1e",
        selectionBackground: "rgba(255, 255, 255, 0.2)",
        black: "#000000",
        red: "#cd3131",
        green: "#0dbc79",
        yellow: "#e5e510",
        blue: "#2472c8",
        magenta: "#bc3fbc",
        cyan: "#11a8cd",
        white: "#e5e5e5",
        brightBlack: "#666666",
        brightRed: "#f14c4c",
        brightGreen: "#23d18b",
        brightYellow: "#f5f543",
        brightBlue: "#3b8eea",
        brightMagenta: "#d670d6",
        brightCyan: "#29b8db",
        brightWhite: "#ffffff"
      };
    } else {
      // Default: Obsidian Aurora
      return {
        background: "#0c1018",
        foreground: "#cbd5e1",
        cursor: "#a78bfa",
        cursorAccent: "#0c1018",
        selectionBackground: "rgba(99, 102, 241, 0.3)",
        black: "#0d1117",
        red: "#f87171",
        green: "#34d399",
        yellow: "#fbbf24",
        blue: "#60a5fa",
        magenta: "#c084fc",
        cyan: "#22d3ee",
        white: "#e2e8f0",
        brightBlack: "#526078",
        brightRed: "#fca5a5",
        brightGreen: "#6ee7b7",
        brightYellow: "#fde68a",
        brightBlue: "#93c5fd",
        brightMagenta: "#d8b4fe",
        brightCyan: "#67e8f9",
        brightWhite: "#f8fafc"
      };
    }
  }

  setTheme(themeName) {
    this.currentTheme = themeName;
    const colors = this.getThemeColors(themeName);
    this.terminals.forEach(term => {
      term.options.theme = colors;
    });
  }

  restore() {
    let ids = [];
    try { ids = JSON.parse(localStorage.getItem('term_tabs')) || []; } catch {}
    ids.forEach(n => { this.counter = n - 1; this.createTerminal(); });
    if (!this.terminals.size) this.createTerminal();
  }

  createTerminal() {
    this.counter++;
    const id = `term-${this.counter}`;
    const defaultName = `term${this.terminals.size + 1}`;
    this.terminalNames.set(id, defaultName);

    const termDiv = document.createElement("div");
    termDiv.id = id;
    termDiv.className = "terminal-instance";
    termDiv.style.width = "100%";
    termDiv.style.height = "100%";
    termDiv.style.display = "none";
    this.container.appendChild(termDiv);

    const term = new Terminal({
      theme: this.getThemeColors(this.currentTheme),
      fontFamily: "'JetBrains Mono', 'Cascadia Code', 'Fira Code', Consolas, monospace",
      fontSize: window.innerWidth <= 768 ? 15 : 13,
      fontWeight: window.innerWidth <= 768 ? "700" : "normal",
      fontWeightBold: "bold",
      lineHeight: 1.25,
      cursorBlink: true,
      cursorStyle: "block",
      allowTransparency: true
    });

    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.loadAddon(new WebLinksAddon());

    const body = document.createElement('div');
    body.style.cssText = 'width:100%;height:100%';
    termDiv.appendChild(body);
    term.open(body);
    const selApi = attachTermSelect(term, body);
    term._sel = selApi;
    attachLinkButtons(term, termDiv, getBase);
    term._echo = attachLocalEcho(term);
    this.terminals.set(id, term);
    this.fitAddons.set(id, fitAddon);

    this.openSocket(id, term, fitAddon);

    this.switchTo(id);
    this.renderTabs();
    return id;
  }

  openSocket(id, term, fitAddon) {
    if (!this._wake) {
      this._wake = () => {
        if (!getBase().tunnel) return;
        this.terminals.forEach((t, tid) => {
          const sk = this.sockets.get(tid);
          if (sk && sk.readyState <= 1) return;
          if (this._exited && this._exited.has(tid)) return;
          this.openSocket(tid, t, this.fitAddons.get(tid));
        });
      };
      // after a network change an "open" socket is often dead: probe it right away
      const probe = () => { this._wake(); this.sockets.forEach((sk) => sk._probe?.()); };
      window.addEventListener('online', probe);
      navigator.connection?.addEventListener?.('change', probe);
      document.addEventListener('visibilitychange', () => { if (!document.hidden) probe(); });
    }
    if (!getBase().tunnel) {
      this.sockets.delete(id);
      term.write('\x1b[32mShell offline. Tap "Connect shell" to start.\x1b[0m\r\n');
      return;
    }
    // Setup WebSocket
    const wsBase = getBase().ws || (() => {
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      return `${protocol}//${window.location.host}`;
    })();
    const st = this._state(id);
    const resume = st.epoch ? `&e=${st.epoch}&from=${st.pos}` : '';
    const wsUrl = `${wsBase.replace(/\/$/, "")}/ws/terminal?k=${encodeURIComponent(getBase().key || '')}&s=${encodeURIComponent(this.clientId() + '-' + id)}&p=${PAGE}${resume}`;
    st.ready = false;
    const socket = new WebSocket(wsUrl);
    console.log('[term] ws', new URL(wsUrl).origin, 'tunnel:', getBase().tunnel);
    socket.addEventListener('open', () => console.log('[term] open'));
    socket.addEventListener('close', (e) => console.log('[term] close', e.code));
    socket.addEventListener('error', () => console.log('[term] error'));
    this.sockets.set(id, socket);
    socket.addEventListener('close', () => {
      if (this.terminals.get(id) !== term || !getBase().tunnel || (this._exited && this._exited.has(id))) return;
      setTimeout(() => {
        if (this.terminals.get(id) === term && getBase().tunnel && this.sockets.get(id) === socket) this.openSocket(id, term, fitAddon);
      }, this._backoff(id));
    });

    // replace a dead socket without waiting for the browser to notice
    const drop = () => {
      if (this.sockets.get(id) !== socket || this.terminals.get(id) !== term) return;
      clearInterval(socket._hb); clearTimeout(socket._probeT);
      try { socket.close(); } catch {}
      this.openSocket(id, term, fitAddon);
    };
    const connectT = setTimeout(drop, 10000);
    socket.addEventListener('close', () => { clearTimeout(connectT); clearInterval(socket._hb); clearTimeout(socket._probeT); st.ready = false; });
    socket._probe = () => {
      if (!socket._live || socket.readyState !== WebSocket.OPEN) return;
      const sent = Date.now();
      socket.send('{"type":"ping"}');
      clearTimeout(socket._probeT);
      socket._probeT = setTimeout(() => { if (socket._last < sent) drop(); }, 6000);
    };

    socket.onopen = () => {
      clearTimeout(connectT);
      this._rt && this._rt.delete(id);
      socket._last = Date.now();
      socket._hb = setInterval(() => socket._probe(), 8000);
      setTimeout(() => {
        fitAddon.fit();
        const { cols, rows } = term;
        if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "resize", cols, rows }));
      }, 100);
    };

    socket.onmessage = (event) => {
      socket._last = Date.now();
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === "output") {
          st.pos += msg.data.length; term.write(msg.data);
        } else if (msg.type === "session") {
          if (msg.replay) { term._echo.reset(); term.reset(); }
          this._ready(st, socket, msg);
          const shellName = msg.shell || "bash";
          this.updateTerminalTabName(id, shellName);
          this.renderTabs();
        } else if (msg.type === "ack") {
          st.pending = st.pending.filter((x) => x.n > msg.n);
        } else if (msg.type === "exit") {
          (this._exited ||= new Set()).add(id);
          term.write("\r\n\x1b[90m[Process completed]\x1b[0m\r\n");
        }
      } catch (e) {
        term.write(event.data);
      }
    };

    if (term._dD) term._dD.dispose();
    term._dD = term.onData((data) => this._send(id, data));

    if (term._rD) term._rD.dispose();
    term._rD = term.onResize(({ cols, rows }) => {
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: "resize", cols, rows }));
      }
    });

  }

  _backoff(id) {
    const m = (this._rt ||= new Map());
    const n = (m.get(id) || 0) + 1; m.set(id, n);
    return Math.min(10000, 400 * 2 ** Math.min(n, 5)) * (0.6 + Math.random() * 0.8);
  }

  _state(id) {
    const m = (this._st ||= new Map());
    if (!m.has(id)) m.set(id, { epoch: '', pos: 0, seq: 0, pending: [], ready: false });
    return m.get(id);
  }

  // every keystroke is numbered and kept until the server confirms it
  _send(id, data) {
    const st = this._state(id), socket = this.sockets.get(id);
    this.terminals.get(id)?._echo?.input(data);
    const item = { n: ++st.seq, t: Date.now(), data };
    st.pending = [...st.pending, item].slice(-500);
    if (st.ready && socket?.readyState === WebSocket.OPEN) this._push(st, socket, item);
  }

  _push(st, socket, item) {
    socket.send(JSON.stringify({ type: 'input', data: item.data, n: item.n }));
    if (!socket._live) st.pending = st.pending.filter((x) => x !== item); // old server: no acks
  }

  _ready(st, socket, msg) {
    // never replay old keystrokes into a different shell
    if (st.epoch && st.epoch !== msg.epoch) st.pending = [];
    socket._live = !!msg.epoch;
    st.epoch = msg.epoch || '';
    st.pos = msg.pos || 0;
    st.ready = true;
    st.pending = st.pending.filter((x) => x.n > (msg.ack || 0) && Date.now() - x.t < 60000);
    st.pending.slice().forEach((x) => this._push(st, socket, x));
  }

  clientId() {
    try {
      let c = localStorage.getItem('term_client');
      if (!c) { c = Math.random().toString(36).slice(2, 12); localStorage.setItem('term_client', c); }
      return c;
    } catch { return 'anon'; }
  }

  logLine(msg, level) {
    if (!this.terminals.size) this.createTerminal();
    const term = this.terminals.get(this.activeId);
    if (!term) return;
    const c = level === 'error' ? '31' : level === 'ok' ? '92' : '32';
    const inplace = /\(\d+s\)/.test(msg);
    if (this._inplace && !inplace) term.write('\r\n');
    term.write((inplace ? '\r\x1b[2K' : '') + '\x1b[' + c + 'm> ' + msg + '\x1b[0m' + (inplace ? '' : '\r\n'));
    this._inplace = inplace;
  }

  reconnectDead() {
    this.terminals.forEach((term, id) => {
      const s = this.sockets.get(id);
      if (s && (s.readyState === WebSocket.OPEN || s.readyState === WebSocket.CONNECTING)) return;
      if (!this._state(id).epoch) term.write('\x1b[32m> Connecting terminal...\x1b[0m\r\n');
      this.openSocket(id, term, this.fitAddons.get(id));
    });
  }

  renderTabs() {
    if (!this.tabsContainer) return;
    this.tabsContainer.innerHTML = "";
    try { localStorage.setItem('term_tabs', JSON.stringify([...this.terminals.keys()].map(k => +k.slice(5)))); } catch {}

    let n = 0;
    this.terminals.forEach((term, id) => {
      const tabEl = document.createElement("div");
      tabEl.className = `terminal-tab-item ${id === this.activeId ? "active" : ""}`;
      const name = `term${++n}`;
      this.terminalNames.set(id, name);

      tabEl.innerHTML = `
        <i class="codicon codicon-terminal" style="font-size:12px;"></i>
        <span>${name}</span>
      `;
      tabEl.addEventListener("click", () => this.switchTo(id));
      this.tabsContainer.appendChild(tabEl);
    });
  }

  switchTo(id) {
    if (!this.terminals.has(id)) return;
    this.activeId = id;

    this.container.querySelectorAll(".terminal-instance").forEach(el => {
      el.style.display = (el.id === id) ? "block" : "none";
    });

    const fitAddon = this.fitAddons.get(id);
    if (fitAddon) {
      setTimeout(() => fitAddon.fit(), 50);
    }
    const term = this.terminals.get(id);
    if (term) {
      term.focus();
    }
    this.renderTabs();
  }

  sendCommand(cmd) {
    if (!this.activeId || !this.sockets.has(this.activeId)) {
      this.createTerminal();
    }
    this._send(this.activeId, cmd + "\n");
    this.switchTo(this.activeId);
  }

  sendKey(key) {
    if (!this.activeId || !this.sockets.has(this.activeId)) return;

    let data = key;
    if (key === "Tab") data = "\t";
    else if (key === "Esc") data = "\x1b";
    else if (key === "Enter") data = "\r";
    else if (key === "Ctrl-C") data = "\x03";
    else if (key === "Ctrl-D") data = "\x04";
    else if (key === "Ctrl-L") data = "\x0c";
    else if (key === "Ctrl-Z") data = "\x1a";
    else if (key === "Up") data = "\x1b[A";
    else if (key === "Down") data = "\x1b[B";
    else if (key === "Right") data = "\x1b[C";
    else if (key === "Left") data = "\x1b[D";

    this._send(this.activeId, data);
  }

  // Sends a real Ctrl+<letter> combo (e.g. "a" -> Ctrl-A, ASCII 0x01) to the
  // active terminal, matching what a physical keyboard's Ctrl key would send.
  sendCtrlCombo(letter) {
    if (!this.activeId || !this.sockets.has(this.activeId)) return;
    if (!letter || letter.length !== 1) return;

    const code = letter.toUpperCase().charCodeAt(0) - 64; // A=1 .. Z=26
    if (code < 1 || code > 26) return;
    this._send(this.activeId, String.fromCharCode(code));
  }

  fitActive() {
    if (this.activeId) {
      const fitAddon = this.fitAddons.get(this.activeId);
      if (fitAddon) {
        try { fitAddon.fit(); } catch (e) {}
      }
    }
  }

  clearActive() {
    if (this.activeId) {
      const term = this.terminals.get(this.activeId);
      if (term) term.clear();
    }
  }

  killActive() {
    if (!this.activeId) return;
    const id = this.activeId;
    if (!confirm(`Kill ${this.terminalNames.get(id)}? Anything running in it stops.`)) return;
    const sk = this.sockets.get(id);
    if (sk?.readyState === WebSocket.OPEN) sk.send(JSON.stringify({ type: "input", data: "\x03exit\r" }));
    const term = this.terminals.get(id);
    if (term) term.dispose();
    this.terminals.delete(id);
    this.fitAddons.delete(id);
    this._st?.delete(id);
    this.terminalNames.delete(id);

    const socket = this.sockets.get(id);
    if (socket) {
      try {
        socket.close();
      } catch (e) {}
      this.sockets.delete(id);
    }

    const el = document.getElementById(id);
    if (el) el.remove();

    const remaining = Array.from(this.terminals.keys());
    if (remaining.length > 0) {
      this.switchTo(remaining[remaining.length - 1]);
    } else {
      this.createTerminal();
    }
  }

  updateTerminalTabName(id, name) {
    const badge = document.getElementById("terminal-shell-name");
    if (badge) {
      const cleanName = name.split("/").pop();
      badge.innerHTML = `<i class="codicon codicon-terminal-bash"></i> <span>${cleanName}</span>`;
    }
  }
}

export { TerminalManager };
