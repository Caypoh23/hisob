// On Hisob's own pages: answers its questions about the saved history. Runs nowhere else (see manifest.json).
(() => {
  const ALLOWED = ['all', 'track', 'forget', 'clear', 'mine'], alive = () => { try { return !!chrome.runtime.id; } catch { return false; } };
  document.documentElement.dataset.hisobExt = chrome.runtime.getManifest().version;
  const say = m => window.postMessage(m, location.origin);
  window.addEventListener('message', async e => {
    const m = e.data; if (e.source !== window || e.origin !== location.origin || !m || m.hisob !== 'ask' || !ALLOWED.includes(m.cmd)) return;
    if (!alive()) return say({ hisob: 'answer', id: m.id, ok: false, error: 'reload' });
    try { const r = await chrome.runtime.sendMessage({ cmd: m.cmd, args: m.args }); say({ hisob: 'answer', id: m.id, ...(r || { ok: false, error: 'empty' }) }); }
    catch { say({ hisob: 'answer', id: m.id, ok: false, error: 'reload' }); }
  });
  chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && Object.keys(ch).some(k => /^[psq]:/.test(k))) say({ hisob: 'changed' }); });
  say({ hisob: 'hello' });
})();
