import { spawn } from 'node:child_process';
import express from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import os from 'os';
import { pipeline } from 'stream/promises';
import { WebSocketServer } from 'ws';
import pty from 'node-pty';
import { execFile, execFileSync } from 'child_process';
import { promisify } from 'util';

const run = promisify(execFile);
const ROOT = path.resolve(process.env.WORKSPACE || process.cwd());

const app = express();

app.use((req, res, next) => {
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Access-Control-Allow-Headers', 'Content-Type, X-Session-Key, skip_zrok_interstitial');
  res.set('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

const KEY = process.env.SESSION_KEY || '';
const okKey = k => { const a = Buffer.from(String(k || '')), b = Buffer.from(KEY); return KEY.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b); };
const tickets = new Map();
app.get('/api/zip', (req, res) => {
  const t = String(req.query.t || ''), until = tickets.get(t);
  tickets.delete(t);
  if (!until || until < Date.now()) return res.sendStatus(401);
  const name = (path.basename(ROOT) || 'project').replace(/[^\w.-]/g, '_');
  res.attachment(`${name}-${new Date().toISOString().slice(0, 10)}.zip`);
  const zip = spawn('zip', ['-r', '-q', '-y', '-', '.', '-x', '.git/*', '*/.git/*', 'node_modules/*', '*/node_modules/*', '.vscode-lite/*'], { cwd: ROOT });
  zip.stdout.pipe(res);
  zip.on('error', () => res.destroy());
  zip.on('close', code => { if (code && code !== 12 && code !== 18) res.destroy(); });
  res.on('close', () => zip.kill());
});

app.use((req, res, next) => okKey(req.get('x-session-key') || req.query.k) ? next() : res.sendStatus(401));
app.use(express.json({ limit: '100mb' }));

const REAL_ROOT = fs.realpathSync(ROOT);
const inside = r => r === REAL_ROOT || r.startsWith(REAL_ROOT + path.sep);
const safe = (p, leaf) => {
  const f = path.resolve(ROOT, String(p || '').replace(/^\/+/, ''));
  if (f !== ROOT && !f.startsWith(ROOT + path.sep)) throw new Error('bad path');
  // resolve symlinks on the deepest existing ancestor; symlinks pointing outside ROOT are rejected
  let probe = leaf ? path.dirname(f) : f, real;
  for (;;) {
    try { real = fs.realpathSync(probe); break; }
    catch {
      let link = false;
      try { link = fs.lstatSync(probe).isSymbolicLink(); } catch {}
      if (link) throw new Error('bad path');
      const up = path.dirname(probe); if (up === probe) throw new Error('bad path'); probe = up;
    }
  }
  if (!inside(real)) throw new Error('bad path');
  return f;
};
const rel = f => path.relative(ROOT, f).split(path.sep).join('/');
const h = fn => async (req, res) => {
  try { await fn(req, res); }
  catch (e) { res.status(400).json({ error: (e.stderr || e.message || '').toString().trim() }); }
};
const git = async (...a) => (await run('git', a, { cwd: ROOT, maxBuffer: 50e6 })).stdout;
const SKIP = new Set(['.git', 'node_modules', '.vscode-lite']);
const IMG = /\.(png|jpe?g|gif|webp|bmp|svg|ico)$/i;

app.get('/api/workspace', h((req, res) => res.json({ name: path.basename(ROOT), path: ROOT })));

app.get('/api/tree', h(async (req, res) => {
  const dir = safe(req.query.dir);
  const ents = await fs.promises.readdir(dir, { withFileTypes: true });
  const tree = ents.filter(e => !SKIP.has(e.name)).map(e => {
    const d = e.isDirectory();
    return { name: e.name, path: rel(path.join(dir, e.name)), type: d ? 'directory' : 'file',
             isDirectory: d, hasChildren: d, children: d ? [] : undefined };   // GUESS: field names
  }).sort((a, b) => (b.isDirectory - a.isDirectory) || a.name.localeCompare(b.name));
  res.json({ tree });
}));

app.get('/api/files/all', h(async (req, res) => {
  const out = [];
  const walk = async d => {
    for (const e of await fs.promises.readdir(d, { withFileTypes: true })) {
      if (SKIP.has(e.name) || out.length > 5000) continue;
      const f = path.join(d, e.name);
      e.isDirectory() ? await walk(f) : out.push(rel(f));
    }
  };
  await walk(ROOT);
  res.json({ files: out });                                     // GUESS: array of strings
}));

app.get('/api/file', h(async (req, res) => {
  const f = safe(req.query.path);
  const st = await fs.promises.stat(f);
  const buf = await fs.promises.readFile(f);
  const isBinary = buf.subarray(0, 8000).includes(0);
  if (isBinary) return res.json({ isBinary: true, isImage: IMG.test(f), size: st.size });
  res.json({ content: buf.toString('utf8'), isBinary: false, size: st.size });
}));

app.post('/api/file', h(async (req, res) => {
  const f = safe(req.body.path);
  await fs.promises.mkdir(path.dirname(f), { recursive: true });
  await fs.promises.writeFile(f, req.body.content ?? '');
  res.json({ ok: true });
}));

app.get('/api/raw', h((req, res) => {
  const f = safe(req.query.path);
  res.set('X-Content-Type-Options', 'nosniff');
  if (/\.(svg|html?|xml|xhtml)$/i.test(f)) res.set('Content-Security-Policy', 'sandbox');
  res.sendFile(f);
}));

app.post('/api/rename', h(async (req, res) => {
  const to = safe(req.body.newPath);
  await fs.promises.mkdir(path.dirname(to), { recursive: true });
  const from = safe(req.body.oldPath, true);
  if (from === ROOT || to === ROOT) throw new Error('bad path');
  await fs.promises.rename(from, to);
  res.json({ ok: true });
}));

app.post('/api/duplicate', h(async (req, res) => {
  const src = safe(req.body.path);
  const p = path.parse(src);
  let n = 1, dst;
  do { dst = path.join(p.dir, `${p.name} copy${n > 1 ? ' ' + n : ''}${p.ext}`); n++; }
  while (fs.existsSync(dst));
  await fs.promises.cp(src, dst, { recursive: true });
  res.json({ ok: true, path: rel(dst) });
}));

app.post('/api/delete', h(async (req, res) => {
  const f = safe(req.body.path, true);
  if (f === ROOT) throw new Error('refusing to delete workspace root');
  await fs.promises.rm(f, { recursive: true, force: true });
  res.json({ ok: true });
}));

app.post('/api/create-file', h(async (req, res) => {
  const f = safe(req.body.path);
  await fs.promises.mkdir(path.dirname(f), { recursive: true });
  await fs.promises.writeFile(f, '', { flag: 'wx' });
  res.json({ ok: true });
}));

app.post('/api/create-folder', h(async (req, res) => {
  await fs.promises.mkdir(safe(req.body.path), { recursive: true });
  res.json({ ok: true });
}));

app.post('/api/zip-ticket', (req, res) => {
  const t = crypto.randomBytes(24).toString('hex');
  tickets.set(t, Date.now() + 60000);
  res.json({ t });
});

app.post('/api/upload-raw', h(async (req, res) => {
  const f = safe(req.query.path);
  if (req.query.overwrite !== '1' && fs.existsSync(f)) return res.status(409).json({ error: 'exists' });
  const tmp = path.join(os.tmpdir(), 'up-' + crypto.randomUUID());
  try {
    await pipeline(req, fs.createWriteStream(tmp));
    await fs.promises.mkdir(path.dirname(f), { recursive: true });
    await fs.promises.copyFile(tmp, f);
  } finally { await fs.promises.rm(tmp, { force: true }); }
  res.json({ ok: true });
}));

app.post('/api/upload', h(async (req, res) => {                 // GUESS: {path|name, content, base64?}
  for (const f of req.body.files || []) {
    const t = safe(f.path || f.name);
    await fs.promises.mkdir(path.dirname(t), { recursive: true });
    await fs.promises.writeFile(t, Buffer.from(f.content || '', (f.base64 || f.encoding === 'base64') ? 'base64' : 'utf8'));
  }
  res.json({ ok: true });
}));

app.get('/api/search', h(async (req, res) => {                  // GUESS: results = {file: [{line,text}]}
  const q = String(req.query.q || '');
  if (!q) return res.json({ results: {}, totalCount: 0 });
  let out = '';
  try {
    out = (await run('grep', ['-rnIiF', '--exclude-dir=.git', '--exclude-dir=node_modules', '--exclude-dir=.vscode-lite', '--', q, '.'],
      { cwd: ROOT, maxBuffer: 50e6 })).stdout;
  } catch (e) { out = e.stdout || ''; }
  const results = {}; let total = 0;
  for (const l of out.split('\n').filter(Boolean).slice(0, 2000)) {
    const m = l.match(/^\.\/(.*?):(\d+):(.*)$/); if (!m) continue;
    (results[m[1]] ||= []).push({ line: +m[2], text: m[3].slice(0, 300) }); total++;
  }
  res.json({ results, totalCount: total });
}));

app.post('/api/replace', h(async (req, res) => {                // GUESS: body has query, replacement, files?
  const { query, replacement = '', files } = req.body;
  if (typeof query !== 'string' || !query) throw new Error('empty query');
  let list = files;
  if (!list) {
    let out = '';
    try { out = (await run('grep', ['-rlIiF', '--exclude-dir=.git', '--exclude-dir=node_modules', '--exclude-dir=.vscode-lite', '--', query, '.'],
      { cwd: ROOT })).stdout; } catch (e) { out = e.stdout || ''; }
    list = out.split('\n').filter(Boolean).map(s => s.replace(/^\.\//, ''));
  }
  for (const f of list) {
    const p = safe(f);
    const s = await fs.promises.readFile(p, 'utf8');
    await fs.promises.writeFile(p, s.split(query).join(replacement));
  }
  res.json({ ok: true, count: list.length });
}));

app.post('/api/check-syntax', (req, res) => res.json({ errors: [], diagnostics: [] })); // STUB

// auto port forwarding: each dev server gets its own quick tunnel
const PORT = +process.env.PORT || 3000;
const NOFWD = new Set([PORT, 3306, 5432, 6379, 9229, 11211, 27017]);
const fwd = new Map();
let listening = [];
async function scanPorts() {
  let out = '';
  try { out = (await run('ss', ['-ltnH'])).stdout; } catch { return; }
  const found = new Map();
  for (const l of out.split('\n').filter(Boolean)) {
    const address = l.trim().split(/\s+/)[3] || ''; const port = +address.split(':').pop();
    if (port >= 1024 && !(port >= 20240 && port <= 20300) && !NOFWD.has(port)) found.set(port, address);
  }
  for (const [port, f] of fwd) if (!found.has(port)) { f.proc.kill(); fwd.delete(port); }
  const relay = !!(process.env.RELAY_URL && process.env.RELAY_TOKEN);
  const bin = relay ? 'python3' : process.env.CLOUDFLARED;
  const agent = new URL('./agent.py', import.meta.url).pathname;
  for (const port of found.keys()) {
    if (fwd.has(port) || fwd.size >= 5 || !bin || (!relay && !fs.existsSync(bin))) continue;
    const args = relay ? [agent, String(port)] : ['tunnel', '--no-autoupdate', '--url', `http://localhost:${port}`, '--http-host-header', `localhost:${port}`];
    const proc = spawn(bin, args);
    const f = { proc, url: '' }; fwd.set(port, f);
    const grab = d => { f.url ||= String(d).match(relay ? /https?:\/\/\S+\/t\/[\w-]+/ : /https:\/\/[a-z0-9-]+\.trycloudflare\.com/)?.[0] || ''; };
    proc.stdout.on('data', grab); proc.stderr.on('data', grab);
    proc.on('error', () => fwd.delete(port)).on('exit', () => { if (fwd.get(port) === f) fwd.delete(port); });
  }
  listening = [...found].map(([port, address]) => ({ port, address }));
}
setInterval(scanPorts, 4000);
app.get('/api/ports', (req, res) => res.json({ ports: listening.map(p => ({ ...p, protocol: 'http', url: fwd.get(p.port)?.url || '' })) }));

app.get('/api/system/info', (req, res) =>                       // STUB
  res.json({ runtimes: [{ name: 'Node.js', version: process.version }], node: process.version }));

app.get('/api/git/status', h(async (req, res) => {              // GUESS: field names
  try { await git('rev-parse', '--git-dir'); } catch { return res.json({ isGit: false }); }
  const lines = (await git('status', '--porcelain=v1', '-b')).split('\n').filter(Boolean);
  const branch = (lines.shift() || '').replace(/^## /, '').split('...')[0];
  const staged = [], changes = [];
  for (const l of lines) {
    const x = l[0], y = l[1], file = l.slice(3);
    if (x !== ' ' && x !== '?') staged.push({ file, path: file, status: x });
    if (y !== ' ' || x === '?') changes.push({ file, path: file, status: x === '?' ? 'U' : y });
  }
  res.json({ isGit: true, branch, staged, changes, unstaged: changes });
}));

app.get('/api/git/log', h(async (req, res) => {                 // GUESS: commit fields
  const a = ['log', '-50', '--pretty=format:%H%x1f%an%x1f%ar%x1f%s'];
  if (req.query.file) a.push('--', req.query.file);
  let out = ''; try { out = await git(...a); } catch {}
  const commits = out.split('\n').filter(Boolean).map(l => {
    const [hash, author, date, message] = l.split('\x1f');
    return { hash, shortHash: hash.slice(0, 7), author, date, message };
  });
  res.json({ commits });
}));

app.get('/api/git/diff', h(async (req, res) => {
  const f = String(req.query.file), staged = req.query.staged === 'true';
  const show = async ref => { try { return await git('show', `${ref}:${f}`); } catch { return ''; } };
  if (staged) return res.json({ original: await show('HEAD'), current: await show('') });
  const idx = await show('');
  const orig = idx || await show('HEAD');
  let cur = ''; try { cur = await fs.promises.readFile(safe(f), 'utf8'); } catch {}
  res.json({ original: orig, current: cur });
}));

const files = b => (Array.isArray(b.files) ? b.files : []);
app.post('/api/git/stage', h(async (req, res) => { const f = files(req.body); await git('add', ...(f.length ? ['--', ...f] : ['-A'])); res.json({ ok: true }); }));
app.post('/api/git/unstage', h(async (req, res) => { const f = files(req.body); await git('reset', '-q', ...(f.length ? ['--', ...f] : [])); res.json({ ok: true }); }));
app.post('/api/git/discard', h(async (req, res) => {
  const f = req.body.file;
  try { await git('checkout', '--', f); } catch { await git('clean', '-f', '--', f); }
  res.json({ ok: true });
}));
app.post('/api/git/commit', h(async (req, res) => { await git('commit', '-m', req.body.message || 'update'); res.json({ ok: true }); }));
app.post('/api/git/fetch', h(async (req, res) => { await git('fetch', '--prune'); res.json({ ok: true }); }));
app.post('/api/git/pull', h(async (req, res) => { await git('pull', '--rebase', '--autostash'); res.json({ ok: true }); }));
app.post('/api/git/push', h(async (req, res) => { await git('push'); res.json({ ok: true }); }));
app.get('/api/git/branches', h(async (req, res) => {            // GUESS: array of strings
  const out = await git('branch', '--format=%(refname:short)');
  res.json({ branches: out.split('\n').filter(Boolean) });
}));
app.post('/api/git/checkout', h(async (req, res) => {
  const br = String(req.body.branch || '');
  if (!/^[A-Za-z0-9._\/][A-Za-z0-9._\/-]*$/.test(br) || br.includes('..')) throw new Error('bad branch name');
  if (req.body.create) await git('checkout', '-b', br);
  else await git('checkout', br, '--');
  res.json({ ok: true });
}));

app.get('/api/sync-status', (req, res) => {
  let s = 'OK';
  try { s = fs.readFileSync(process.env.SYNC_STATUS || '', 'utf8').trim() || 'OK'; } catch {}
  res.json({ status: s });
});

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true, perMessageDeflate: { threshold: 1024 } });
server.on('upgrade', (req, sock, head) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname !== '/ws/terminal' || !okKey(u.searchParams.get('k'))) return sock.destroy();
  sock.setNoDelay(true); sock.setKeepAlive(true, 15000);
  wss.handleUpgrade(req, sock, head, ws => wss.emit('connection', ws, req));
});
const sessions = new Map();
setInterval(() => {
  for (const c of wss.clients) {
    if (c._miss >= 3) { c.terminate(); continue; }
    c._miss = (c._miss || 0) + 1;
    try { c.ping(); c.send('{"type":"hb"}'); } catch {}
  }
}, 20000).unref();
const MAXBUF = 200000;
const IDLE_MS = 12 * 60 * 60 * 1000;
// terminals survive a shell restart: screen + cwd are kept in the synced workspace
const STATE = path.join(ROOT, '.vscode-lite');
const SAVED = 50000;
const stateFile = (sid, ext) => path.join(STATE, `${sid}.${ext}`);
const load = (sid, ext) => { try { return fs.readFileSync(stateFile(sid, ext), 'utf8'); } catch { return ''; } };
const BOX = process.env.BOX || '';
const boxUp = () => { try { return !!BOX && execFileSync('docker', ['inspect', '-f', '{{.State.Running}}', BOX]).toString().trim() === 'true'; } catch { return false; } };
const persist = (sid, S) => {
  try {
    // in the container the shell writes its own folder, see .zshrc
    const cwd = S.box ? load(sid, 'cwd') : fs.readlinkSync(`/proc/${S.p.pid}/cwd`);
    if (!S.dirty && cwd === S.cwd) return;
    fs.mkdirSync(STATE, { recursive: true });
    let out = S.buf.slice(-SAVED);
    if (S.buf.length > SAVED) out = out.slice(out.indexOf('\n') + 1);
    fs.writeFileSync(stateFile(sid, 'screen'), out);
    if (!S.box) fs.writeFileSync(stateFile(sid, 'cwd'), cwd);
    S.dirty = false; S.cwd = cwd;
  } catch {}
};
setInterval(() => { for (const [sid, S] of sessions) persist(sid, S); }, 5000).unref();
wss.on('connection', (ws, req) => {
  const q = new URL(req.url, 'http://x').searchParams;
  const sid = q.get('s') || '', page = q.get('p') || '';
  if (!/^[\w-]{1,80}$/.test(sid)) return ws.close();
  let S = sessions.get(sid);
  let replay = !!S;
  if (S) {
    clearTimeout(S.timer);
    try { S.ws && S.ws.close(); } catch {}
  } else {
    const ZDIR = new URL('./shell', import.meta.url).pathname;
    const hasZsh = ['/usr/bin/zsh', '/bin/zsh'].some(p => fs.existsSync(p));
    const shell = hasZsh ? 'zsh' : (process.env.SHELL || 'bash');
    const env = { ...(({ SESSION_KEY, RELAY_TOKEN, ...e }) => e)(process.env), WS_ROOT: ROOT, PROMPT_COMMAND: 'p=${PWD#"$WS_ROOT"}; PS1="\\[\\e[32m\\]~${p:-/}\\[\\e[0m\\]$ "' };
    if (hasZsh) { delete env.PROMPT_COMMAND; env.ZDOTDIR = ZDIR; }
    let buf = load(sid, 'screen'), cwd = load(sid, 'cwd');
    if (!cwd || !fs.existsSync(cwd)) cwd = ROOT;
    // leave full-screen apps and mouse modes that died with the old shell
    if (buf.lastIndexOf('\x1b[?1049h') > buf.lastIndexOf('\x1b[?1049l')) buf += '\x1b[?1049l';
    if (buf) { buf += '\x1b[?1000l\x1b[?1002l\x1b[?1006l\x1b[?2004l\x1b[?25h\x1b[0m\r\n'; replay = true; }
    const box = boxUp();
    const vars = { TERM: 'xterm-256color', WS_ROOT: ROOT, ZDOTDIR: ZDIR, TERM_SID: sid, GH_USER: env.GH_USER || '' };
    for (const who of ['AUTHOR', 'COMMITTER']) Object.assign(vars, { [`GIT_${who}_NAME`]: env.GH_USER || 'runner', [`GIT_${who}_EMAIL`]: `${env.GH_UID || 0}+${env.GH_USER || 'runner'}@users.noreply.github.com` });
    const opts = { name: 'xterm-256color', cols: 80, rows: 24, cwd, env };
    const p = box
      ? pty.spawn('docker', ['exec', '-it', '-w', cwd, ...Object.entries(vars).flatMap(([k, v]) => ['-e', `${k}=${v}`]), BOX, 'zsh'], opts)
      : pty.spawn(shell, [], opts);
    S = { p, buf, box, total: buf.length, epoch: crypto.randomUUID(), page: '', ack: 0, ws: null, timer: null, shell: box ? 'zsh' : path.basename(shell) };
    sessions.set(sid, S);
    p.onData(d => {
      S.buf = (S.buf + d).slice(-MAXBUF); S.total += d.length; S.dirty = true;
      if (S.ws && S.ws.readyState === 1) S.ws.send(JSON.stringify({ type: 'output', data: d }));
    });
    p.onExit(() => {
      clearTimeout(S.timer);
      sessions.delete(sid);
      // typed `exit`: forget it. An idle kill keeps the saved screen.
      if (S.ws) for (const e of ['screen', 'cwd']) fs.rmSync(stateFile(sid, e), { force: true });
      if (S.ws && S.ws.readyState === 1) { S.ws.send(JSON.stringify({ type: 'exit' })); S.ws.close(); }
    });
  }
  S.ws = ws;
  ws._miss = 0; ws.on('pong', () => { ws._miss = 0; });
  const send = o => ws.readyState === 1 && ws.send(JSON.stringify(o));
  if (S.page !== page) { S.page = page; S.ack = 0; }
  // a client that already has most of the screen only gets what it missed
  const from = Number(q.get('from') ?? NaN), start = S.total - S.buf.length;
  const resume = q.get('e') === S.epoch && from >= start && from <= S.total;
  if (resume) replay = false;
  const data = resume ? S.buf.slice(from - start) : (replay ? S.buf : '');
  send({ type: 'session', shell: S.shell, replay, epoch: S.epoch, ack: S.ack, pos: S.total - data.length });
  if (data) send({ type: 'output', data });
  const ping = setInterval(() => { if (ws.readyState === 1) ws.ping(); }, 30000);
  ws.on('message', m => {
    try {
      const j = JSON.parse(m);
      if (j.type === 'input') {
        if (j.n) {
          if (j.n > S.ack) { S.ack = j.n; S.p.write(String(j.data)); }   // a resend is written once
          send({ type: 'ack', n: S.ack });
        } else S.p.write(String(j.data));
      } else if (j.type === 'ping') send({ type: 'pong' });
      else if (j.type === 'resize') S.p.resize(Math.max(2, j.cols | 0), Math.max(2, j.rows | 0));
    } catch {}
  });
  ws.on('close', () => {
    clearInterval(ping);
    if (S.ws !== ws) return;
    S.ws = null;
    S.timer = setTimeout(() => { try { S.p.kill(); } catch {} sessions.delete(sid); }, IDLE_MS);
  });
});

server.listen(PORT, () => console.log('listening on', PORT, 'root', ROOT));
