#!/usr/bin/env node
// 并发探测网关模型是否真的可用。列表里有 != 能用。
// 用法:
//   node gateway-probe.mjs <GATEWAY_BASE> model-a model-b ...
//   node gateway-probe.mjs <GATEWAY_BASE> --all          # 探测 /v1/models 全部
//   node gateway-probe.mjs <GATEWAY_BASE> --all --limit 40 --conc 8 --timeout 20000
const args = process.argv.slice(2);
const raw = (args.shift() || "").replace(/\/$/, "");
// 允许传 http://host:port 或 http://host:port/v1
const base = raw.endsWith("/v1") ? raw : raw + "/v1";
if (!base) {
  console.error("usage: node gateway-probe.mjs <GATEWAY_BASE> [--all|model...] [--limit N] [--conc N] [--timeout MS]");
  process.exit(1);
}
const opt = (name, dflt) => {
  const i = args.indexOf(name);
  if (i < 0) return dflt;
  const v = Number(args[i + 1]);
  args.splice(i, 2);
  return Number.isFinite(v) ? v : dflt;
};
const limit = opt("--limit", Infinity);
const conc = opt("--conc", 6);
const timeout = opt("--timeout", 20000);
const all = args.includes("--all");
const explicit = args.filter((a) => !a.startsWith("--"));

let models = explicit;
if (all) {
  const res = await fetch(base + "/models", { signal: AbortSignal.timeout(timeout) });
  const json = await res.json();
  models = (json.data || json.models || []).map((m) => m.id || m.name).filter(Boolean);
}
models = models.slice(0, limit === Infinity ? models.length : limit);
if (!models.length) {
  console.error("no models to probe");
  process.exit(1);
}

const key = process.env.GATEWAY_KEY;
const results = [];
async function probe(id) {
  const t0 = Date.now();
  try {
    const res = await fetch(base + "/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", ...(key ? { authorization: "Bearer " + key } : {}) },
      body: JSON.stringify({ model: id, messages: [{ role: "user", content: "hi" }], max_tokens: 8, stream: false }),
      signal: AbortSignal.timeout(timeout),
    });
    const text = await res.text();
    const ok = res.status === 200 && /"choices"|"content"/.test(text);
    results.push({ id, ok, ms: Date.now() - t0, note: ok ? "" : res.status + " " + text.replace(/\s+/g, " ").slice(0, 100) });
  } catch (e) {
    results.push({ id, ok: false, ms: Date.now() - t0, note: "ERR " + String(e && e.message ? e.message : e).slice(0, 80) });
  }
}
const queue = [...models];
await Promise.all(
  Array.from({ length: Math.max(1, conc) }, async () => {
    while (queue.length) await probe(queue.shift());
  }),
);
results.sort((a, b) => (a.ok === b.ok ? a.ms - b.ms : a.ok ? -1 : 1));
for (const r of results) {
  console.log((r.ok ? "OK   " : "FAIL ") + String(r.ms).padStart(6) + "ms  " + r.id + (r.note ? "  <- " + r.note : ""));
}
const ok = results.filter((r) => r.ok).length;
console.log("\n" + ok + "/" + results.length + " usable");
process.exit(ok === results.length ? 0 : 2);
