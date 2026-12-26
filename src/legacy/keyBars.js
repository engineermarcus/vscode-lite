// One key bar: editor keys in the editor, terminal keys in the terminal (keyboard open).
// Ctrl / Alt / Shift are sticky and apply to the next key, from the bar or the soft keyboard.
const mods = { ctrl: false, alt: false, shift: false };
const armed = () => mods.ctrl || mods.alt || mods.shift;

export function initKeyBar(editorManager, terminalManager) {
  if (document.getElementById('keybar')) return;
  const bar = Object.assign(document.createElement('div'), { id: 'keybar' });
  const body = () => document.querySelector('.workbench-body');
  const inTerm = () => !!body()?.classList.contains('show-terminal');
  const ed = () => editorManager.editor;
  const term = () => terminalManager.terminals.get(terminalManager.activeId);
  const modBtns = [];
  let selectBtn = null;
  const syncSelectBtn = () => {
    if (!selectBtn) return;
    const selApi = term()?._sel;
    selectBtn.classList.toggle('on', !!selApi?.isActive?.());
  };
  const paint = () => modBtns.forEach(([b, m]) => b.classList.toggle('on', mods[m]));
  const release = () => { mods.ctrl = mods.alt = mods.shift = false; paint(); };

  const clipWrite = async (t) => {
    try { await navigator.clipboard.writeText(t); }
    catch {
      const ta = Object.assign(document.createElement('textarea'), { value: t });
      ta.style.cssText = 'position:fixed;opacity:0';
      document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove();
    }
  };
  const clipRead = async () => {
    try { return await navigator.clipboard.readText(); } catch { return window.prompt('Paste here') || ''; }
  };

  // ---- editor ----
  const run = (id, args) => ed().trigger('keybar', id, args);
  const picked = () => {
    const e = ed(), m = e.getModel(), s = e.getSelection();
    if (!s.isEmpty()) return { range: s, text: m.getValueInRange(s) };
    const n = s.startLineNumber, last = n === m.getLineCount();
    return {
      range: { startLineNumber: n, startColumn: 1, endLineNumber: last ? n : n + 1, endColumn: last ? m.getLineMaxColumn(n) : 1 },
      text: m.getLineContent(n) + '\n',
    };
  };
  const edit = (range, text) => {
    ed().pushUndoStop();
    ed().executeEdits('keybar', [{ range, text, forceMoveMarkers: true }]);
    ed().pushUndoStop();
  };
  const click = (sel) => document.querySelector(sel)?.click();
  const ctrlKeys = {
    z: () => run(mods.shift ? 'redo' : 'undo'),
    y: () => run('redo'),
    a: () => ed().setSelection(ed().getModel().getFullModelRange()),
    c: () => clipWrite(picked().text),
    x: async () => { const p = picked(); await clipWrite(p.text); edit(p.range, ''); },
    v: async () => { const t = await clipRead(); if (t) edit(ed().getSelection(), t); },
    s: () => click('#btn-quick-save'),
    f: () => run('actions.find'),
    h: () => run('editor.action.startFindReplaceAction'),
    d: () => run('editor.action.addSelectionToNextFindMatch'),
    g: () => run('editor.action.gotoLine'),
    k: () => mods.shift && run('editor.action.deleteLines'),
    p: () => click('#btn-command-palette-trigger'),
    '/': () => run('editor.action.commentLine'),
    ' ': () => run('editor.action.triggerSuggest'),
    '[': () => run('editor.action.outdentLines'),
    ']': () => run('editor.action.indentLines'),
    '`': () => click('#btn-mobile-view-terminal'),
  };
  const editorChar = (ch) => {
    if (!ed()?.getModel()) return;
    if (mods.ctrl) {
      if (ch.toLowerCase() === 'p' && !mods.shift) {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', ctrlKey: true, bubbles: true }));
      } else ctrlKeys[ch.toLowerCase()]?.();
    } else if (!mods.alt) run('type', { text: mods.shift ? ch.toUpperCase() : ch });
  };
  const sel = (id) => (mods.shift ? id + 'Select' : id);
  const editorKeys = {
    Esc: () => ['hideSuggestWidget', 'closeFindWidget', 'closeParameterHints', 'cancelSelection', 'removeSecondaryCursors'].forEach((c) => run(c)),
    Tab: () => run(mods.shift ? 'outdent' : 'tab'),
    '←': () => run(sel(mods.ctrl ? 'cursorWordLeft' : 'cursorLeft')),
    '→': () => run(sel(mods.ctrl ? 'cursorWordEndRight' : 'cursorRight')),
    '↑': () => run(mods.alt ? 'editor.action.moveLinesUpAction' : sel('cursorUp')),
    '↓': () => run(mods.alt ? 'editor.action.moveLinesDownAction' : sel('cursorDown')),
    Home: () => run(sel(mods.ctrl ? 'cursorTop' : 'cursorHome')),
    End: () => run(sel(mods.ctrl ? 'cursorBottom' : 'cursorEnd')),
  };

  // ---- terminal ----
  const send = (d) => term()?.input(d, true);
  const termChar = (ch) => {
    let d = mods.shift ? ch.toUpperCase() : ch;
    if (mods.ctrl) {
      const c = ch === ' ' ? 64 : ch.toUpperCase().charCodeAt(0);
      if (c >= 64 && c <= 95) d = String.fromCharCode(c - 64);
    }
    send(mods.alt ? '\x1b' + d : d);
  };
  const modNum = () => 1 + (mods.shift ? 1 : 0) + (mods.alt ? 2 : 0) + (mods.ctrl ? 4 : 0);
  const csi = (c) => () => {
    if (armed()) return send(`\x1b[1;${modNum()}${c}`);
    send('\x1b' + (term()?.modes.applicationCursorKeysMode ? 'O' : '[') + c);
  };
  const tilde = (n) => () => send(`\x1b[${n}${armed() ? ';' + modNum() : ''}~`);
  const termKeys = {
    Esc: () => send('\x1b'),
    Tab: () => send(mods.shift ? '\x1b[Z' : '\t'),
    '←': csi('D'), '↓': csi('B'), '↑': csi('A'), '→': csi('C'),
    Home: csi('H'), End: csi('F'), PgUp: tilde(5), PgDn: tilde(6),
    Paste: () => term()?._sel.paste(),
    Copy: () => term()?._sel.copy(),
    Select: () => {
      const selApi = term()?._sel;
      if (!selApi) return;
      selApi.toggle(selectBtn);
      syncSelectBtn();
    },
  };

  // ---- buttons ----
  const common = ['Esc', 'Tab', 'Ctrl', 'Alt', 'Shift', '←', '↓', '↑', '→', 'Home', 'End'];
  const layouts = {
    editor: [...common, ...'{}()[]<>=;:\'"`/\\|-_.&~'],
    term: [...common, 'PgUp', 'PgDn', '|', '/', '-', '~', 'Paste', 'Copy', 'Select'],
  };
  const press = (label) => {
    const t = inTerm();
    const special = (t ? termKeys : editorKeys)[label];
    if (special) special(); else (t ? termChar : editorChar)(label);
    release();
  };
  const rows = {};
  Object.entries(layouts).forEach(([name, keys]) => {
    const row = rows[name] = document.createElement('div');
    row.className = 'keyrow';
    keys.forEach((label) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', textContent: label });
      const mod = ['Ctrl', 'Alt', 'Shift'].includes(label) && label.toLowerCase();
      let wait, rep, repeated = false;
      const stop = () => { clearTimeout(wait); clearInterval(rep); };
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault(); repeated = false;
        if ('←↓↑→'.includes(label)) wait = setTimeout(() => {
          repeated = true;
          rep = setInterval(() => (inTerm() ? termKeys : editorKeys)[label](), 70);
        }, 400);
      });
      ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => b.addEventListener(ev, stop));
      b.addEventListener('click', () => {
        if (repeated) { release(); return; }
        if (!mod) return press(label);
        mods[mod] = !mods[mod]; muteUntil = 0; paint();
        const target = inTerm() ? term() : ed();
        // blur + focus ends any word the keyboard is composing
        document.activeElement?.blur(); target?.focus();
      });
      if (mod) modBtns.push([b, mod]);
      if (name === 'term' && label === 'Select') selectBtn = b;
      row.append(b);
    });
    bar.append(row);
  });
  document.getElementById('app').insertBefore(bar, document.querySelector('.m-nav'));

  // ---- soft / hardware keyboard while a modifier is armed ----
  let muteUntil = 0;
  const typing = (e) => e.target?.matches?.('.xterm-helper-textarea, .monaco-editor textarea');
  const swallow = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
  const take = (ch, target) => {
    muteUntil = Date.now() + 100;
    (inTerm() ? termChar : editorChar)(ch);
    release();
    if (document.activeElement === target) { target.blur(); target.focus(); }
  };
  window.addEventListener('keydown', (e) => {
    if (!typing(e) || !armed()) return;
    if (e.keyCode === 229) e.stopImmediatePropagation(); // real char arrives in beforeinput
    else if (e.key.length === 1) { swallow(e); take(e.key, e.target); }
  }, true);
  ['beforeinput', 'input', 'compositionstart', 'compositionupdate', 'compositionend', 'keypress'].forEach((type) => {
    window.addEventListener(type, (e) => {
      if (!typing(e)) return;
      if (Date.now() < muteUntil) return swallow(e);
      if (!armed() || type === 'keypress') return;
      swallow(e);
      const ch = (type === 'beforeinput' || type === 'input') && e.data?.slice(-1);
      if (ch) take(ch, e.target);
    }, true);
  });

  // ---- visibility ----
  const sync = () => {
    const t = inTerm();
    const drawer = document.getElementById('sidebar')?.classList.contains('mobile-open');
    const onTerminalTab = document.querySelector('.panel-tab.active')?.dataset.target === 'terminal';
    const show = !drawer && (t ? onTerminalTab && document.body.classList.contains('kb-open') : true);
    const mode = show ? (t ? 'term' : 'editor') : '';
    if (bar.dataset.mode !== mode) { bar.dataset.mode = mode; release(); }
    syncSelectBtn();
  };
  const watch = new MutationObserver(sync);
  [document.body, body(), document.getElementById('sidebar'), ...document.querySelectorAll('.panel-tab')]
    .forEach((n) => n && watch.observe(n, { attributes: true, attributeFilter: ['class'] }));
  new ResizeObserver(() => terminalManager.fitActive()).observe(document.getElementById('terminal-container'));
  sync();
}
