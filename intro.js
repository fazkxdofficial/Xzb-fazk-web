(() => {
  const $ = (id) => document.getElementById(id);
  const db = (window.XZB_DB_URL || '').replace(/\/+$/, '');
  const store = (s, k, v) => { try { return v === undefined ? s.getItem(k) : s.setItem(k, v); } catch (_) { return null; } };
  function show(key, n) {
    (key === 'used' ? ['usedCount', 'usedFoot'] : ['viewCount']).forEach((id) => {
      const node = $(id); // the loading screen is removed after 1.6 s
      if (node) node.textContent = String(n || 0).padStart(6, '0');
    });
  }
  async function count(key, add) {
    if (!db) {
      const n = (+store(localStorage, 'xzb-' + key) || 0) + (add ? 1 : 0);
      store(localStorage, 'xzb-' + key, n);
      return show(key, n);
    }
    try {
      const url = `${db}/stats/${key}.json`;
      const res = await fetch(url, add ? { method: 'PUT', body: '{".sv":{"increment":1}}' } : undefined);
      if (res.ok) show(key, await res.json());
    } catch (_) {}
  }
  window.xzbUsed = () => count('used', true);
  if (!db) $('countNote').textContent = '(this device)';
  const fresh = !store(sessionStorage, 'xzb-seen');
  store(sessionStorage, 'xzb-seen', '1');
  count('views', fresh);
  count('used', false);

  const loader = $('loader'), layer = $('layer'), close = $('layerClose');
  const start = performance.now();
  (function tick(now) {
    const p = Math.min(1, Math.max(0, (now - start) / 1600));
    $('loadPct').textContent = Math.max(1, Math.round(p * 100)) + '%';
    $('loadBar').style.transform = `scaleX(${p})`;
    if (p < 1) return requestAnimationFrame(tick);
    loader.remove();
    layer.hidden = false;
    let left = 2.5;
    const timer = setInterval(() => {
      left -= 0.1;
      if (left > 0.05) { close.textContent = `Close (${left.toFixed(1)}s)`; return; }
      clearInterval(timer);
      close.disabled = false;
      close.textContent = 'Close ✕';
    }, 100);
  })(start);
  close.addEventListener('click', () => layer.remove());
})();
