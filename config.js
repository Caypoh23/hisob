// Where the Hisob proxy lives.
// Locally (python3 server.py) the proxy is the same server, so leave it empty.
// On GitHub Pages put the Supabase Edge Function URL here, e.g.
// https://<project-ref>.supabase.co/functions/v1/hisob-proxy
window.HISOB_PROXY = ['localhost', '127.0.0.1'].includes(location.hostname) ? '' : 'https://kshjwwuacpxjkoqvosva.supabase.co/functions/v1/hisob-proxy';

// Online without a proxy the Uzum API cannot be reached from the browser — say so plainly.
if (!window.HISOB_PROXY && !['localhost', '127.0.0.1'].includes(location.hostname)) {
  document.addEventListener('DOMContentLoaded', () => {
    const b = document.createElement('div');
    b.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:99;padding:10px 16px;background:#B93D0A;color:#fff;font:600 14px Inter,sans-serif;text-align:center';
    b.textContent = 'Онлайн-версия ещё не подключена к серверу Hisob. Пока кабинет работает на компьютере: python3 server.py → http://localhost:8787';
    document.body.appendChild(b);
  });
}
