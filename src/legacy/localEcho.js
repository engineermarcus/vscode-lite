// Shows typed characters at once, before the server echoes them. They are drawn on
// an overlay, so a wrong guess can never corrupt the terminal. Guessing only starts
// after the shell has echoed something on this line, so passwords are never shown.
export function attachLocalEcho(term) {
  let pend = [], trusted = false, timer = null;
  const box = document.createElement('div');
  box.className = 'local-echo';
  box.style.cssText = 'position:absolute;z-index:5;pointer-events:none;white-space:pre;display:none';

  const buf = () => term.buffer.active;
  const row = () => buf().baseY + buf().cursorY;
  const draw = () => {
    const screen = term.element?.querySelector('.xterm-screen');
    if (!screen || !trusted || !pend.length || !screen.clientWidth) { box.style.display = 'none'; return; }
    if (box.parentNode !== screen) screen.appendChild(box);
    const w = screen.clientWidth / term.cols, h = screen.clientHeight / term.rows, o = term.options, t = o.theme || {};
    Object.assign(box.style, {
      display: 'block', left: pend[0].col * w + 'px', top: (pend[0].row - buf().viewportY) * h + 'px',
      height: h + 'px', lineHeight: h + 'px', font: `${o.fontWeight} ${o.fontSize}px ${o.fontFamily}`,
      letterSpacing: `calc(${w}px - 1ch)`, color: t.foreground, background: t.background,
    });
    box.textContent = pend.map((p) => p.ch).join('');
  };
  const reset = (distrust) => { pend = []; if (distrust) trusted = false; clearTimeout(timer); draw(); };

  // only guess at the end of the line (grey autosuggestion text does not count)
  const atEnd = () => {
    const cell = buf().getLine(row())?.getCell(buf().cursorX);
    const ch = cell?.getChars();
    return !ch || ch === ' ' || !!cell.isDim() || (cell.isFgPalette() && cell.getFgColor() === 8);
  };

  term.onWriteParsed(() => {
    while (pend.length) {
      const p = pend[0];
      if (row() !== p.row) return reset(true);
      if (buf().cursorX <= p.col) break;
      if (buf().getLine(p.row)?.getCell(p.col)?.getChars() !== p.ch) return reset(true);
      pend.shift(); trusted = true;
    }
    draw();
  });
  term.onResize(() => reset(false));
  term.onScroll(() => draw());

  return {
    reset: () => reset(true),
    input(data) {
      if (buf().type !== 'normal') return reset(true);
      if (data === '\x7f' && pend.length) { pend.pop(); return draw(); }
      if (!/^[ -~]+$/.test(data) || data.length > 40) return reset(true);
      if (!pend.length && !atEnd()) return;
      for (const ch of data) {
        const col = pend.length ? pend[pend.length - 1].col + 1 : buf().cursorX;
        if (col >= term.cols - 1) return reset(false);
        pend.push({ ch, col, row: row() });
      }
      clearTimeout(timer); timer = setTimeout(() => reset(true), 5000);
      draw();
    },
  };
}
