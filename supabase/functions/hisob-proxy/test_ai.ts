// deno run -A supabase/functions/hisob-proxy/test_ai.ts — which model answers, with what room, and what happens when it is overloaded.
let handler: (r: Request) => Promise<Response>;
// deno-lint-ignore no-explicit-any
(Deno as any).serve = (h: any) => { handler = h; return {}; };
// deno-lint-ignore no-explicit-any
const sent: any[] = []; let fail = 0;
globalThis.fetch = (async (url: string, init?: RequestInit) => {
  if (String(url).includes("/v1/shops")) return new Response("[]", { status: 200 });
  if (String(url).includes("anthropic")) {
    const body = JSON.parse(String(init?.body)); sent.push(body);
    if (fail-- > 0) return Response.json({ type: "error" }, { status: 529 });
    return Response.json({ model: body.model, content: [{ type: "text", text: "ok" }], stop_reason: "end_turn", usage: { input_tokens: 10, output_tokens: 2 } });
  }
  return new Response("nf", { status: 404 });
}) as typeof fetch;
Deno.env.set("HISOB_ANTHROPIC_API_KEY", "test");
await import("./index.ts");
const call = async (body: unknown) => { const r = await handler(new Request("http://x/functions/v1/hisob-proxy/ai", { method: "POST", headers: { Authorization: "key1", Origin: "https://caypoh23.github.io" }, body: JSON.stringify(body) })); return { s: r.status, d: await r.json() }; };
const q = { system: "s", messages: [{ role: "user", content: "q" }], tools: [] };
let bad = 0; const check = (n: string, ok: boolean, i?: unknown) => { if (!ok) { bad++; console.log("FAIL", n, JSON.stringify(i)); } };
let r = await call(q); check("default_is_fast", sent.at(-1).model === "claude-haiku-5-5" && !sent.at(-1).output_config && sent.at(-1).max_tokens === 1024, sent.at(-1));
r = await call({ ...q, tier: "smart", max_tokens: 5 }); check("smart", sent.at(-1).model === "claude-sonnet-5-6" && sent.at(-1).max_tokens === 12000 && sent.at(-1).output_config.effort === "medium" && r.d.usage.output_tokens === 2, sent.at(-1));
r = await call({ ...q, tier: "claude-opus-5-6", model: "claude-opus-5-6" }); check("other_names_ignored", sent.at(-1).model === "claude-haiku-5-5", sent.at(-1));
fail = 1; r = await call({ ...q, tier: "smart" }); check("overloaded_falls_back", r.s === 200 && r.d.model === "claude-haiku-5-5" && sent.at(-1).max_tokens === 4000 && !sent.at(-1).output_config, sent.at(-1));
fail = 2; r = await call({ ...q, tier: "smart" }); check("both_overloaded_is_an_error", r.s === 529, r); fail = 0;
const sig = "x".repeat(50_000), th = (s: string) => ({ ...q, tier: "smart", messages: [{ role: "user", content: "q" }, { role: "assistant", content: [{ type: "thinking", thinking: "", signature: s }, { type: "tool_use", id: "t", name: "orders", input: {} }] }, { role: "user", content: [{ type: "tool_result", tool_use_id: "t", content: "{}" }] }] });
r = await call(th(sig)); check("long_signature_whole", r.s === 200 && sent.at(-1).messages[1].content[0].signature.length === 50_000, r.s);
r = await call(th("x".repeat(100_001))); check("too_long_signature_refused", r.s === 400, r.s);
console.log(bad ? `${bad} FAIL` : "ai proxy: all OK"); Deno.exit(bad ? 1 : 0);
