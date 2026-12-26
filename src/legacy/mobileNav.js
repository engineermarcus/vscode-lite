// Thumb-first layout for phones. Drives the existing controls; desktop is untouched.
const $ = (s) => document.querySelector(s);
const tap = (s) => setTimeout(() => $(s)?.click(), 0);
const el = (tag, cls, html) => Object.assign(document.createElement(tag), { className: cls, innerHTML: html || '' });
const label = (icon, text) => `<i class="codicon codicon-${icon}"></i><span>${text}</span>`;
const closeSide = () => $('#sidebar-backdrop')?.click();
const panel = (name) => tap(`.activity-item[data-panel="${name}"]`);

export function initMobileNav() {
  if ($('.m-nav')) return;
  const nav = el('nav', 'm-nav');
  const sheet = el('div', 'm-sheet');
  const grid = el('div', 'm-grid');
  sheet.append(grid);
  const mark = (id) => nav.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.id === id));
  const button = (parent, icon, text, run, id) => {
    const b = el('button', '', label(icon, text));
    b.type = 'button';
    if (id) b.dataset.id = id;
    b.onclick = () => { sheet.classList.remove('open'); run(); };
    parent.append(b);
  };
  const view = (v) => () => { closeSide(); tap('#btn-mobile-view-' + v); mark(v); };

  button(nav, 'files', 'Files', () => { panel('explorer'); mark('files'); }, 'files');
  button(nav, 'code', 'Code', view('editor'), 'editor');
  button(nav, 'terminal', 'Terminal', view('terminal'), 'terminal');
  button(nav, 'source-control', 'Git', () => { panel('git'); mark('git'); }, 'git');
  button(nav, 'ellipsis', 'More', () => { closeSide(); setTimeout(() => sheet.classList.add('open'), 0); }, 'more');

  button(grid, 'search', 'Search', () => panel('search'));
  button(grid, 'debug-alt', 'Run', () => panel('debug'));
  button(grid, 'git-branch', 'Branches', () => panel('github'));
  button(grid, 'extensions', 'Runtimes', () => panel('extensions'));
  button(grid, 'save', 'Save', () => tap('#btn-quick-save'));
  button(grid, 'symbol-event', 'Commands', () => tap('#btn-command-palette-trigger'));
  button(grid, 'account', 'Account', () => tap('#btn-profile'));
  button(grid, 'keyboard', 'Keyboard', () => tap('#btn-mobile-keyboard-toggle'));
  button(grid, 'settings-gear', 'Settings', () => tap('#btn-settings'));
  sheet.onclick = (e) => { if (e.target === sheet) sheet.classList.remove('open'); };

  $('#app').append(nav);
  document.body.append(sheet);

  // shell status + connect, always in the title bar
  const pill = el('button', 'm-shell', 'Shell');
  pill.onclick = () => tap('#shell-connect-btn');
  $('.titlebar-right')?.prepend(pill);
  const sync = () => {
    const src = $('#shell-connect-btn');
    if (src && pill.textContent !== src.textContent) pill.textContent = src.textContent; // unguarded writes would re-trigger the observer forever
  };
  new MutationObserver(sync).observe(document.body, { subtree: true, childList: true, characterData: true, attributeFilter: ['id'] });
  sync();

  // swipes also switch views, so follow the workbench state
  const body = $('.workbench-body');
  if (body) new MutationObserver(() => mark(body.classList.contains('show-terminal') ? 'terminal' : 'editor'))
    .observe(body, { attributes: true, attributeFilter: ['class'] });
  const side = $('#sidebar');
  if (side) new MutationObserver(() => { if (!side.classList.contains('mobile-open')) mark(body?.classList.contains('show-terminal') ? 'terminal' : 'editor'); })
    .observe(side, { attributes: true, attributeFilter: ['class'] });
  mark('editor');

  addCodeKeys();
  watchPorts();

  // hide the nav while the on-screen keyboard is up
  let full = window.innerHeight;
  const onResize = () => {
    const h = window.visualViewport?.height || window.innerHeight;
    full = Math.max(full, h);
    document.body.classList.toggle('kb-open', full - h > 150);
  };
  window.visualViewport?.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', () => { full = 0; });
}

const editor = () => window.monaco?.editor.getEditors().find((e) => e.hasTextFocus());

function addCodeKeys() {
  const bar = el('div', 'm-keys');
  const type = (text) => (ed) => ed.trigger('keyboard', 'type', { text });
  const cmd = (id) => (ed) => ed.trigger('keys', id, null);
  const keys = [['Tab', cmd('tab')], ...['{', '(', '[', '"', "'", '=', ';', '<', '>', '/', '.', ':'].map((c) => [c, type(c)]),
    ['←', cmd('cursorLeft')], ['→', cmd('cursorRight')], ['↑', cmd('cursorUp')], ['↓', cmd('cursorDown')],
    ['Undo', cmd('undo')], ['Redo', cmd('redo')], ['//', cmd('editor.action.commentLine')], ['Suggest', cmd('editor.action.triggerSuggest')]];
  for (const [text, run] of keys) {
    const b = el('button'); b.textContent = text; let x = 0;
    b.onpointerdown = (e) => { e.preventDefault(); x = e.clientX; };
    b.onpointerup = (e) => { const ed = editor(); if (ed && Math.abs(e.clientX - x) < 10) run(ed); };
    bar.append(b);
  }
  $('#app').insertBefore(bar, $('.m-nav'));
  const sync = () => setTimeout(() => bar.classList.toggle('show', !!editor()), 50);
  document.addEventListener('focusin', sync);
  document.addEventListener('focusout', sync);

  // pinch to zoom the code
  let gap = 0, size = 16;
  const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  const box = $('.editor-container');
  box?.addEventListener('touchstart', (e) => { if (e.touches.length === 2) { gap = dist(e.touches); size = window.monaco?.editor.getEditors()[0]?.getRawOptions().fontSize || 16; } }, { passive: true });
  box?.addEventListener('touchmove', (e) => {
    if (e.touches.length !== 2 || !gap) return;
    const fontSize = Math.round(Math.min(26, Math.max(11, size * dist(e.touches) / gap)));
    window.monaco?.editor.getEditors().forEach((ed) => ed.updateOptions({ fontSize, lineHeight: Math.round(fontSize * 1.6) }));
  }, { passive: true });
}

function watchPorts() {
  const seen = new Set();
  const toast = el('a', 'm-toast'); toast.target = '_blank'; toast.rel = 'noopener noreferrer';
  document.body.append(toast);
  setInterval(async () => {
    if ($('#shell-connect-btn')?.textContent.includes('online') !== true) return;
    try {
      const { ports = [] } = await (await fetch('/api/ports', { cache: 'no-store' })).json();
      tap('#btn-refresh-ports');
      for (const p of ports) {
        if (!/^https:/.test(p.url) || seen.has(p.url)) continue;
        seen.add(p.url);
        toast.href = p.url; toast.textContent = `Port ${p.port} is live. Tap to open`;
        toast.classList.add('show'); setTimeout(() => toast.classList.remove('show'), 12000);
      }
    } catch {}
  }, 5000);
}
