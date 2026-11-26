// Antigravity: the language server ships an enterprise LLM gateway configuration surface,
// driven entirely by environment variables. Experimental: undocumented and version-sensitive.
import fs from "node:fs";
import { detectVersion } from "../versions.js";

export const meta = { id: "antigravity", tier: "experimental", label: "Antigravity", validated: { version: "2.35.2", date: "2026-11" } };

const MAX_MODELS = 32;
const isWin = process.platform === "win32";

function appVersion() {
  if (isWin) return detectVersion("antigravity");

  const paths = [
    "/Applications/Antigravity.app/Contents/Info.plist",
    "/Volumes/Antigravity/Antigravity.app/Contents/Info.plist",
  ];
  for (const p of paths) {
    try {
      const xml = fs.readFileSync(p, "utf8");
      const m = xml.match(/<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)</);
      if (m) return m[1];
    } catch {
      // try the next candidate path
    }
  }
  return "";
}

function macLauncher({ base, keyEnv, modelList, proModel, fastModel }) {
  return [
    "#!/bin/sh",
    "# Launch Antigravity against your gateway. The env must be inherited by the language server,",
    "# so start the app from this script rather than from Finder.",
    'GW="' + base + '"',
    '[ -n "$GATEWAY_BASE" ] && GW="$GATEWAY_BASE"',
    'KEY="$' + keyEnv + '"',
    'MODELS="' + modelList + '"',
    '[ -n "$AGY_MODELS" ] && MODELS="$AGY_MODELS"',
    "",
    'osascript -e \'tell application "Antigravity" to quit\' >/dev/null 2>&1',
    "sleep 2",
    "",
    'APP="/Applications/Antigravity.app/Contents/MacOS/Antigravity"',
    '[ -x "$APP" ] || APP="/Volumes/Antigravity/Antigravity.app/Contents/MacOS/Antigravity"',
    "",
    'AGY_LLM_GATEWAY_URL="$GW" \\',
    'AGY_LLM_GATEWAY_API_KEY="$KEY" \\',
    'AGY_LLM_GATEWAY_WIRE_PROTOCOL="openai" \\',
    'AGY_LLM_GATEWAY_MODELS="$MODELS" \\',
    'AGY_LLM_GATEWAY_TIER_PRO="' + proModel + '" \\',
    'AGY_LLM_GATEWAY_TIER_FLASH_LITE="' + fastModel + '" \\',
    'nohup "$APP" --remote-debugging-port=9333 > /tmp/antigravity-gateway.log 2>&1 &',
    'echo "Antigravity -> $GW"',
  ].join("\n");
}

function windowsLauncher({ base, keyEnv, modelList, proModel, fastModel }) {
  return [
    "@echo off",
    "setlocal",
    'set "AGY_LLM_GATEWAY_URL=' + base + '"',
    'if not defined ' + keyEnv + ' set "' + keyEnv + '=placeholder"',
    'set "AGY_LLM_GATEWAY_API_KEY=%' + keyEnv + '%"',
    'set "AGY_LLM_GATEWAY_WIRE_PROTOCOL=openai"',
    'set "AGY_LLM_GATEWAY_MODELS=' + modelList + '"',
    'set "AGY_LLM_GATEWAY_TIER_PRO=' + proModel + '"',
    'set "AGY_LLM_GATEWAY_TIER_FLASH_LITE=' + fastModel + '"',
    "",
    'set "APP=%LOCALAPPDATA%\\Programs\\antigravity\\Antigravity.exe"',
    'if not exist "%APP%" set "APP=%ProgramFiles%\\Antigravity\\Antigravity.exe"',
    'if not exist "%APP%" (',
    "  echo Antigravity.exe not found. Edit APP in this launcher.",
    "  exit /b 1",
    ")",
    "",
    'start "" "%APP%" --remote-debugging-port=9333',
  ].join("\r\n");
}

