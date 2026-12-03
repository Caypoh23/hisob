// Where the Hisob proxy lives.
// Locally (python3 server.py) the proxy is the same server, so leave it empty.
// On GitHub Pages put the Supabase Edge Function URL here, e.g.
// https://<project-ref>.supabase.co/functions/v1/hisob-proxy
window.HISOB_PROXY = location.hostname === 'localhost' || location.hostname === '127.0.0.1' ? '' : '';
