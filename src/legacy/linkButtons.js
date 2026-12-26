// Turns URLs visible in the terminal into tappable buttons (xterm's own links need a mouse hover).
const URL_RE = /\bhttps?:\/\/[^\s"'`<>|\\^{}]+|\b(?:localhost|127\.0\.0\.1|0\.0\.0\.0):\d{2,5}(?:\/[^\s"'`<>|]*)?/g;
const LOCAL = /^(?:https?:\/\/)?(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d+)(.*)$/;

export function findUrls(text) {
  return (text.match(URL_RE) || []).map((u) => u.replace(/[.,;:!?)\]]+$/, ''));
}

export function attachLinkButtons(term, host, base) {
  const bar = document.createElement('div');
  bar.className = 'term-links';
  host.style.position = 'relative';
  host.appendChild(bar);
  let timer = null, shown = '', dismissed = '';

  const visibleText = () => {
    const b = term.buffer.active;
    let y = b.viewportY, out = '';
    while (y > 0 && b.getLine(y)?.isWrapped) y--;
    for (; y < b.viewportY + term.rows; y++) {
      const line = b.getLine(y);
      if (!line) continue;
      out += (line.isWrapped ? '' : '\n') + line.translateToString(!b.getLine(y + 1)?.isWrapped);
    }
    return out;
  };

  // a localhost address lives on the server, so swap in its forwarded public URL
  const resolve = async (urls) => {
    let ports = [];
    if (urls.some((u) => LOCAL.test(u))) {
      try { ports = (await (await fetch(base().http + '/api/ports', { cache: 'no-store' })).json()).ports || []; } catch {}
    }
    return urls.map((u) => {
      const m = u.match(LOCAL);
      if (!m) return { label: u.replace(/^https?:\/\//, ''), href: u };
      const fwd = ports.find((p) => p.port === +m[1])?.url;
      return { label: `port ${m[1]}${m[2]}`, href: fwd ? fwd + m[2] : '' };
    });
  };

  const scan = async () => {
    const urls = [...new Set(findUrls(visibleText()))].slice(-3);
    const links = await resolve(urls);
    const key = links.map((l) => l.label + l.href).join('|');
    if (links.some((l) => !l.href)) later(4000);
    if (key === shown) return;
    shown = key;
    bar.textContent = '';
    if (!key || key === dismissed) return;
    for (const l of links) {
      const a = document.createElement('a');
      a.textContent = l.href ? `Open ${l.label}` : `Waiting for ${l.label}`;
      if (l.href) { a.href = l.href; a.target = '_blank'; a.rel = 'noopener noreferrer'; }
      bar.appendChild(a);
    }
    const x = document.createElement('button');
    x.textContent = '✕';
    x.title = 'Hide links';
    x.onclick = () => { dismissed = key; bar.textContent = ''; };
    bar.appendChild(x);
  };

  function later(ms = 300) { if (!timer) timer = setTimeout(() => { timer = null; scan(); }, ms); }
  // keep taps on the buttons away from the terminal's selection gestures
  for (const ev of ['touchstart', 'touchend', 'mousedown']) bar.addEventListener(ev, (e) => e.stopPropagation());
  term.onRender(() => later());
  term.onScroll(() => later());
}
