#!/usr/bin/env node
// 模型别名代理：给只认真实模型 id 的网关加一层「harness 认识的名字」。
// 用途：Antigravity 的 language_server 对不认识的模型家族按极小上下文预算处理，
//       多轮对话会以 'no messages fit within the context token budget' 终止 agent。
//       让 harness 看到 gemini-/claude-/gpt- 前缀的别名，请求转发时再翻回真实 id。
//
// 用法:
//   node agy-alias-proxy.mjs --conf models.conf --port 8790 --upstream http://127.0.0.1:8787
//   AGY_ALIAS_PORT=8790 AGY_ALIAS_UPSTREAM=http://127.0.0.1:8787 node agy-alias-proxy.mjs
//
// conf 每行两种形式：
//   model-id                 原样透传（harness 本来就认识的家族）
//   alias-name=model-id      对外暴露 alias-name，转发时改写成 model-id
import fs from "node:fs";
import http from "node:http";
import { Readable } from "node:stream";

const argv = process.argv.slice(2);
const arg = (name, dflt) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt;
};

const UPSTREAM = (arg("--upstream", process.env.AGY_ALIAS_UPSTREAM || "http://127.0.0.1:8787")).replace(/\/$/, "");
const CONF = arg("--conf", process.env.AGY_ALIAS_CONF || "models.conf");
const PORT = Number(arg("--port", process.env.AGY_ALIAS_PORT || 8790));

// 返回 { exposed: [左侧名字], forward: Map<左侧, 右侧真实 id> }
function loadConf() {
  const exposed = [];
  const forward = new Map();
  let text = "";
  try { text = fs.readFileSync(CONF, "utf8"); } catch { return { exposed, forward }; }
  for (const line of text.split("\n")) {
    const s = line.trim();
    if (!s || s.startsWith("#")) continue;
    const at = s.indexOf("=");
    if (at <= 0) { exposed.push(s); continue; }
    const left = s.slice(0, at).trim();
    const right = s.slice(at + 1).trim();
    exposed.push(left);
    if (right && right !== left) forward.set(left, right);
  }
  return { exposed, forward };
}

const sendJson = (res, code, obj) => {
  const body = JSON.stringify(obj);
  res.writeHead(code, { "content-type": "application/json", "content-length": Buffer.byteLength(body) });
  res.end(body);
};

const server = http.createServer(async (req, res) => {
  const { exposed, forward } = loadConf();
  const url = new URL(req.url, "http://127.0.0.1:" + PORT);

  if (url.pathname === "/healthz") {
    return sendJson(res, 200, { ok: true, exposed: exposed.length, aliased: forward.size });
  }

  if (url.pathname === "/v1/models") {
    const created = Math.floor(Date.now() / 1000);
    return sendJson(res, 200, {
      object: "list",
      data: exposed.map((id) => ({ id, object: "model", created, owned_by: "alias-proxy" })),
    });
  }

  const chunks = [];
  for await (const c of req) chunks.push(c);
  let payload = Buffer.concat(chunks);

  const bodyPath = url.pathname.endsWith("/chat/completions") || url.pathname.endsWith("/messages");
  if (bodyPath && payload.length) {
    try {
      const body = JSON.parse(payload.toString("utf8"));
      const real = forward.get(body.model);
      if (real) {
        console.log('[alias] ' + body.model + ' -> ' + real);
        body.model = real;
        payload = Buffer.from(JSON.stringify(body), "utf8");
      }
    } catch { /* 非 JSON body 原样转发 */ }
  }

  const headers = Object.assign({}, req.headers);
  delete headers.host;
  delete headers["content-length"];
  headers["content-length"] = String(payload.length);

  try {
    const upstream = await fetch(UPSTREAM + url.pathname + url.search, {
      method: req.method,
      headers,
      body: req.method === "GET" || req.method === "HEAD" ? undefined : payload,
    });
    const out = {};
    upstream.headers.forEach((v, k) => {
      if (k !== "content-encoding" && k !== "transfer-encoding" && k !== "content-length") out[k] = v;
    });
    res.writeHead(upstream.status, out);
    if (upstream.body) Readable.fromWeb(upstream.body).pipe(res);
    else res.end();
  } catch (e) {
    sendJson(res, 502, { error: { message: "alias proxy upstream failed: " + String(e), type: "proxy_error" } });
  }
});

server.listen(PORT, "127.0.0.1", () => {
  const { exposed, forward } = loadConf();
  console.log("alias proxy 127.0.0.1:" + PORT + " -> " + UPSTREAM + " (" + exposed.length + " models, " + forward.size + " aliased)");
});
