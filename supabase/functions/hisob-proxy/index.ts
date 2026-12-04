// Hisob proxy for production (Supabase Edge Function).
// Deploy:  supabase functions deploy hisob-proxy --no-verify-jwt
// Secrets: supabase secrets set HISOB_ANTHROPIC_API_KEY=... HISOB_ALLOWED_ORIGINS=https://<user>.github.io
// URL:     https://<project-ref>.supabase.co/functions/v1/hisob-proxy  → put it into config.js
const UZUM = "https://api-seller.uzum.uz/api/seller-openapi";
const MODEL = Deno.env.get("HISOB_AI_MODEL") ?? "claude-haiku-5-5";
const valid = new Map<string, number>();

async function tokenOk(token: string): Promise<boolean> {
  if (!token) return false;
  const t = valid.get(token);
  if (t && Date.now() - t < 600_000) return true;
  const r = await fetch(UZUM + "/v1/shops", { headers: { Authorization: token, Accept: "application/json" } });
  await r.body?.cancel();
  if (r.ok) valid.set(token, Date.now());
  return r.ok;
}

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin") ?? "";
  const allowed = (Deno.env.get("HISOB_ALLOWED_ORIGINS") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const ok = !allowed.length || allowed.includes(origin);
  const cors: Record<string, string> = {
    "Access-Control-Allow-Origin": ok ? origin || "*" : "null",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, content-type, x-client-info, apikey",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (!ok) return new Response("Origin not allowed", { status: 403, headers: cors });

  const url = new URL(req.url);
  const path = url.pathname.replace(/^.*?\/hisob-proxy/, "");
  const token = req.headers.get("Authorization") ?? "";

  if (path.startsWith("/uzum/")) {
    const r = await fetch(UZUM + path.slice(5) + url.search, {
      method: req.method,
      headers: { Authorization: token, Accept: "application/json", ...(req.method === "POST" ? { "Content-Type": "application/json" } : {}) },
      body: req.method === "POST" ? await req.text() : undefined,
    });
    return new Response(r.body, { status: r.status, headers: { ...cors, "Content-Type": r.headers.get("Content-Type") ?? "application/json" } });
  }

  if (path === "/ai" && req.method === "POST") {
    const key = Deno.env.get("HISOB_ANTHROPIC_API_KEY");
    if (!key) return Response.json({ error: { message: "HISOB_ANTHROPIC_API_KEY is not set" } }, { status: 500, headers: cors });
    if (!(await tokenOk(token))) return Response.json({ error: { message: "Нужен рабочий ключ Uzum" } }, { status: 401, headers: cors });
    const b = await req.json().catch(() => ({}));
    const payload: Record<string, unknown> = { model: MODEL, max_tokens: Math.min(Number(b.max_tokens) || 1024, 1500), messages: b.messages ?? [] };
    if (b.system) payload.system = String(b.system).slice(0, 20000);
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    return new Response(r.body, { status: r.status, headers: { ...cors, "Content-Type": "application/json" } });
  }

  return new Response("Not found", { status: 404, headers: cors });
});
