// fetch() cannot report upload progress, so uploads use XMLHttpRequest and a card that stays on screen.
const mb = (n) => (n / 1048576).toFixed(1);

export function uploadWithProgress({ url, key, file, label }) {
  const card = document.createElement('div');
  card.className = 'upload-card';
  card.innerHTML = '<div class="upload-name"></div><progress max="100" value="0"></progress><div class="upload-row"><span></span><button></button></div>';
  const [name, bar, status, button] = ['.upload-name', 'progress', 'span', 'button'].map((s) => card.querySelector(s));
  name.textContent = label;
  status.textContent = `Starting… ${mb(file.size)} MB`;
  button.textContent = 'Cancel';
  document.getElementById('notifications-container')?.appendChild(card);

  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    const finish = (code, text) => {
      status.textContent = text;
      button.textContent = 'Close';
      button.onclick = () => card.remove();
      const ok = code >= 200 && code < 300;
      card.classList.toggle('failed', !ok && code !== 409);
      if (ok) bar.value = 100;
      if (ok || code === 409) setTimeout(() => card.remove(), ok ? 4000 : 0);
      resolve(code);
    };
    xhr.upload.onprogress = (e) => {
      if (!e.lengthComputable) return;
      const pct = Math.floor((e.loaded / e.total) * 100);
      bar.value = pct;
      status.textContent = pct < 100 ? `${pct}% (${mb(e.loaded)} of ${mb(e.total)} MB)` : 'Sent. Saving on the server…';
    };
    xhr.onload = () => finish(xhr.status, xhr.status < 300 ? 'Added' : `Failed: server said ${xhr.status}`);
    xhr.onerror = () => finish(0, 'Failed: connection lost or file too large');
    xhr.onabort = () => finish(-1, 'Cancelled');
    button.onclick = () => xhr.abort();
    xhr.open('POST', url);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    if (key) xhr.setRequestHeader('x-session-key', key);
    xhr.send(file);
  });
}
