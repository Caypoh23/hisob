// Hisob proxy for the online version (Supabase Edge Function).
// Deploy:  supabase functions deploy hisob-proxy --no-verify-jwt
// Secrets: supabase secrets set HISOB_ANTHROPIC_API_KEY=... HISOB_ALLOWED_ORIGINS=https://<user>.github.io
// URL:     https://<project-ref>.supabase.co/functions/v1/hisob-proxy  → put it into config.js
//
// /uzum/*  passes only the Uzum Seller API calls Hisob uses, with the seller's own key.
// /ai      Claude for people with a working Uzum key; model, size and rate are fixed here.
const UZUM = "https://api-seller.uzum.uz/api/seller-openapi";
const MODEL = Deno.env.get("HISOB_AI_MODEL") ?? "claude-haiku-5-5";
// Each finance row carries a dozen sizes of the product photo, most of the response's weight. Hisob shows one
// small photo, so the rest is dropped here and the page downloads about a third as much.
// deno-lint-ignore no-explicit-any
function leanFinance(d: any) {
  const list = d?.payload?.orderItems ?? d?.orderItems;
  if (Array.isArray(list)) for (const it of list) {
    if (!it || !it.productImage) continue;
    const ph = it.productImage.photo ?? {};
    // deno-lint-ignore no-explicit-any
    const v: any = ph["80"] ?? ph["120"] ?? ph["240"] ?? Object.values(ph)[0];
    it._img = (v && (v.high || v.low)) || "";
    delete it.productImage;
  }
  return d;
}

const ROUTES: [string, RegExp][] = [
  ["GET", /^\/v1\/shops$/],
  ["GET", /^\/v1\/product\/shop\/\d+$/],
  ["POST", /^\/v1\/product\/\d+\/sendPriceData$/],
  ["GET", /^\/v2\/fbs\/orders$/],
  ["POST", /^\/v1\/fbs\/order\/\d+\/confirm$/],
  ["GET", /^\/v1\/finance\/orders$/],
  ["GET", /^\/v1\/finance\/expenses$/],
];
const AI_PER_10_MIN = 30;
// Uzum's rate-limit headers go back to the browser, so the cabinet can pace itself.
const RL_HEADERS = ["x-ratelimit-remaining", "x-ratelimit-replenish-rate", "x-ratelimit-burst-capacity", "x-ratelimit-requested-tokens", "x-ratelimit-limit-per-day", "x-ratelimit-remaining-per-day"];
const valid = new Map<string, number>(); // hash of an Uzum key → when Uzum last accepted it
const hits = new Map<string, number[]>(); // hash of an Uzum key → recent /ai calls

async function hash(s: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function tokenOk(token: string, h: string): Promise<boolean> {
  if (!token || token.length > 512) return false;
  const t = valid.get(h);
  if (t && Date.now() - t < 600_000) return true;
  const r = await fetch(UZUM + "/v1/shops", { headers: { Authorization: token, Accept: "application/json" } });
  await r.body?.cancel();
  if (r.ok) {
    if (valid.size > 1000) valid.clear();
    valid.set(h, Date.now());
  }
  return r.ok;
}

function rateOk(h: string): boolean {
  const now = Date.now();
  const list = (hits.get(h) ?? []).filter((t) => now - t < 600_000);
  if (list.length >= AI_PER_10_MIN) { hits.set(h, list); return false; }
  list.push(now);
  if (hits.size > 2000) hits.clear();
  hits.set(h, list);
  return true;
}

type Msg = { role: "user" | "assistant"; content: string };
function cleanMessages(raw: unknown): Msg[] | null {
  if (!Array.isArray(raw)) return null;
  const out: Msg[] = [];
  let total = 0;
  for (const m of raw.slice(-20)) {
    if (!m || (m.role !== "user" && m.role !== "assistant") || typeof m.content !== "string") return null;
    const content = m.content.slice(0, 40_000);
    if (!content.trim()) continue;
    total += content.length;
    out.push({ role: m.role, content });
  }
  while (out.length && out[0].role !== "user") out.shift();
  if (!out.length || out[out.length - 1].role !== "user" || total > 90_000) return null;
  return out;
}

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin") ?? "";
  const allowed = (Deno.env.get("HISOB_ALLOWED_ORIGINS") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const ok = !allowed.length || allowed.includes(origin);
  const cors: Record<string, string> = {
    "Access-Control-Allow-Origin": ok ? origin || "*" : "null",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, content-type, x-client-info, apikey",
    "Access-Control-Expose-Headers": "retry-after, " + RL_HEADERS.join(", "),
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
    "Cache-Control": "no-store",
  };
  const json = (status: number, message: string) => Response.json({ error: { message } }, { status, headers: cors });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (!ok) return json(403, "Origin not allowed");

  try {
    const url = new URL(req.url);
    const path = url.pathname.replace(/^.*?\/hisob-proxy/, "");
    const token = req.headers.get("Authorization") ?? "";

    if (path.startsWith("/uzum/")) {
      const up = path.slice(5);
      if (!ROUTES.some(([m, re]) => m === req.method && re.test(up))) return json(404, "Этот запрос к Uzum Hisob не пересылает");
      const body = req.method === "POST" ? await req.text() : undefined;
      if (body && body.length > 100_000) return json(413, "Слишком большой запрос");
      const r = await fetch(UZUM + up + url.search, {
        method: req.method,
        headers: { Authorization: token, Accept: "application/json", ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
        body,
      });
      const headers: Record<string, string> = { ...cors, "Content-Type": r.headers.get("Content-Type") ?? "application/json" };
      for (const k of ["retry-after", ...RL_HEADERS]) { const v = r.headers.get(k); if (v !== null) headers[k] = v; }
      if (r.ok && up === "/v1/finance/orders") {
        const text = await r.text();
        try { return new Response(JSON.stringify(leanFinance(JSON.parse(text))), { status: r.status, headers }); } catch { return new Response(text, { status: r.status, headers }); }
      }
      return new Response(r.body, { status: r.status, headers });
    }

    if (path === "/ai" && req.method === "POST") {
      const key = Deno.env.get("HISOB_ANTHROPIC_API_KEY");
      if (!key) return json(500, "HISOB_ANTHROPIC_API_KEY is not set");
      const h = await hash(token);
      if (!(await tokenOk(token, h))) return json(401, "Нужен рабочий ключ Uzum");
      if (!rateOk(h)) return json(429, "Слишком много вопросов подряд — подождите несколько минут");
      const text = await req.text();
      if (text.length > 120_000) return json(413, "Слишком длинный вопрос");
      let b: Record<string, unknown> = {};
      try { b = JSON.parse(text); } catch { return json(400, "bad json"); }
      const messages = cleanMessages(b.messages);
      if (!messages) return json(400, "Неверный формат сообщений");
      const payload: Record<string, unknown> = { model: MODEL, max_tokens: Math.max(1, Math.min(Number(b.max_tokens) || 1024, 1500)), messages };
      if (typeof b.system === "string" && b.system.trim()) payload.system = b.system.slice(0, 8000);
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      return new Response(r.body, { status: r.status, headers: { ...cors, "Content-Type": "application/json" } });
    }

    return json(404, "Not found");
  } catch (e) {
    return json(502, "Посредник Hisob не достучался: " + String((e as Error)?.message ?? e).slice(0, 200));
  }
});
