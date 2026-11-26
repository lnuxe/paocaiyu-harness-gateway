// Claude Code: environment variables only. Requires an Anthropic-compatible endpoint.

export const meta = { id: "claude-code", tier: "stable", label: "Claude Code" , validated: { version: "2.1.71", date: "2026-11" } };

const authHeaders = () =>
  process.env.GATEWAY_KEY ? { authorization: "Bearer " + process.env.GATEWAY_KEY } : {};

// Claude Code appends /v1/messages to ANTHROPIC_BASE_URL, so the base must be the origin
// (optionally with a prefix such as /anthropic), never ending in /v1.
function originOf(base) {
  return base.replace(/\/v1$/, "");
}

async function detectMessagesRoute(base) {
  const candidates = [originOf(base) + "/v1/messages", base + "/messages"];
  for (const url of candidates) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", ...authHeaders() },
        body: JSON.stringify({ model: "probe", max_tokens: 1, messages: [{ role: "user", content: "hi" }] }),
        signal: AbortSignal.timeout(8000),
      });
      const text = (await res.text()).replace(/\s+/g, " ");
      if (res.status === 404 || /no route|not found|cannot POST/i.test(text)) continue;
      // Any non-5xx answer means the route exists; a 4xx just rejects our probe body.
      if (res.status < 500) return url.replace(/\/v1\/messages$|\/messages$/, "");
    } catch {
      // timeout or connection error: try the next candidate
    }
  }
  return "";
}

export async function plan({ base, keyEnv, models }) {
  const warnings = [];
  const routeOrigin = await detectMessagesRoute(base);
  if (!routeOrigin) {
    warnings.push(
      "this endpoint exposes no Anthropic /v1/messages route. Claude Code speaks the Anthropic protocol, " +
        "so a translation route is required (LiteLLM exposes one, and a local router works too).",
    );
  }
  const anthropicBase = routeOrigin || originOf(base);
  const primary = models[0] || "model-a";
  const fast = models.find((m) => /flash|mini|small|lite|haiku/i.test(m)) || models[1] || primary;

  const body = [
    "# ~/.zshrc (or ~/.bashrc) — Claude Code",
    'export ANTHROPIC_BASE_URL="' + anthropicBase + '"',
    'export ANTHROPIC_AUTH_TOKEN="$' + keyEnv + '"',
    'export ANTHROPIC_MODEL="' + primary + '"',
    'export ANTHROPIC_DEFAULT_OPUS_MODEL="' + primary + '"',
    'export ANTHROPIC_DEFAULT_SONNET_MODEL="' + primary + '"',
    'export ANTHROPIC_DEFAULT_HAIKU_MODEL="' + fast + '"',
  ].join("\n");

  return {
    warnings,
    snippets: [
      { title: "shell exports", path: "~/.zshrc", body },
      {
        title: "verify",
        body: 'claude --debug 2>&1 | grep -i base_url\nclaude -p "run: echo CLAUDE_OK"',
      },
    ],
    files: [{ path: "~/.config/paocaiyu-harness-gateway/claude-code.env", content: body + "\n" }],
  };
}
