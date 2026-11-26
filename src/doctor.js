// Inspect each harness and report whether it is configured against a gateway.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { maskAny } from "./gateway.js";
import { detectVersion } from "./versions.js";

const home = os.homedir();
const read = (p) => {
  const target = p.startsWith("~") ? path.join(home, p.slice(1)) : p;
  try {
    return fs.readFileSync(target, "utf8");
  } catch {
    return "";
  }
};

// Cursor ships its workbench bundle with a SHA-256 recorded in product.json.
function cursorState() {
  const bundles = [
    "/Applications/Cursor.app/Contents/Resources/app",
    path.join(home, "Applications", "Cursor.app", "Contents", "Resources", "app"),
  ];
  for (const res of bundles) {
    const bundle = path.join(res, "out/vs/workbench/workbench.desktop.main.js");
    const product = path.join(res, "product.json");
    if (!fs.existsSync(bundle) || !fs.existsSync(product)) continue;

    const src = fs.readFileSync(bundle, "utf8");
    const on = /localMode:!0/.test(src);
    const off = /localMode:!1/.test(src);
    const flag = on && !off ? "on" : off && !on ? "off" : "mixed";

    let checksum = "unknown";
    try {
      const expected = (JSON.parse(fs.readFileSync(product, "utf8")).checksums || {})[
        "vs/workbench/workbench.desktop.main.js"
      ];
      const actual = crypto.createHash("sha256").update(fs.readFileSync(bundle)).digest("base64").replace(/=+$/, "");
      checksum = expected === undefined ? "missing" : expected === actual ? "ok" : "mismatch";
    } catch {
      checksum = "unreadable";
    }

    const state = flag === "on" && checksum === "ok" ? "ok" : flag === "mixed" || checksum === "mismatch" ? "warn" : "none";
    return { state, detail: "localMode " + flag + ", checksum " + checksum };
  }
  return { state: "none", detail: "Cursor.app not found" };
}

export async function doctor() {
  const rows = [];

  const shell = read("~/.zshrc") + read("~/.bashrc") + read("~/.zshenv");
  const anthropic = shell.match(/ANTHROPIC_BASE_URL=["']?([^"'\n]+)/);
  rows.push({
    harness: "claude-code",
    state: anthropic ? "ok" : "none",
    detail: anthropic ? maskAny(anthropic[1]) : "no ANTHROPIC_BASE_URL in shell rc",
  });

  const toml = read("~/.codex/config.toml");
  const provider = toml.match(/^model_provider\s*=\s*"([^"]+)"/m);
  let codexState = "none";
  let codexDetail = "no model_provider set";
  if (provider) {
    const blockRe = new RegExp("\\[model_providers\\." + provider[1] + "\\]([\\s\\S]*?)(?:\\n\\[|$)");
    const block = toml.match(blockRe);
    const url = block ? (block[1].match(/base_url\s*=\s*"([^"]+)"/) || [])[1] : "";
    codexState = url ? "ok" : "warn";
    codexDetail = url ? provider[1] + " -> " + maskAny(url) : "provider " + provider[1] + " has no base_url";
  }
  rows.push({ harness: "codex", state: codexState, detail: codexDetail });

  let dshState = "none";
  let dshDetail = "no ~/.dsh/profiles";
  const profilesDir = path.join(home, ".dsh", "profiles");
  if (fs.existsSync(profilesDir)) {
    dshState = "warn";
    dshDetail = "profiles exist but no provider baseURL found";
    for (const name of fs.readdirSync(profilesDir)) {
      const patch = read(path.join(profilesDir, name, "cordis.patch.yml"));
      const m = patch.match(/baseURL:\s*["']?([^"'\n]+)/);
      if (m) {
        dshState = "ok";
        dshDetail = name + " -> " + maskAny(m[1]);
        break;
      }
    }
  }
  rows.push({ harness: "dsh", state: dshState, detail: dshDetail });

  const antigravityLog =
    process.platform === "win32"
      ? path.join(process.env.APPDATA || path.join(home, "AppData", "Roaming"), "Antigravity", "logs", "language_server.log")
      : path.join(home, "Library", "Logs", "Antigravity", "language_server.log");
  const log = read(antigravityLog);
  const tier = log.match(/Resolving models from (Tier \d[^\n]*)/);
  const overflow = log.includes("exceeded the maximum placeholder limit");
  rows.push({
    harness: "antigravity",
    state: tier ? (overflow ? "warn" : "ok") : "none",
    detail: tier ? tier[1].slice(0, 80) + (overflow ? " (model list truncated)" : "") : "no gateway line in the language server log",
  });

  const cursor = cursorState();
  rows.push({ harness: "cursor", state: cursor.state, detail: cursor.detail });

  for (const row of rows) row.version = detectVersion(row.harness);

  return rows;
}
