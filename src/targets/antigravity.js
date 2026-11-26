// Antigravity: the language server ships an enterprise LLM gateway configuration surface,
// driven entirely by environment variables. Experimental: undocumented and version-sensitive.
import fs from "node:fs";

export const meta = { id: "antigravity", tier: "experimental", label: "Antigravity" , validated: { version: "2.35.2", date: "2026-11" } };

const MAX_MODELS = 32;

function appVersion() {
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
  const fastModel = kept.find((m) => /flash|mini|small|lite|haiku/i.test(m)) || kept[1] || kept[0];
  const modelList = kept.join(",");

  const env = [
    'AGY_LLM_GATEWAY_URL="' + base + '"',
    'AGY_LLM_GATEWAY_API_KEY="$' + keyEnv + '"',
    'AGY_LLM_GATEWAY_WIRE_PROTOCOL="openai"',
    'AGY_LLM_GATEWAY_MODELS="' + modelList + '"',
    'AGY_LLM_GATEWAY_TIER_PRO="' + proModel + '"',
    'AGY_LLM_GATEWAY_TIER_FLASH_LITE="' + fastModel + '"',
  ];

  const launcher = [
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

  return {
    warnings: [
      ...warnings,
      'the wire protocol accepts only "openai" or "genai"; any other value is rejected at startup.',
      "model ids that collide with a built-in family name are shown under the built-in label in the picker, but requests still carry your id.",
    ],
    snippets: [
      { title: "environment", body: env.join("\n") },
      { title: "launcher", path: "~/bin/antigravity-gateway", body: launcher },
      {
        title: "verify",
        body:
          'grep "Resolving models from" ~/Library/Logs/Antigravity/language_server.log\n' +
          "# expect: Tier 1 (Inline models.list), and no placeholder-limit warning",
      },
    ],
    files: [
      { path: "~/.config/paocaiyu-harness-gateway/antigravity.env", content: env.join("\n") + "\n" },
      { path: "~/bin/antigravity-gateway", content: launcher + "\n" },
    ],
  };
}
