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
