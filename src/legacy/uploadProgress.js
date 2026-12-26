// fetch() cannot report upload progress, so uploads use XMLHttpRequest with a themed progress card.
const UNITS = ['B', 'KB', 'MB', 'GB'];
function formatBytes(n) {
  let value = Math.max(0, Number(n) || 0);
  let i = 0;
  while (value >= 1024 && i < UNITS.length - 1) {
    value /= 1024;
    i++;
  }
  return i === 0 ? `${Math.round(value)} ${UNITS[i]}` : `${value.toFixed(1)} ${UNITS[i]}`;
}

function formatEta(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '';
  if (seconds < 1) return '<1s left';
  if (seconds < 60) return `${Math.round(seconds)}s left`;
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return `${m}m ${s}s left`;
}

function iconForFile(fileName) {
  const ext = (fileName || '').split('.').pop().toLowerCase();
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico', 'avif'].includes(ext)) return 'codicon-file-media';
  if (['zip', 'tar', 'gz', 'tgz', 'rar', '7z'].includes(ext)) return 'codicon-file-zip';
  if (['mp4', 'webm', 'mov', 'ogv', 'm4v'].includes(ext)) return 'codicon-device-camera-video';
  if (['js', 'ts', 'jsx', 'tsx', 'py', 'sh', 'json', 'md', 'html', 'css', 'c', 'cpp', 'rs', 'go', 'java'].includes(ext)) return 'codicon-file-code';
  return 'codicon-file';
}

export function uploadWithProgress({ url, key, file, label }) {
  const card = document.createElement('div');
  card.className = 'upload-card';
  card.innerHTML = `
    <div class="upload-header">
      <div class="upload-title-group">
        <i class="codicon upload-icon ${iconForFile(file.name)}"></i>
        <div class="upload-name"></div>
      </div>
      <span class="upload-pct">0%</span>
    </div>
    <div class="upload-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
      <div class="upload-fill"></div>
    </div>
    <div class="upload-row">
      <span class="upload-status"></span>
      <button type="button" class="upload-btn"></button>
    </div>
  `;

  const iconEl = card.querySelector('.upload-icon');
  const nameEl = card.querySelector('.upload-name');
  const pctEl = card.querySelector('.upload-pct');
  const trackEl = card.querySelector('.upload-track');
  const fillEl = card.querySelector('.upload-fill');
  const statusEl = card.querySelector('.upload-status');
  const btnEl = card.querySelector('.upload-btn');

  nameEl.textContent = label;
  nameEl.title = label;
  statusEl.textContent = `Starting… ${formatBytes(file.size)}`;
  btnEl.textContent = 'Cancel';
  document.getElementById('notifications-container')?.appendChild(card);

  const dismiss = () => {
    if (!card.isConnected || card.classList.contains('leaving')) return;
    card.classList.add('leaving');
    setTimeout(() => card.remove(), 220);
  };

  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    const startedAt = performance.now();
    let lastMetaAt = 0;

    const setPercent = (pct) => {
      const clamped = Math.max(0, Math.min(100, Math.round(pct)));
      fillEl.style.width = `${clamped}%`;
      pctEl.textContent = `${clamped}%`;
      trackEl.setAttribute('aria-valuenow', String(clamped));
    };

    const finish = (code, text) => {
      const ok = code >= 200 && code < 300;
      const cancelled = code === -1;
      const conflict = code === 409;

      card.classList.remove('saving');
      card.classList.toggle('done', ok);
      card.classList.toggle('failed', !ok && !cancelled && !conflict);
      card.classList.toggle('cancelled', cancelled);

      if (ok) {
        setPercent(100);
        iconEl.className = 'codicon upload-icon codicon-check';
        pctEl.textContent = 'Done';
      } else if (cancelled) {
        iconEl.className = 'codicon upload-icon codicon-circle-slash';
        pctEl.textContent = 'Stopped';
      } else if (!conflict) {
        iconEl.className = 'codicon upload-icon codicon-error';
        pctEl.textContent = 'Error';
      }

      statusEl.textContent = text;
      btnEl.textContent = 'Dismiss';
      btnEl.onclick = dismiss;

      if (ok) setTimeout(dismiss, 4000);
      else if (cancelled) setTimeout(dismiss, 2200);
      else if (conflict) card.remove();

      resolve(code);
    };

    xhr.upload.onprogress = (e) => {
      if (!e.lengthComputable) return;
      const pct = (e.loaded / e.total) * 100;
      setPercent(pct);

      if (e.loaded >= e.total) {
        card.classList.add('saving');
        pctEl.textContent = '100%';
        statusEl.textContent = 'Saving on server…';
        return;
      }

      const now = performance.now();
      if (now - lastMetaAt < 250 && e.loaded > 0) return;
      lastMetaAt = now;

      const elapsed = Math.max(0.05, (now - startedAt) / 1000);
      const speed = e.loaded / elapsed;
      const eta = speed > 0 ? (e.total - e.loaded) / speed : Infinity;
      const etaText = formatEta(eta);
      statusEl.textContent = `${formatBytes(e.loaded)} / ${formatBytes(e.total)} · ${formatBytes(speed)}/s${etaText ? ` · ${etaText}` : ''}`;
    };

    xhr.onload = () => finish(
      xhr.status,
      xhr.status < 300 ? `Added ${formatBytes(file.size)}` : `Server error (${xhr.status})`
    );
    xhr.onerror = () => finish(0, 'Connection lost or file too large');
    xhr.onabort = () => finish(-1, 'Upload cancelled');

    btnEl.onclick = () => xhr.abort();
    xhr.open('POST', url);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    if (key) xhr.setRequestHeader('x-session-key', key);
    xhr.send(file);
  });
}
