// Gateway probe: fetch /v1/models, then verify each model with a real request.
// A model appearing in /v1/models does not mean it works.

export function normalizeBase(input) {
  const raw = String(input || "").trim().replace(/\/+$/, "");
  if (!raw) throw new Error("gateway base url is required (env GATEWAY_BASE or --base)");
  return raw.endsWith("/v1") ? raw : raw + "/v1";
}

// Endpoints are frequently internal. Mask anything that is not loopback so that pasting
// command output into an issue or a transcript does not publish an internal hostname.
export function maskBase(input) {
  try {
    const u = new URL(normalizeBase(input));
    if (/^(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(u.hostname)) return u.origin + u.pathname;
    return u.protocol + "//***" + u.pathname;
  } catch {
    return "***";
  }
}

export function maskAny(value) {
  const s = String(value || "");
  if (!/^https?:\/\//i.test(s)) return s;
  try {
    const u = new URL(s);
    if (/^(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(u.hostname)) return s;
    return u.protocol + "//***" + u.pathname + (u.search || "");
  } catch {
    return "***";
  }
}

export function authHeaders() {
  const key = process.env.GATEWAY_KEY || process.env.OPENAI_API_KEY;
  return key ? { authorization: "Bearer " + key } : {};
}

export async function listModels(base, { timeout = 20000 } = {}) {
  const url = normalizeBase(base) + "/models";
  const res = await fetch(url, { headers: authHeaders(), signal: AbortSignal.timeout(timeout) });
  if (!res.ok) {
    throw new Error("GET " + maskBase(base) + "/models -> " + res.status + " " + (await res.text()).slice(0, 200));
  }
  const json = await res.json();
  const items = json.data || json.models || [];
  return items
    .map((m) => ({ id: m.id || m.name, ownedBy: m.owned_by || m.ownedBy || "" }))
    .filter((m) => m.id);
}

export async function probeOne(base, id, { timeout = 20000 } = {}) {
  const t0 = Date.now();
  try {
    const res = await fetch(normalizeBase(base) + "/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", ...authHeaders() },
      body: JSON.stringify({ model: id, messages: [{ role: "user", content: "hi" }], max_tokens: 8, stream: false }),
      signal: AbortSignal.timeout(timeout),
    });
    const text = await res.text();
    const ok = res.status === 200 && /"choices"|"content"/.test(text);
    return { id, ok, ms: Date.now() - t0, note: ok ? "" : res.status + " " + text.replace(/\s+/g, " ").slice(0, 120) };
  } catch (e) {
    return { id, ok: false, ms: Date.now() - t0, note: "ERR " + String((e && e.message) || e).slice(0, 90) };
  }
}

export async function probeMany(base, ids, { conc = 3, timeout = 20000, onResult } = {}) {
  const queue = [...ids];
  const out = [];
  const worker = async () => {
    while (queue.length) {
      const id = queue.shift();
      const r = await probeOne(base, id, { timeout });
      out.push(r);
      if (onResult) onResult(r);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, conc) }, worker));
  return out;
}

// Group model ids by family prefix, keeping original order.
export function groupModels(ids) {
  const groups = new Map();
  for (const id of ids) {
    const key = id.split(/[-._]/)[0];
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(id);
  }
  return groups;
}
