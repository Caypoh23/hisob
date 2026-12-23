// The only place that talks to Hisob: the page of Uzum itself never gets access to the local server.
const HISOB = 'http://localhost:8787';
const PATHS = ['/market/goods', '/market/look', '/market/follow'];
chrome.runtime.onMessage.addListener((m, from, answer) => {
  if (from.id !== chrome.runtime.id || !m || !PATHS.includes(m.path)) return false;
  fetch(HISOB + m.path, { method: 'POST', headers: { 'X-Hisob': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(m.body || {}), signal: AbortSignal.timeout(20000) })
    .then(async r => answer({ ok: r.ok, d: await r.json() })).catch(() => answer({ ok: false, d: { error: 'Запустите Hisob на компьютере' } }));
  return true;
});