function windowsPersist({ base, keyEnv, modelList, proModel, fastModel }) {
  return [
    "rem run in cmd.exe; setx persists these for future processes",
    'setx AGY_LLM_GATEWAY_URL "' + base + '"',
    'if not defined ' + keyEnv + ' set "' + keyEnv + '=placeholder"',
    'setx AGY_LLM_GATEWAY_API_KEY "%' + keyEnv + '%"',
    'setx AGY_LLM_GATEWAY_WIRE_PROTOCOL "openai"',
    'setx AGY_LLM_GATEWAY_MODELS "' + modelList + '"',
    'setx AGY_LLM_GATEWAY_TIER_PRO "' + proModel + '"',
    'setx AGY_LLM_GATEWAY_TIER_FLASH_LITE "' + fastModel + '"',
  ].join("\n");
}

export async function plan({ base, keyEnv, models }) {
  const warnings = [];
  const version = appVersion();
  if (version) {
    warnings.push("detected Antigravity " + version + "; this configuration surface is undocumented and may change between releases.");
  }

  let kept = models;
  if (models.length > MAX_MODELS) {
    kept = models.slice(0, MAX_MODELS);
    warnings.push(
      "the language server accepts at most " + MAX_MODELS + " custom gateway models; extras are dropped silently, and a " +
        "gateway-discovery run over a longer list is skipped entirely. Keeping the first " + MAX_MODELS + ".",
    );
  }

  const proModel = kept.find((m) => /pro|opus|sonnet|max|large/i.test(m)) || kept[0];
  // Word boundaries keep "gemini" from matching "mini" and stealing the flash tier.
  const fastModel = kept.find((m) => /\b(flash|mini|small|lite|haiku)\b/i.test(m)) || kept[1] || kept[0];
  const modelList = kept.join(",");

  const env = [
    'AGY_LLM_GATEWAY_URL="' + base + '"',
    'AGY_LLM_GATEWAY_API_KEY="$' + keyEnv + '"',
    'AGY_LLM_GATEWAY_WIRE_PROTOCOL="openai"',
    'AGY_LLM_GATEWAY_MODELS="' + modelList + '"',
    'AGY_LLM_GATEWAY_TIER_PRO="' + proModel + '"',
    'AGY_LLM_GATEWAY_TIER_FLASH_LITE="' + fastModel + '"',
  ];

  const launcher = isWin
    ? windowsLauncher({ base, keyEnv, modelList, proModel, fastModel })
    : macLauncher({ base, keyEnv, modelList, proModel, fastModel });
  const launcherPath = isWin ? "~/bin/antigravity-gateway.cmd" : "~/bin/antigravity-gateway";
  const verify = isWin
    ? 'findstr /C:"Resolving models from" "%APPDATA%\\Antigravity\\logs\\language_server.log"\nrem expect: Tier 1 (Inline models.list), and no placeholder-limit warning'
    : 'grep "Resolving models from" ~/Library/Logs/Antigravity/language_server.log\n# expect: Tier 1 (Inline models.list), and no placeholder-limit warning';

  return {
    warnings: [
      ...warnings,
      ...(isWin
        ? ["on Windows, either run the generated .cmd or persist these values with setx: a desktop launch does not see variables set only in a previous shell."]
        : []),
      'the wire protocol accepts only "openai" or "genai"; any other value is rejected at startup.',
      "model ids that collide with a built-in family name are shown under the built-in label in the picker, but requests still carry your id.",
    ],
    snippets: [
      { title: "environment", body: env.join("\n") },
      { title: "launcher", path: launcherPath, body: launcher },
      ...(isWin
        ? [{ title: "persist user env", body: windowsPersist({ base, keyEnv, modelList, proModel, fastModel }) }]
        : []),
      { title: "verify", body: verify },
    ],
    files: [
      { path: "~/.config/paocaiyu-harness-gateway/antigravity.env", content: env.join("\n") + "\n" },
      { path: launcherPath, content: launcher + (isWin ? "\r\n" : "\n") },
    ],
  };
}
