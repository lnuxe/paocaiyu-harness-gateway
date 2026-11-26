#!/usr/bin/env node
// paocaiyu-harness-gateway — plug any OpenAI-compatible endpoint into an agent harness.
import { listModels, probeMany, groupModels, normalizeBase } from "./gateway.js";
import { detectVersion, driftMessage } from "./versions.js";

const TARGETS = {
  "claude-code": () => import("./targets/claude-code.js"),
  codex: () => import("./targets/codex.js"),
  dsh: () => import("./targets/dsh.js"),
  antigravity: () => import("./targets/antigravity.js"),
  cursor: () => import("./targets/cursor.js"),
};

function parseArgs(argv) {
  const out = { _: [], flags: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) {
        out.flags[key] = next;
        i++;
      } else {
        out.flags[key] = true;
      }
    } else {
      out._.push(a);
    }
  }
  return out;
}

const C = {
  dim: (s) => "\x1b[2m" + s + "\x1b[0m",
  bold: (s) => "\x1b[1m" + s + "\x1b[0m",
  green: (s) => "\x1b[32m" + s + "\x1b[0m",
  red: (s) => "\x1b[31m" + s + "\x1b[0m",
  yellow: (s) => "\x1b[33m" + s + "\x1b[0m",
};

function base(flags) {
  const raw = flags.base || process.env.GATEWAY_BASE;
  if (!raw) {
    console.error("missing gateway base. pass --base http://host:port/v1 or set GATEWAY_BASE");
    process.exit(1);
  }
  return normalizeBase(raw);
}

async function cmdList(args) {
  const b = base(args.flags);
  const models = await listModels(b);
  if (args.flags.json) {
    console.log(JSON.stringify(models, null, 2));
    return;
  }
  const groups = groupModels(models.map((m) => m.id));
  console.log(C.bold(b) + C.dim("  " + models.length + " models"));
  for (const [family, ids] of groups) {
    console.log("\n" + C.bold(family) + C.dim(" (" + ids.length + ")"));
    for (const id of ids) console.log("  " + id);
  }
}

async function cmdProbe(args) {
  const b = base(args.flags);
  let ids = args._.slice(1);
  if (!ids.length || args.flags.all) {
    const models = await listModels(b);
    ids = models.map((m) => m.id);
  }
  if (args.flags.top) ids = ids.slice(0, Number(args.flags.top));
  const conc = Number(args.flags.conc || 3);
  const timeout = Number(args.flags.timeout || 25000);
  console.log(C.dim("probing " + ids.length + " models, concurrency " + conc + "..."));
  const results = await probeMany(b, ids, { conc, timeout });
  results.sort((x, y) => (x.ok === y.ok ? x.ms - y.ms : x.ok ? -1 : 1));
  for (const r of results) {
    const tag = r.ok ? C.green("OK  ") : C.red("FAIL");
    console.log(tag + " " + String(r.ms).padStart(6) + "ms  " + r.id + (r.note ? C.dim("  <- " + r.note) : ""));
  }
  const ok = results.filter((r) => r.ok).length;
  console.log("\n" + C.bold(ok + "/" + results.length) + " usable");
  if (ok !== results.length) process.exitCode = 2;
}

async function cmdInject(args) {
  const target = args._[1];
  if (!target || !TARGETS[target]) {
    console.error("usage: pcg inject <" + Object.keys(TARGETS).join("|") + "> [--base URL] [--key-env NAME] [--models a,b,c] [--write]");
    process.exit(1);
  }
  const b = base(args.flags);
  const mod = await TARGETS[target]();
  let models = args.flags.models ? String(args.flags.models).split(",").map((s) => s.trim()).filter(Boolean) : [];
  if (!models.length) {
    const all = await listModels(b);
    models = all.map((m) => m.id);
  }
  const ctx = { base: b, keyEnv: args.flags["key-env"] || "GATEWAY_KEY", models };
  const plan = await mod.plan(ctx);

  const installed = detectVersion(mod.meta.id);
  const validated = (mod.meta.validated || {}).version || "";
  const versionNote = installed ? installed + (validated ? "  (validated on " + validated + ")" : "") : "not installed";
  console.log(C.bold("target: " + mod.meta.id) + C.dim("  [" + mod.meta.tier + "]  " + models.length + " models  " + versionNote));
  const drift = installed && validated ? driftMessage(mod.meta.id, installed, validated) : "";
  if (drift) console.log(C.yellow("! " + drift));
  for (const w of plan.warnings || []) console.log(C.yellow("! " + w));
  for (const s of plan.snippets || []) {
    console.log("\n" + C.bold("# " + s.title) + (s.path ? C.dim("  -> " + s.path) : ""));
    console.log(s.body.trimEnd());
  }
  if (args.flags.write) {
    const { writeFiles } = await import("./write.js");
    for (const f of plan.files || []) {
      const r = writeFiles(f);
      console.log(C.green("wrote " + r.path) + (r.backup ? C.dim("  (backup: " + r.backup + ")") : ""));
    }
  } else if ((plan.files || []).length) {
    console.log("\n" + C.dim("dry-run. add --write to persist: " + plan.files.map((f) => f.path).join(", ")));
  }
}

async function cmdDoctor() {
  const { doctor } = await import("./doctor.js");
  const rows = await doctor();
  for (const r of rows) {
    const tag = r.state === "ok" ? C.green("OK  ") : r.state === "warn" ? C.yellow("WARN") : C.dim("--  ");
    console.log(tag + " " + r.harness.padEnd(14) + (r.version || "").padEnd(9) + r.detail);
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const cmd = args._[0];
  try {
    if (cmd === "list") return await cmdList(args);
    if (cmd === "probe") return await cmdProbe(args);
    if (cmd === "inject") return await cmdInject(args);
    if (cmd === "doctor") return await cmdDoctor();
    console.log(`paocaiyu-harness-gateway

  pcg list   [--base URL] [--json]
  pcg probe  [--base URL] [--top N] [--conc N] [--all] [model...]
  pcg inject <claude-code|codex|dsh|antigravity> [--base URL] [--key-env NAME] [--models a,b] [--write]
  pcg doctor

env: GATEWAY_BASE, GATEWAY_KEY`);
  } catch (e) {
    console.error(C.red("error: ") + ((e && e.message) || e));
    process.exitCode = 1;
  }
}

main();
